using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// Platform contract endpoints (lifekit-stack docs/platform-contract.md):
/// /healthz, /readyz and /metrics answer anonymously with a non-HTML body.
/// </summary>
public class HealthEndpointsTests
{
    private static WebApplicationFactory<Program> Factory(string? webRoot = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            if (webRoot is not null)
            {
                builder.UseWebRoot(webRoot);
            }
        });

    private static string EmptyWebRoot()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static string WebRootWithSpa()
    {
        var dir = EmptyWebRoot();
        File.WriteAllText(Path.Combine(dir, "index.html"), "<!doctype html><title>spa</title>");
        return dir;
    }

    [Fact]
    public async Task HealthzIsAnonymousJson()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("application/json", resp.Content.Headers.ContentType?.MediaType);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal("ok", doc.RootElement.GetProperty("status").GetString());
        Assert.False(string.IsNullOrEmpty(doc.RootElement.GetProperty("version").GetString()));
    }

    [Fact]
    public async Task HealthzAnswersEvenWithoutSpa()
    {
        // Liveness is about the process, not what it has to serve.
        using var factory = Factory(EmptyWebRoot());
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
    }

    [Fact]
    public async Task ReadyzIs200WhenSpaPresent()
    {
        using var factory = Factory(WebRootWithSpa());
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/readyz");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("application/json", resp.Content.Headers.ContentType?.MediaType);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal("ready", doc.RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task ReadyzIs503WithReasonWhenSpaMissing()
    {
        using var factory = Factory(EmptyWebRoot());
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/readyz");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, resp.StatusCode);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal("not ready", doc.RootElement.GetProperty("status").GetString());
        var problems = doc.RootElement.GetProperty("problems").EnumerateArray().Select(p => p.GetString()).ToList();
        Assert.Contains("SPA bundle missing (wwwroot/index.html)", problems);
    }

    [Fact]
    public async Task MetricsIsAnonymousPrometheusText()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/metrics");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var contentType = resp.Content.Headers.ContentType?.ToString() ?? "";
        // What the platform contract checker accepts (PROM_TYPES): the
        // Prometheus text exposition content type, version parameter first.
        Assert.StartsWith("text/plain; version=0.0.4", contentType);
    }

    [Fact]
    public async Task UnknownPathsServeTheLinksPage()
    {
        // No /api/* surface is left: every other path falls back to the page.
        using var factory = Factory(WebRootWithSpa());
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/prs");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("text/html", resp.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task PageIsBrotliCompressedWhenTheBrowserAccepts()
    {
        // The SPA fallback is the one response not precompressed at publish,
        // so the compression middleware has to cover it.
        using var factory = Factory(WebRootWithSpa());
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.AcceptEncoding.ParseAdd("br");

        var resp = await client.GetAsync("/");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("text/html", resp.Content.Headers.ContentType?.MediaType);
        Assert.Equal(["br"], resp.Content.Headers.ContentEncoding);
        Assert.Contains("Accept-Encoding", resp.Headers.Vary);
    }

    [Fact]
    public async Task ApiJsonIsCompressedWhenTheBrowserAcceptsCompression()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.AcceptEncoding.ParseAdd("br, gzip");

        var resp = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal(["br"], resp.Content.Headers.ContentEncoding);
    }

    [Fact]
    public async Task ApiJsonStaysIdentityWhenNoCompressionIsAccepted()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/healthz");

        Assert.Empty(resp.Content.Headers.ContentEncoding);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal("ok", doc.RootElement.GetProperty("status").GetString());
    }
}
