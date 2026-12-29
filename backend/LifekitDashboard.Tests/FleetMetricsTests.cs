using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// GET /api/fleet/metrics serves metrics/daily.jsonl from the directory of FLEET_SUMMARY_PATH.
/// Tests write their own fixture and pin "today"; none read the live file.
/// </summary>
public class FleetMetricsTests
{
    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private static string TempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static string WriteDaily(string dir, params string[] lines)
    {
        Directory.CreateDirectory(Path.Combine(dir, "metrics"));
        File.WriteAllLines(Path.Combine(dir, "metrics", "daily.jsonl"), lines);
        return Path.Combine(dir, "home-summary.json");
    }

    private static WebApplicationFactory<Program> Factory(string summaryPath) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", summaryPath);
            builder.ConfigureServices(s => s.AddSingleton<TimeProvider>(new FixedTime(new DateTimeOffset(2026, 10, 13, 9, 0, 0, TimeSpan.Zero))));
        });

    // `runs` is raw JSON so a test can make it the wrong type; `extra` adds fields (unknown ones
    // included).
    private static string Row(
        string date,
        string home = "fm-vps",
        string runs = "10",
        string schema = "fleet-metrics-daily.v1",
        string extra = "") =>
        $$$"""{"schema":"{{{schema}}}","date":"{{{date}}}","home":"{{{home}}}","partial":false,"runs":{{{runs}}},"first_pass_runs":4,"fix_rounds":7,"merged_prs":3,"weighted_tokens":1000,"asks_new":{"t0":1,"t1":0,"t2":2,"untiered":3},"allowance_week_pct":null""" + extra + "}";

    private static async Task<JsonElement> Get(WebApplicationFactory<Program> factory, string url = "/api/fleet/metrics")
    {
        using var client = factory.CreateClient();
        var resp = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        return JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    [Fact]
    public async Task ServesTheRowsOldestFirstWithMissingValuesNull()
    {
        var path = WriteDaily(TempDir(), Row("2026-10-12"), Row("2026-10-11", extra: ""","ignored":1"""));
        using var factory = Factory(path);

        var body = await Get(factory);

        Assert.Equal(30, body.GetProperty("days").GetInt32());
        var rows = body.GetProperty("rows");
        Assert.Equal(2, rows.GetArrayLength());
        Assert.Equal("2026-10-11", rows[0].GetProperty("date").GetString());
        var row = rows[1];
        Assert.Equal(10, row.GetProperty("runs").GetInt32());
        Assert.Equal(3, row.GetProperty("asks_new").GetProperty("untiered").GetInt32());
        Assert.False(row.TryGetProperty("by_tier", out _));
        Assert.False(row.TryGetProperty("asks_avoidable", out _));
        Assert.Equal(JsonValueKind.Null, row.GetProperty("allowance_week_pct").ValueKind);
        Assert.Equal(JsonValueKind.Null, row.GetProperty("mem_available_min").ValueKind);
        Assert.False(row.TryGetProperty("ignored", out _));
    }

    [Fact]
    public async Task TheLastRowPerDateAndHomeWins()
    {
        var path = WriteDaily(
            TempDir(),
            Row("2026-10-12", runs: "9"),
            Row("2026-10-12", runs: "11"),
            Row("2026-10-12", home: "firstmate"));
        using var factory = Factory(path);

        var rows = (await Get(factory)).GetProperty("rows");

        Assert.Equal(2, rows.GetArrayLength());
        Assert.Equal("firstmate", rows[0].GetProperty("home").GetString());
        Assert.Equal("fm-vps", rows[1].GetProperty("home").GetString());
        Assert.Equal(11, rows[1].GetProperty("runs").GetInt32());
    }

    [Fact]
    public async Task DaysWindowsTheSeriesAndIsClamped()
    {
        var path = WriteDaily(TempDir(), Row("2026-10-13"), Row("2026-10-12"), Row("2026-10-10"), Row("2026-10-14"));
        using var factory = Factory(path);

        var two = await Get(factory, "/api/fleet/metrics?days=2");
        Assert.Equal(2, two.GetProperty("days").GetInt32());
        // 2026-10-14 is in the future of the pinned clock, so it is never served.
        Assert.Equal(["2026-10-12", "2026-10-13"], two.GetProperty("rows").EnumerateArray().Select(r => r.GetProperty("date").GetString()));

        Assert.Equal(366, (await Get(factory, "/api/fleet/metrics?days=100000")).GetProperty("days").GetInt32());
        Assert.Equal(30, (await Get(factory, "/api/fleet/metrics?days=0")).GetProperty("days").GetInt32());
        Assert.Equal(30, (await Get(factory, "/api/fleet/metrics?days=abc")).GetProperty("days").GetInt32());
        Assert.Equal(30, (await Get(factory, "/api/fleet/metrics?days=-3")).GetProperty("days").GetInt32());
    }

    [Fact]
    public async Task SkipsBadLinesAndOtherSchemasAndKeepsTheRest()
    {
        var path = WriteDaily(
            TempDir(),
            "not json",
            "[1,2]",
            "",
            Row("2026-10-12", schema: "fleet-metrics-daily.v2"),
            Row("12/10/2026"),
            """{"schema":"fleet-metrics-daily.v1","home":"fm-vps"}""",
            Row("2026-10-11", runs: "\"many\""),
            Row("2026-10-13"));
        using var factory = Factory(path);

        var rows = (await Get(factory)).GetProperty("rows");

        Assert.Equal(2, rows.GetArrayLength());
        // A wrong-typed number is missing, not a failed row.
        Assert.Equal(JsonValueKind.Null, rows[0].GetProperty("runs").ValueKind);
        Assert.Equal(4, rows[0].GetProperty("first_pass_runs").GetInt32());
    }

    [Fact]
    public async Task IsAnEmptySeriesWhenTheFileOrDirectoryIsMissing()
    {
        using var noDir = Factory(Path.Combine(TempDir(), "home-summary.json"));
        Assert.Equal(0, (await Get(noDir)).GetProperty("rows").GetArrayLength());

        var dir = TempDir();
        Directory.CreateDirectory(Path.Combine(dir, "metrics", "daily.jsonl")); // a directory where the file should be
        using var unreadable = Factory(Path.Combine(dir, "home-summary.json"));
        Assert.Equal(0, (await Get(unreadable)).GetProperty("rows").GetArrayLength());
    }
}
