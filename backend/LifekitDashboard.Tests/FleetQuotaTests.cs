using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// GET /api/fleet/quota serves the publisher's sanitised quota copy (metrics/quota.jsonl and
/// metrics/quota-snapshot.json) from the directory of FLEET_SUMMARY_PATH. Tests write their own
/// fixtures and pin "now"; none read the live files.
/// </summary>
public class FleetQuotaTests
{
    // 2026-10-17T12:00:00Z
    private static readonly DateTimeOffset Now = new(2026, 10, 17, 12, 0, 0, TimeSpan.Zero);
    private static readonly long NowEpoch = Now.ToUnixTimeSeconds();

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

    private static string Write(string dir, string[]? history = null, string? snapshot = null)
    {
        Directory.CreateDirectory(Path.Combine(dir, "metrics"));
        if (history is not null)
        {
            File.WriteAllLines(Path.Combine(dir, "metrics", "quota.jsonl"), history);
        }
        if (snapshot is not null)
        {
            File.WriteAllText(Path.Combine(dir, "metrics", "quota-snapshot.json"), snapshot);
        }
        return Path.Combine(dir, "home-summary.json");
    }

    private static WebApplicationFactory<Program> Factory(string summaryPath) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", summaryPath);
            builder.ConfigureServices(s => s.AddSingleton<TimeProvider>(new FixedTime(Now)));
        });

    // `extra` adds fields the publisher does not write (an account key, an email, an error text),
    // to prove they never come back out.
    private static string Row(long ts, int? slot = 1, string used = "40", string extra = "") =>
        $$$"""{"ts":{{{ts}}},"slot":{{{(slot?.ToString() ?? "null")}}},"five_hour":{"percent_used":5,"resets_at":"2026-10-17T15:09:59.838861+00:00"},"seven_day":{"percent_used":{{{used}}},"resets_at":"2026-10-19T05:59:59.838888+00:00"},"fable_week":{"percent_used":3,"resets_at":"2026-10-19T05:59:59.839103+00:00"}""" + extra + "}";

    private static string Snapshot(long generated, string extra = "") =>
        $$$"""{"schema":"fleet-quota-snapshot.v1","generated_epoch":{{{generated}}},"windows":{"five_hour":{"percent_remaining":91,"burn_multiple":0.268,"reserve_percent_points":24.58,"resets_at":1792192200},"seven_day":{"percent_remaining":24,"burn_multiple":1.1624,"reserve_percent_points":-10.6,"resets_at":1792389600},"model:fable":{"percent_remaining":97}},"runway_seconds":124877,"projected_exhausted_at":1792305121,"runway_status":"projected_exhaustion","limiting_window":"seven_day" """ + extra + "}";

    private static async Task<(string Text, JsonElement Body)> Get(WebApplicationFactory<Program> factory, string url = "/api/fleet/quota")
    {
        using var client = factory.CreateClient();
        var resp = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        var text = await resp.Content.ReadAsStringAsync();
        return (text, JsonDocument.Parse(text).RootElement.Clone());
    }

    [Fact]
    public async Task ServesSlotsPercentagesAndTimesOldestFirst()
    {
        var path = Write(
            TempDir(),
            [Row(NowEpoch - 600, slot: 2, used: "12"), Row(NowEpoch - 3600), Row(NowEpoch - 600)],
            Snapshot(NowEpoch - 60));
        using var factory = Factory(path);

        var (_, body) = await Get(factory);

        Assert.Equal("fleet-quota.v1", body.GetProperty("schema").GetString());
        Assert.Equal("ok", body.GetProperty("status").GetString());
        Assert.Equal(NowEpoch, body.GetProperty("now").GetInt64());
        Assert.Equal(8, body.GetProperty("days").GetInt32());
        var rows = body.GetProperty("rows");
        Assert.Equal(3, rows.GetArrayLength());
        Assert.Equal(NowEpoch - 3600, rows[0].GetProperty("ts").GetInt64());
        Assert.Equal(1, rows[1].GetProperty("slot").GetInt32());
        Assert.Equal(2, rows[2].GetProperty("slot").GetInt32());
        var week = rows[1].GetProperty("seven_day");
        Assert.Equal(40, week.GetProperty("percent_used").GetDouble());
        Assert.Equal("2026-10-19T05:59:59Z", week.GetProperty("resets_at").GetString());

        var snapshot = body.GetProperty("snapshot");
        Assert.False(snapshot.GetProperty("stale").GetBoolean());
        Assert.Equal(1792305121, snapshot.GetProperty("projected_exhausted_at").GetInt64());
        Assert.Equal("projected_exhaustion", snapshot.GetProperty("runway_status").GetString());
        var seven = snapshot.GetProperty("windows").GetProperty("seven_day");
        Assert.Equal(24, seven.GetProperty("percent_remaining").GetDouble());
        Assert.Equal(1792389600, seven.GetProperty("resets_at").GetInt64());
        // A window the gauge gave only a percentage for keeps the rest null, not zero.
        Assert.Equal(JsonValueKind.Null, snapshot.GetProperty("windows").GetProperty("model:fable").GetProperty("burn_multiple").ValueKind);
    }

    [Fact]
    public async Task NeverReturnsAnAccountIdentifierOrAnyFieldOutsideTheContract()
    {
        const string key = "acct-PROBE-1";
        const string mail = "someone@example.com";
        var extra = $$$""","account_key":"{{{key}}}","email":"{{{mail}}}","plan":"max","source_tool":"quota-axi --json","error":"403 for {{{mail}}}","token":"sk-ant-oat01-abc" """;
        var path = Write(
            TempDir(),
            [Row(NowEpoch - 600, extra: extra), Row(NowEpoch - 300, slot: 3, used: "null", extra: extra)],
            Snapshot(NowEpoch - 60, extra: $$$""","account":"{{{key}}}","email":"{{{mail}}}" """));
        using var factory = Factory(path);

        var (text, body) = await Get(factory);

        foreach (var secret in new[] { key, mail, "sk-ant", "quota-axi", "\"plan\"", "403 for", "account" })
        {
            Assert.DoesNotContain(secret, text);
        }

        // The shape is fixed: these are the only names that can appear at each level.
        AssertNames(body, "schema", "status", "now", "days", "history_stale", "rows", "snapshot");
        foreach (var row in body.GetProperty("rows").EnumerateArray())
        {
            AssertNames(row, "ts", "slot", "five_hour", "seven_day", "fable_week");
            foreach (var window in new[] { "five_hour", "seven_day", "fable_week" })
            {
                AssertNames(row.GetProperty(window), "percent_used", "resets_at");
            }
        }
        var snapshot = body.GetProperty("snapshot");
        AssertNames(snapshot, "generated_epoch", "stale", "windows", "runway_seconds", "projected_exhausted_at", "runway_status", "limiting_window");
        foreach (var window in snapshot.GetProperty("windows").EnumerateObject())
        {
            AssertNames(window.Value, "percent_remaining", "burn_multiple", "reserve_percent_points", "resets_at");
        }
    }

    [Fact]
    public async Task AnUnknownWindowKeyStatusOrLimitingWindowNeverReachesTheResponse()
    {
        var snapshot = $$$"""{"schema":"fleet-quota-snapshot.v1","generated_epoch":{{{NowEpoch - 60}}},"windows":{"seven_day":{"percent_remaining":24},"acct-PROBE-1":{"percent_remaining":50},"user@example.com":{"percent_remaining":60}},"runway_status":"acct-PROBE-1","limiting_window":"user@example.com"}""";
        var path = Write(TempDir(), [Row(NowEpoch - 600)], snapshot);
        using var factory = Factory(path);

        var (text, body) = await Get(factory);

        Assert.DoesNotContain("PROBE", text);
        Assert.DoesNotContain("example.com", text);
        var served = body.GetProperty("snapshot");
        Assert.Equal(["seven_day"], served.GetProperty("windows").EnumerateObject().Select(p => p.Name));
        Assert.Equal(JsonValueKind.Null, served.GetProperty("runway_status").ValueKind);
        Assert.Equal(JsonValueKind.Null, served.GetProperty("limiting_window").ValueKind);
    }

    private static void AssertNames(JsonElement o, params string[] allowed)
    {
        Assert.All(o.EnumerateObject().Select(p => p.Name), name => Assert.Contains(name, allowed));
    }

    [Fact]
    public async Task AnUnreadableSampleKeepsItsSlotWithNullPercentages()
    {
        var unreadable = """{"ts":%TS%,"slot":3,"five_hour":{"percent_used":null,"resets_at":null},"seven_day":{"percent_used":null,"resets_at":null},"fable_week":{"percent_used":null,"resets_at":null}}"""
            .Replace("%TS%", (NowEpoch - 300).ToString());
        using var factory = Factory(Write(TempDir(), [unreadable]));

        var row = (await Get(factory)).Body.GetProperty("rows")[0];

        Assert.Equal(3, row.GetProperty("slot").GetInt32());
        Assert.Equal(JsonValueKind.Null, row.GetProperty("seven_day").GetProperty("percent_used").ValueKind);
        Assert.Equal(JsonValueKind.Null, row.GetProperty("seven_day").GetProperty("resets_at").ValueKind);
    }

    [Fact]
    public async Task IsEmptyNotAnErrorWhenNothingIsPublished()
    {
        using var noDir = Factory(Path.Combine(TempDir(), "home-summary.json"));
        var (_, none) = await Get(noDir);
        Assert.Equal("empty", none.GetProperty("status").GetString());
        Assert.Equal(0, none.GetProperty("rows").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, none.GetProperty("snapshot").ValueKind);

        var dir = TempDir();
        Directory.CreateDirectory(Path.Combine(dir, "metrics", "quota.jsonl")); // a directory where the file should be
        Directory.CreateDirectory(Path.Combine(dir, "metrics", "quota-snapshot.json"));
        using var unreadable = Factory(Path.Combine(dir, "home-summary.json"));
        Assert.Equal("empty", (await Get(unreadable)).Body.GetProperty("status").GetString());
    }

    [Fact]
    public async Task AnOldHistoryOrSnapshotIsStaleWithTheNumbersStillServed()
    {
        var oldRow = Row(NowEpoch - (4 * 3600));
        using var oldHistory = Factory(Write(TempDir(), [oldRow], Snapshot(NowEpoch - 60)));
        var (_, history) = await Get(oldHistory);
        Assert.Equal("stale", history.GetProperty("status").GetString());
        Assert.True(history.GetProperty("history_stale").GetBoolean());
        Assert.False(history.GetProperty("snapshot").GetProperty("stale").GetBoolean());
        Assert.Equal(1, history.GetProperty("rows").GetArrayLength());

        using var oldSnapshot = Factory(Write(TempDir(), [Row(NowEpoch - 600)], Snapshot(NowEpoch - (30 * 60))));
        var (_, snapshot) = await Get(oldSnapshot);
        Assert.Equal("stale", snapshot.GetProperty("status").GetString());
        Assert.False(snapshot.GetProperty("history_stale").GetBoolean());
        Assert.True(snapshot.GetProperty("snapshot").GetProperty("stale").GetBoolean());
    }

    [Fact]
    public async Task EitherPartAloneIsServed()
    {
        using var historyOnly = Factory(Write(TempDir(), [Row(NowEpoch - 600)]));
        var (_, a) = await Get(historyOnly);
        Assert.Equal("ok", a.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, a.GetProperty("snapshot").ValueKind);

        using var snapshotOnly = Factory(Write(TempDir(), snapshot: Snapshot(NowEpoch - 60)));
        var (_, b) = await Get(snapshotOnly);
        Assert.Equal("ok", b.GetProperty("status").GetString());
        Assert.Equal(0, b.GetProperty("rows").GetArrayLength());
    }

    [Fact]
    public async Task DaysWindowsTheHistoryAndIsClamped()
    {
        var path = Write(TempDir(), [Row(NowEpoch - (10 * 86_400)), Row(NowEpoch - (2 * 86_400)), Row(NowEpoch - 600)]);
        using var factory = Factory(path);

        Assert.Equal(2, (await Get(factory)).Body.GetProperty("rows").GetArrayLength());
        var all = (await Get(factory, "/api/fleet/quota?days=14")).Body;
        Assert.Equal(14, all.GetProperty("days").GetInt32());
        Assert.Equal(3, all.GetProperty("rows").GetArrayLength());

        Assert.Equal(90, (await Get(factory, "/api/fleet/quota?days=100000")).Body.GetProperty("days").GetInt32());
        Assert.Equal(8, (await Get(factory, "/api/fleet/quota?days=0")).Body.GetProperty("days").GetInt32());
        Assert.Equal(8, (await Get(factory, "/api/fleet/quota?days=abc")).Body.GetProperty("days").GetInt32());
        Assert.Equal(8, (await Get(factory, "/api/fleet/quota?days=-3")).Body.GetProperty("days").GetInt32());
    }

    [Fact]
    public async Task SkipsBadLinesAndOutOfRangeValuesAndKeepsTheRest()
    {
        var path = Write(
            TempDir(),
            [
                "not json",
                "[1,2]",
                "",
                """{"slot":1}""",
                Row(NowEpoch - 900, slot: 1, used: "140"),
                Row(NowEpoch - 800, slot: 1, used: "\"lots\""),
                Row(NowEpoch - 700, slot: 1, used: "41"),
                Row(NowEpoch - 700, slot: 1, used: "42"),
            ]);
        using var factory = Factory(path);

        var rows = (await Get(factory)).Body.GetProperty("rows");

        // A percentage outside 0-100 or of the wrong type is a null reading; the later line for the
        // same (ts, slot) wins.
        Assert.Equal(3, rows.GetArrayLength());
        Assert.Equal(JsonValueKind.Null, rows[0].GetProperty("seven_day").GetProperty("percent_used").ValueKind);
        Assert.Equal(JsonValueKind.Null, rows[1].GetProperty("seven_day").GetProperty("percent_used").ValueKind);
        Assert.Equal(42, rows[2].GetProperty("seven_day").GetProperty("percent_used").GetDouble());
    }

    [Fact]
    public async Task AMalformedSnapshotIsAbsentNotAnError()
    {
        foreach (var bad in new[] { "{", "[]", """{"schema":"other","generated_epoch":1}""", """{"schema":"fleet-quota-snapshot.v1"}""" })
        {
            using var factory = Factory(Write(TempDir(), [Row(NowEpoch - 600)], bad));
            Assert.Equal(JsonValueKind.Null, (await Get(factory)).Body.GetProperty("snapshot").ValueKind);
        }
    }
}
