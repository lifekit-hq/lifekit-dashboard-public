using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// GET /api/fleet serves the publisher's summary from FLEET_SUMMARY_PATH.
/// Tests write their own fixture file; none read the live one.
/// </summary>
public class FleetEndpointTests
{
    private static string TempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static WebApplicationFactory<Program> Factory(string summaryPath) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.UseSetting("FLEET_SUMMARY_PATH", summaryPath));

    [Fact]
    public async Task ServesThePublishedSummaryUntouched()
    {
        var path = Path.Combine(TempDir(), "home-summary.json");
        const string body = """
            {"schema":"fm-secondmate-home-summary.v1","generated_epoch":1790929601,
             "active_children":[{"id":"t1","state":"working"}],
             "decisions_open":[{"id":"d1","board_url":"https://lavish.example/session/abc"}]}
            """;
        File.WriteAllText(path, body);
        using var factory = Factory(path);
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/fleet");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("application/json", resp.Content.Headers.ContentType?.MediaType);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal(1790929601, doc.RootElement.GetProperty("generated_epoch").GetInt64());
        Assert.Equal("t1", doc.RootElement.GetProperty("active_children")[0].GetProperty("id").GetString());
    }

    [Fact]
    public async Task Is404JsonWhenTheFileIsMissing()
    {
        using var factory = Factory(Path.Combine(TempDir(), "absent.json"));
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/fleet");

        Assert.Equal(HttpStatusCode.NotFound, resp.StatusCode);
        Assert.Equal("application/json", resp.Content.Headers.ContentType?.MediaType);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal("missing", doc.RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Is404JsonWhenTheDirectoryIsMissing()
    {
        using var factory = Factory(Path.Combine(TempDir(), "no-such-dir", "home-summary.json"));
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/fleet");

        Assert.Equal(HttpStatusCode.NotFound, resp.StatusCode);
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[1,2]")]
    [InlineData("{\"schema\":\"x\"}")]
    [InlineData("{\"generated_epoch\":\"soon\"}")]
    public async Task Is503JsonWhenTheFileIsUnusable(string content)
    {
        var path = Path.Combine(TempDir(), "home-summary.json");
        File.WriteAllText(path, content);
        using var factory = Factory(path);
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/fleet");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, resp.StatusCode);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal("unreadable", doc.RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task ServesAPublishedReportBesideTheSummaryAsPlainText()
    {
        var dir = TempDir();
        Directory.CreateDirectory(Path.Combine(dir, "reports", "scout-a"));
        File.WriteAllText(Path.Combine(dir, "reports", "scout-a", "report.md"), "# Scout A\n");
        using var factory = Factory(Path.Combine(dir, "home-summary.json"));
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/reports/scout-a/report.md");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("text/plain", resp.Content.Headers.ContentType?.MediaType);
        Assert.Equal("nosniff", resp.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("# Scout A\n", await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task GzipsTheSummaryJsonAndAReportWhenAsked()
    {
        var dir = TempDir();
        Directory.CreateDirectory(Path.Combine(dir, "reports", "scout-a"));
        File.WriteAllText(Path.Combine(dir, "home-summary.json"),
            "{\"schema\":\"fm-secondmate-home-summary.v1\",\"generated_epoch\":1790929601,\"pad\":\"" + new string('x', 2000) + "\"}");
        File.WriteAllText(Path.Combine(dir, "reports", "scout-a", "report.md"), new string('y', 2000));
        using var factory = Factory(Path.Combine(dir, "home-summary.json"));
        using var client = factory.CreateClient();

        foreach (var url in new[] { "/api/fleet", "/api/reports/scout-a/report.md" })
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.AcceptEncoding.ParseAdd("gzip");
            var resp = await client.SendAsync(req);

            Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
            Assert.Contains("gzip", resp.Content.Headers.ContentEncoding);
        }
    }

    [Theory]
    [InlineData("absent")]
    [InlineData("..")]
    [InlineData("%2e%2e")]
    [InlineData("a..b")]
    [InlineData("-x")]
    public async Task AReportThatIsNotThereOrNotASlugIs404(string id)
    {
        var dir = TempDir();
        File.WriteAllText(Path.Combine(dir, "secret.md"), "nope");
        using var factory = Factory(Path.Combine(dir, "home-summary.json"));
        using var client = factory.CreateClient();

        var resp = await client.GetAsync($"/api/reports/{id}/report.md");

        Assert.Equal(HttpStatusCode.NotFound, resp.StatusCode);
    }
}
