using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// GET /api/fleet/journal serves the publisher's daily activity journal and the latest retro
/// board's link from the directory of FLEET_SUMMARY_PATH. A value the publisher could not read is
/// the string "unavailable", never a zero. Tests write their own fixtures.
/// </summary>
public class FleetJournalTests
{
    private static string TempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static string Row(string date = "2026-11-18", string spend = "123456", string extra = "") =>
        $$$"""{"schema":"fleet-activity-journal.v1","date":"{{{date}}}","recorded_epoch":1800000000,"merged_prs_by_repo":{"lifekit-hq/lifekit-dashboard":3,"lifekit-hq/lifekit-stack":1},"decisions_owner":2,"decisions_taken_for_owner":{"total":4,"by_ruling":{"P8":3,"Q3":1}},"failed_tasks":0,"red_ci_runs":1,"stalled_task_hours":2.5,"fleet_weighted_tokens":{{{spend}}},"devclaw_sessions":7,"openclaw_runs":12,"openclaw_errors":0,"clip_stats":"unavailable"{{{extra}}}}""";

    private static string Write(string dir, params string[] rows)
    {
        Directory.CreateDirectory(Path.Combine(dir, "journal"));
        File.WriteAllText(Path.Combine(dir, "journal", "activity.jsonl"), string.Join("\n", rows) + "\n");
        return Path.Combine(dir, "home-summary.json");
    }

    private static WebApplicationFactory<Program> Factory(string summaryPath) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.UseSetting("FLEET_SUMMARY_PATH", summaryPath));

    private static async Task<JsonElement> Get(WebApplicationFactory<Program> factory, string url = "/api/fleet/journal")
    {
        using var client = factory.CreateClient();
        var resp = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        return JsonDocument.Parse(await resp.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    [Fact]
    public async Task ServesTheRowsOldestFirstWithEveryField()
    {
        using var factory = Factory(Write(TempDir(), Row("2026-11-19"), Row("2026-11-18")));

        var body = await Get(factory);

        Assert.Equal("fleet-journal.v1", body.GetProperty("schema").GetString());
        Assert.Equal("ok", body.GetProperty("status").GetString());
        var days = body.GetProperty("days");
        Assert.Equal(2, days.GetArrayLength());
        Assert.Equal("2026-11-18", days[0].GetProperty("date").GetString());
        var day = days[1];
        Assert.Equal(3, day.GetProperty("merged_prs_by_repo").GetProperty("lifekit-hq/lifekit-dashboard").GetInt64());
        Assert.Equal(2, day.GetProperty("decisions_owner").GetInt64());
        Assert.Equal(4, day.GetProperty("decisions_taken_for_owner").GetProperty("total").GetInt64());
        Assert.Equal(3, day.GetProperty("decisions_taken_for_owner").GetProperty("by_ruling").GetProperty("P8").GetInt64());
        Assert.Equal(0, day.GetProperty("failed_tasks").GetInt64());
        Assert.Equal(1, day.GetProperty("red_ci_runs").GetInt64());
        Assert.Equal(2.5, day.GetProperty("stalled_task_hours").GetDouble());
        Assert.Equal(123456, day.GetProperty("fleet_weighted_tokens").GetInt64());
        Assert.Equal(7, day.GetProperty("devclaw_sessions").GetInt64());
        Assert.Equal(12, day.GetProperty("openclaw_runs").GetInt64());
        Assert.Equal(0, day.GetProperty("openclaw_errors").GetInt64());
    }

    [Fact]
    public async Task AnUnavailableValueStaysTheStringAndANumberStaysANumber()
    {
        using var factory = Factory(Write(TempDir(), Row("2026-11-18", spend: "\"unavailable\""), Row("2026-11-19", spend: "99")));

        var days = (await Get(factory)).GetProperty("days");

        Assert.Equal(JsonValueKind.String, days[0].GetProperty("fleet_weighted_tokens").ValueKind);
        Assert.Equal("unavailable", days[0].GetProperty("fleet_weighted_tokens").GetString());
        Assert.Equal(99, days[1].GetProperty("fleet_weighted_tokens").GetInt64());
        Assert.False(days[0].TryGetProperty("clip_stats", out _));
    }

    [Fact]
    public async Task AValueOfTheWrongShapeIsUnavailableNeverZero()
    {
        var bad = Row("2026-11-18").Replace("\"failed_tasks\":0", "\"failed_tasks\":\"many\"").Replace("\"decisions_owner\":2", "\"decisions_owner\":-1").Replace("\"merged_prs_by_repo\":{", "\"merged_prs_by_repo\":{\"x\":\"y\",");
        using var factory = Factory(Write(TempDir(), bad));

        var day = (await Get(factory)).GetProperty("days")[0];

        Assert.Equal("unavailable", day.GetProperty("failed_tasks").GetString());
        Assert.Equal("unavailable", day.GetProperty("decisions_owner").GetString());
        Assert.Equal("unavailable", day.GetProperty("merged_prs_by_repo").GetString());
    }

    [Fact]
    public async Task OnlyTheNewestFourteenDaysAreServedAndALaterLineForADateWins()
    {
        var rows = Enumerable.Range(1, 20).Select(d => Row($"2026-10-{d:00}")).Append(Row("2026-10-20", spend: "7")).ToArray();
        using var factory = Factory(Write(TempDir(), rows));

        var days = (await Get(factory)).GetProperty("days");

        Assert.Equal(14, days.GetArrayLength());
        Assert.Equal("2026-10-07", days[0].GetProperty("date").GetString());
        Assert.Equal(7, days[13].GetProperty("fleet_weighted_tokens").GetInt64());
    }

    [Fact]
    public async Task NoJournalOrAnUnusableOneIsAnEmptyListNotAnError()
    {
        var dir = TempDir();
        using (var factory = Factory(Path.Combine(dir, "home-summary.json")))
        {
            Assert.Equal("empty", (await Get(factory)).GetProperty("status").GetString());
        }
        using var junk = Factory(Write(TempDir(), "{not json", """{"schema":"other.v1","date":"2026-11-18"}""", Row("not-a-date")));
        var body = await Get(junk);
        Assert.Equal("empty", body.GetProperty("status").GetString());
        Assert.Equal(0, body.GetProperty("days").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("retro").ValueKind);
    }

    [Fact]
    public async Task TheLatestRetroBoardIsLinkedAndServedAsText()
    {
        var dir = TempDir();
        var path = Write(dir, Row());
        var retro = Path.Combine(dir, "journal", "retro");
        Directory.CreateDirectory(retro);
        File.WriteAllText(Path.Combine(retro, "2026-10-01_2026-10-14.md"), "# old\n");
        File.WriteAllText(Path.Combine(retro, "2026-10-15_2026-10-28.md"), "# Retro 2026-10-15 to 2026-10-28\n");
        File.WriteAllText(Path.Combine(retro, "notes.md"), "ignored");
        using var factory = Factory(path);

        var body = await Get(factory);

        var link = body.GetProperty("retro");
        Assert.Equal("2026-10-15", link.GetProperty("from").GetString());
        Assert.Equal("2026-10-28", link.GetProperty("to").GetString());
        Assert.Equal("/api/fleet/journal/retro/2026-10-15_2026-10-28.md", link.GetProperty("url").GetString());
        using var client = factory.CreateClient();
        var resp = await client.GetAsync(link.GetProperty("url").GetString());
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.StartsWith("text/plain", resp.Content.Headers.ContentType?.ToString());
        Assert.Contains("# Retro 2026-10-15", await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task NoRetroBoardMeansNullAndAnUnknownOrMalformedNameIs404()
    {
        using var factory = Factory(Write(TempDir(), Row()));

        Assert.Equal(JsonValueKind.Null, (await Get(factory)).GetProperty("retro").ValueKind);
        using var client = factory.CreateClient();
        foreach (var url in new[] { "/api/fleet/journal/retro/2026-10-15_2026-10-28.md", "/api/fleet/journal/retro/..%2Factivity.md", "/api/fleet/journal/retro/x.md" })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(url)).StatusCode);
        }
    }
}
