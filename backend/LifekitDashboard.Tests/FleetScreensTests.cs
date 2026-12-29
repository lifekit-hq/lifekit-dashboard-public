using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The screen-change pull feed (docs/SCREEN-CHANGES.md): GET /api/fleet/screens and its images
/// serve the publisher's screen-changes.json from the directory of FLEET_SUMMARY_PATH. Tests write
/// their own fixtures.
/// </summary>
public class FleetScreensTests
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x01, 0x02];

    private static string TempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static string Screen(string name = "fleet-phone-light", string status = "changed", string? before = "before-fleet-phone-light.png", string? after = "after-fleet-phone-light.png") =>
        $$"""{"name":"{{name}}","status":"{{status}}","before":{{(before is null ? "null" : $"\"{before}\"")}},"after":{{(after is null ? "null" : $"\"{after}\"")}}}""";

    private static string Item(string id = "ld-212", string home = "fm-vps", string? screens = null, string extra = "", long ts = 1800000000, int pr = 212) =>
        $$"""{"id":"{{id}}","home_id":"{{home}}","repo":"lifekit-dashboard","pr":{{pr}},"title":"Root every routed page on cmn-page","url":"https://github.com/lifekit-hq/lifekit-dashboard/pull/{{pr}}","ts":{{ts}},"screens":[{{screens ?? Screen()}}]{{extra}}}""";

    private static string Feed(params string[] items) =>
        $$"""{"schema":"fleet-screen-changes.v1","generated_epoch":1800000100,"items":[{{string.Join(",", items)}}]}""";

    private static string Write(string dir, string? feed, params string[] images)
    {
        if (feed is not null)
        {
            File.WriteAllText(Path.Combine(dir, "screen-changes.json"), feed);
        }
        foreach (var image in images)
        {
            var path = Path.Combine(dir, "screen-changes", image);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllBytes(path, Png);
        }
        return Path.Combine(dir, "home-summary.json");
    }

    private static WebApplicationFactory<Program> Factory(string summaryPath) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", summaryPath);
        });

    private static async Task<JsonElement> GetScreens(WebApplicationFactory<Program> factory)
    {
        using var client = factory.CreateClient();
        var resp = await client.GetAsync("/api/fleet/screens");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        return JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    [Fact]
    public async Task ServesTheItemsNewestFirstWithTheirScreens()
    {
        var path = Write(TempDir(), Feed(Item("old", ts: 1799990000, pr: 100), Item("new", ts: 1800000000, pr: 212)));
        using var factory = Factory(path);

        var body = await GetScreens(factory);

        Assert.Equal("fleet-screens.v1", body.GetProperty("schema").GetString());
        Assert.Equal("ok", body.GetProperty("status").GetString());
        var items = body.GetProperty("items");
        Assert.Equal(2, items.GetArrayLength());
        Assert.Equal("new", items[0].GetProperty("id").GetString());
        Assert.Equal(212, items[0].GetProperty("pr").GetInt32());
        Assert.Equal("fm-vps", items[0].GetProperty("home_id").GetString());
        Assert.Equal("https://github.com/lifekit-hq/lifekit-dashboard/pull/212", items[0].GetProperty("url").GetString());
        var screen = items[0].GetProperty("screens")[0];
        Assert.Equal("fleet-phone-light", screen.GetProperty("name").GetString());
        Assert.Equal("changed", screen.GetProperty("status").GetString());
        Assert.Equal("before-fleet-phone-light.png", screen.GetProperty("before").GetString());
    }

    [Fact]
    public async Task ServesAMergedItemAsMergedAndAnythingElseAsOpen()
    {
        var path = Write(TempDir(), Feed(
            Item("m", pr: 1, extra: ""","state":"merged","merged_epoch":1800000500"""),
            Item("nomerge", pr: 2, extra: ",\"state\":\"merged\""),
            Item("o", pr: 3, extra: ""","state":"open","merged_epoch":5""")));
        using var factory = Factory(path);

        var items = (await GetScreens(factory)).GetProperty("items").EnumerateArray().ToDictionary(i => i.GetProperty("id").GetString()!);

        Assert.Equal("merged", items["m"].GetProperty("state").GetString());
        Assert.Equal(1800000500, items["m"].GetProperty("merged_epoch").GetInt64());
        Assert.Equal("open", items["nomerge"].GetProperty("state").GetString());
        Assert.Equal("open", items["o"].GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, items["o"].GetProperty("merged_epoch").ValueKind);
    }

    [Fact]
    public async Task NoFeedOrAnUnusableOneIsAnEmptyListNotAnError()
    {
        foreach (var feed in new string?[] { null, "{not json", "[]", """{"schema":"other.v1","items":[]}""", Feed() })
        {
            using var factory = Factory(Write(TempDir(), feed));
            var body = await GetScreens(factory);
            Assert.Equal("empty", body.GetProperty("status").GetString());
            Assert.Equal(0, body.GetProperty("items").GetArrayLength());
        }
    }

    [Fact]
    public async Task AnItemWithNoUsableScreenIsDroppedSoAPullRequestWithoutBaselineChangesIsNeverAnItem()
    {
        var path = Write(TempDir(), Feed(
            Item("none", screens: ""),
            Item("changed-without-before", screens: Screen(before: null)),
            Item("added-with-before-only", screens: Screen(status: "added", before: "b.png", after: null)),
            Item("bad-name", screens: Screen(name: "../etc")),
            Item("bad-image", screens: Screen(after: "../x.png")),
            Item("kept", screens: Screen(status: "added", before: null, after: "after-new.png"))));
        using var factory = Factory(path);

        var items = (await GetScreens(factory)).GetProperty("items");

        Assert.Equal("kept", Assert.Single(items.EnumerateArray()).GetProperty("id").GetString());
    }

    [Fact]
    public async Task AFieldThePublisherAddsNeverReachesThePage()
    {
        var path = Write(TempDir(), Feed(Item(extra: ",\"author\":\"someone@example.com\",\"diff\":\"secret\"", screens: Screen().Replace("}", ",\"path\":\"/home/x/y.png\"}", StringComparison.Ordinal))));
        using var factory = Factory(path);
        using var client = factory.CreateClient();

        var text = await (await client.GetAsync("/api/fleet/screens")).Content.ReadAsStringAsync();

        Assert.Contains("ld-212", text, StringComparison.Ordinal);
        Assert.DoesNotContain("someone@example.com", text, StringComparison.Ordinal);
        Assert.DoesNotContain("secret", text, StringComparison.Ordinal);
        Assert.DoesNotContain("/home/x", text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnUnsafeLinkIsDroppedAndALongTitleIsCut()
    {
        var long_ = new string('x', 400);
        var item = Item().Replace("https://github.com/lifekit-hq/lifekit-dashboard/pull/212", "javascript:alert(1)", StringComparison.Ordinal)
            .Replace("Root every routed page on cmn-page", long_, StringComparison.Ordinal);
        using var factory = Factory(Write(TempDir(), Feed(item)));

        var first = (await GetScreens(factory)).GetProperty("items")[0];

        Assert.Equal(JsonValueKind.Null, first.GetProperty("url").ValueKind);
        Assert.Equal(160, first.GetProperty("title").GetString()!.Length);
    }

    [Fact]
    public async Task ServesAnImageOnlyWhenTheFeedListsIt()
    {
        var path = Write(TempDir(), Feed(Item()), "ld-212/before-fleet-phone-light.png", "ld-212/after-fleet-phone-light.png", "ld-212/unlisted.png");
        using var factory = Factory(path);
        using var client = factory.CreateClient();

        var ok = await client.GetAsync("/api/fleet/screens/ld-212/before-fleet-phone-light.png");
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal("image/png", ok.Content.Headers.ContentType?.MediaType);
        Assert.Equal("nosniff", ok.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal(Png, await ok.Content.ReadAsByteArrayAsync());

        foreach (var url in new[]
        {
            "/api/fleet/screens/ld-212/unlisted.png",
            "/api/fleet/screens/other/before-fleet-phone-light.png",
            "/api/fleet/screens/ld-212/before-fleet-phone-light.txt",
            "/api/fleet/screens/ld-212/..%2Fhome-summary.json",
        })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(url)).StatusCode);
        }
    }

    [Fact]
    public async Task AScreenImageIsNotCompressedEvenWhenGzipIsAsked()
    {
        using var factory = Factory(Write(TempDir(), Feed(Item()), "ld-212/before-fleet-phone-light.png"));
        using var client = factory.CreateClient();
        using var req = new HttpRequestMessage(HttpMethod.Get, "/api/fleet/screens/ld-212/before-fleet-phone-light.png");
        req.Headers.AcceptEncoding.ParseAdd("gzip");

        var resp = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Empty(resp.Content.Headers.ContentEncoding);
    }

    [Fact]
    public async Task AListedImageThatIsNotThereIsMissing()
    {
        using var factory = Factory(Write(TempDir(), Feed(Item())));
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/fleet/screens/ld-212/after-fleet-phone-light.png")).StatusCode);
    }
}
