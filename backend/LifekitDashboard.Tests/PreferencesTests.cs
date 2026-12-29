using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LifekitDashboard.Relay;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// GET and PATCH /api/me/preferences: the per-user appearance behind the app-shell
/// standard. Every test has its own temp SQLite file; the identity is the edge's
/// forwarded email.
/// </summary>
public class PreferencesTests
{
    private const string Proof = "edge-proof-for-tests";
    private const string PreferencesPath = "/api/me/preferences";

    private static string TempDb() =>
        Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"), "push.db");

    private static WebApplicationFactory<Program> Factory(string db, bool withProof = true)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(db)!);
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", Path.Combine(Path.GetDirectoryName(db)!, "absent.json"));
            builder.UseSetting("PUSH_DB_PATH", db);
            if (withProof) builder.UseSetting("RELAY_EDGE_PROOF", Proof);
        });
    }

    private static HttpClient Client(WebApplicationFactory<Program> factory, string email = "owner@example.com")
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(EdgeGate.ProofHeader, Proof);
        client.DefaultRequestHeaders.Add(EdgeGate.IdentityHeader, email);
        return client;
    }

    private static Task<HttpResponseMessage> Patch(HttpClient client, object body) =>
        client.PatchAsJsonAsync(PreferencesPath, body);

    private static async Task<JsonElement> Json(HttpResponseMessage resp) =>
        await resp.Content.ReadFromJsonAsync<JsonElement>();

    [Fact]
    public async Task ANewUserGetsTheSystemThemeAndNothingElse()
    {
        using var factory = Factory(TempDb());
        using var client = Client(factory);

        var resp = await client.GetAsync(PreferencesPath);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("""{"appearance":{"theme":"system"}}""", await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task PatchStoresTheAppearanceAndLowercasesTheSeed()
    {
        using var factory = Factory(TempDb());
        using var client = Client(factory);

        var patched = await Patch(client, new { appearance = new { theme = "dark", seed = "#AABBCC", intensity = 0.25 } });
        var read = await Json(await client.GetAsync(PreferencesPath));

        Assert.Equal(HttpStatusCode.OK, patched.StatusCode);
        Assert.Equal("""{"appearance":{"theme":"dark","seed":"#aabbcc","intensity":0.25}}""", await patched.Content.ReadAsStringAsync());
        Assert.Equal("dark", read.GetProperty("appearance").GetProperty("theme").GetString());
        Assert.Equal("#aabbcc", read.GetProperty("appearance").GetProperty("seed").GetString());
    }

    [Fact]
    public async Task APresentAppearanceReplacesTheStoredOneWholesale()
    {
        using var factory = Factory(TempDb());
        using var client = Client(factory);
        await Patch(client, new { appearance = new { theme = "dark", seed = "#112233", intensity = 0.5 } });

        var resp = await Patch(client, new { appearance = new { theme = "light" } });

        Assert.Equal("""{"appearance":{"theme":"light"}}""", await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task APatchWithoutAppearanceLeavesItUntouched()
    {
        using var factory = Factory(TempDb());
        using var client = Client(factory);
        await Patch(client, new { appearance = new { theme = "dark", seed = "#112233" } });

        var resp = await Patch(client, new { });

        Assert.Equal("""{"appearance":{"theme":"dark","seed":"#112233"}}""", await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task EachUserHasTheirOwnPreferencesWhateverTheEmailCase()
    {
        using var factory = Factory(TempDb());
        using var owner = Client(factory, "Owner@Example.com");
        using var other = Client(factory, "other@example.com");
        await Patch(owner, new { appearance = new { theme = "dark" } });

        var again = await Json(await Client(factory, "owner@example.com").GetAsync(PreferencesPath));
        var theirs = await Json(await other.GetAsync(PreferencesPath));

        Assert.Equal("dark", again.GetProperty("appearance").GetProperty("theme").GetString());
        Assert.Equal("system", theirs.GetProperty("appearance").GetProperty("theme").GetString());
    }

    [Fact]
    public async Task PreferencesSurviveARestartOfTheHost()
    {
        var db = TempDb();
        using (var first = Factory(db))
        {
            await Patch(Client(first), new { appearance = new { theme = "dark", seed = "#112233" } });
        }
        using var second = Factory(db);

        var read = await Json(await Client(second).GetAsync(PreferencesPath));

        Assert.Equal("dark", read.GetProperty("appearance").GetProperty("theme").GetString());
        Assert.Equal("#112233", read.GetProperty("appearance").GetProperty("seed").GetString());
    }

    [Theory]
    [InlineData("""{"appearance":{"theme":"sepia"}}""", "appearance.theme")]
    [InlineData("""{"appearance":{"seed":"#112233"}}""", "appearance.theme")]
    [InlineData("""{"appearance":{"theme":"dark","seed":"blue"}}""", "appearance.seed")]
    [InlineData("""{"appearance":{"theme":"dark","seed":"#12345"}}""", "appearance.seed")]
    [InlineData("""{"appearance":{"theme":"dark","intensity":1.5}}""", "appearance.intensity")]
    [InlineData("""{"appearance":{"theme":"dark","intensity":-0.1}}""", "appearance.intensity")]
    public async Task AnInvalidAppearanceIsRefusedAndNothingIsStored(string body, string field)
    {
        using var factory = Factory(TempDb());
        using var client = Client(factory);

        var resp = await client.PatchAsync(PreferencesPath, new StringContent(body, System.Text.Encoding.UTF8, "application/json"));
        var json = await Json(resp);

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Equal("invalid", json.GetProperty("status").GetString());
        Assert.True(json.GetProperty("errors").TryGetProperty(field, out _));
        var read = await Json(await client.GetAsync(PreferencesPath));
        Assert.Equal("system", read.GetProperty("appearance").GetProperty("theme").GetString());
    }

    [Fact]
    public async Task AWronglyTypedBodyIsABadRequest()
    {
        using var factory = Factory(TempDb());
        using var client = Client(factory);

        var resp = await client.PatchAsync(PreferencesPath,
            new StringContent("""{"appearance":{"theme":5}}""", System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task ARequestThatSkippedTheEdgeIsRefused()
    {
        using var factory = Factory(TempDb());
        using var noHeaders = factory.CreateClient();
        using var wrongProof = factory.CreateClient();
        wrongProof.DefaultRequestHeaders.Add(EdgeGate.ProofHeader, "guess");
        wrongProof.DefaultRequestHeaders.Add(EdgeGate.IdentityHeader, "owner@example.com");

        Assert.Equal(HttpStatusCode.Unauthorized, (await noHeaders.GetAsync(PreferencesPath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await wrongProof.GetAsync(PreferencesPath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Patch(wrongProof, new { appearance = new { theme = "dark" } })).StatusCode);
    }

    [Fact]
    public async Task WithNoEdgeProofConfiguredTheEndpointIsClosed()
    {
        using var factory = Factory(TempDb(), withProof: false);
        using var client = Client(factory);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.GetAsync(PreferencesPath)).StatusCode);
    }

    [Fact]
    public async Task AnUnwritableStoreIsUnavailableNotACrash()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        // The database path is a directory, which SQLite cannot open.
        Directory.CreateDirectory(Path.Combine(dir, "push.db"));
        using var factory = Factory(Path.Combine(dir, "push.db"));
        using var client = Client(factory);

        var resp = await client.GetAsync(PreferencesPath);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, resp.StatusCode);
        Assert.Equal("unavailable", (await Json(resp)).GetProperty("status").GetString());
    }
}
