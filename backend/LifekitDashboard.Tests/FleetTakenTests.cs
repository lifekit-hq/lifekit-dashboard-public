using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The "Taken for you" pull feed: GET /api/fleet/taken serves the publisher's taken-for-you.json
/// from the directory of FLEET_SUMMARY_PATH. Tests write their own fixtures.
/// </summary>
public class FleetTakenTests
{
    private static string TempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static string Item(string id = "p16-0123456789abcdef", long ts = 1800000000, string subject = "lifekit-dashboard#212", string outcome = "merged", string ruling = "P8", string? home = "fm-vps", string extra = "") =>
        $$"""{"id":"{{id}}","source":"p16","ts":{{ts}},"ruling":"{{ruling}}","subject":"{{subject}}","outcome":"{{outcome}}","line":"{{outcome}} {{subject}} ({{ruling}})","class":"github.merge-green","actor":"firstmate","home_id":{{(home is null ? "null" : $"\"{home}\"")}}{{extra}}""" + "}";

    private static string Feed(params string[] items) =>
        $$$"""{"schema":"fleet-taken-feed.v1","generated_epoch":1800000100,"sources":{"p16":{"read":true,"lines":2,"skipped":0}},"items":[{{{string.Join(",", items)}}}]}""";

    private static string Write(string dir, string? feed)
    {
        if (feed is not null)
        {
            File.WriteAllText(Path.Combine(dir, "taken-for-you.json"), feed);
        }
        return Path.Combine(dir, "home-summary.json");
    }

    private static WebApplicationFactory<Program> Factory(string summaryPath) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", summaryPath);
        });

    private static async Task<JsonElement> GetTaken(WebApplicationFactory<Program> factory)
    {
        using var client = factory.CreateClient();
        var resp = await client.GetAsync("/api/fleet/taken");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        return JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    [Fact]
    public async Task ServesTheLinesNewestFirstWithTheirFields()
    {
        var path = Write(TempDir(), Feed(Item("p16-aaaaaaaaaaaaaaaa", ts: 1799990000, subject: "old"), Item("self-calls-bbbbbbbbbbbbbbbb", ts: 1800000000, outcome: "self-answered", ruling: "Q3", home: null)));
        using var factory = Factory(path);

        var body = await GetTaken(factory);

        Assert.Equal("fleet-taken.v1", body.GetProperty("schema").GetString());
        Assert.Equal("ok", body.GetProperty("status").GetString());
        Assert.Equal(1800000100, body.GetProperty("generated_epoch").GetInt64());
        var items = body.GetProperty("items");
        Assert.Equal(2, items.GetArrayLength());
        Assert.Equal("self-calls-bbbbbbbbbbbbbbbb", items[0].GetProperty("id").GetString());
        Assert.Equal("Q3", items[0].GetProperty("ruling").GetString());
        Assert.Equal("self-answered lifekit-dashboard#212 (Q3)", items[0].GetProperty("line").GetString());
        Assert.Equal(JsonValueKind.Null, items[0].GetProperty("home_id").ValueKind);
        Assert.Equal("fm-vps", items[1].GetProperty("home_id").GetString());
    }

    [Fact]
    public async Task NoFeedOrAnUnusableOneIsAnEmptyListNotAnError()
    {
        foreach (var feed in new string?[] { null, "{not json", "[]", """{"schema":"other.v1","items":[]}""", Feed() })
        {
            using var factory = Factory(Write(TempDir(), feed));
            var body = await GetTaken(factory);
            Assert.Equal("empty", body.GetProperty("status").GetString());
            Assert.Equal(0, body.GetProperty("items").GetArrayLength());
        }
    }

    [Fact]
    public async Task AnEmptyPublishedFeedStillCarriesWhenItWasWritten()
    {
        using var factory = Factory(Write(TempDir(), Feed()));

        var body = await GetTaken(factory);

        Assert.Equal(1800000100, body.GetProperty("generated_epoch").GetInt64());
    }

    [Fact]
    public async Task AnItemMissingAFieldTheLineNeedsIsSkippedAndARepeatedIdIsKeptOnce()
    {
        var path = Write(TempDir(), Feed(
            Item("../x"),
            """{"id":"p16-1","ts":1800000000,"ruling":"P8","subject":"s"}""",
            """{"id":"p16-2","ts":0,"ruling":"P8","subject":"s","outcome":"merged"}""",
            Item("kept"),
            Item("kept", subject: "twice")));
        using var factory = Factory(path);

        var items = (await GetTaken(factory)).GetProperty("items");

        Assert.Equal("kept", Assert.Single(items.EnumerateArray()).GetProperty("id").GetString());
    }

    [Fact]
    public async Task AFieldThePublisherAddsNeverReachesThePage()
    {
        var path = Write(TempDir(), Feed(Item(extra: ",\"answer\":\"secret answer\",\"path\":\"/home/x/y\"")));
        using var factory = Factory(path);
        using var client = factory.CreateClient();

        var text = await (await client.GetAsync("/api/fleet/taken")).Content.ReadAsStringAsync();

        Assert.Contains("p16-0123456789abcdef", text, StringComparison.Ordinal);
        Assert.DoesNotContain("secret answer", text, StringComparison.Ordinal);
        Assert.DoesNotContain("/home/x", text, StringComparison.Ordinal);
        Assert.DoesNotContain("github.merge-green", text, StringComparison.Ordinal);
        Assert.DoesNotContain("actor", text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ALongSubjectIsCutToOneLine()
    {
        using var factory = Factory(Write(TempDir(), Feed(Item(subject: new string('x', 400)))));

        var first = (await GetTaken(factory)).GetProperty("items")[0];

        Assert.Equal(160, first.GetProperty("subject").GetString()!.Length);
        Assert.EndsWith("…", first.GetProperty("subject").GetString(), StringComparison.Ordinal);
    }
}
