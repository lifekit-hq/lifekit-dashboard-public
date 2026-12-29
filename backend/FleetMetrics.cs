using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace LifekitDashboard;

/// <summary>
/// Reads the publisher's <c>metrics/daily.jsonl</c> (schema fleet-metrics-daily.v1, one count row
/// per (date, home), appended; a later row for the same key supersedes the earlier one) from the
/// directory that holds home-summary.json. The file is only ever read, and a bad file or a bad
/// line is an empty or shorter series, never an error: the chart is history, not a health signal.
/// </summary>
public sealed class FleetMetrics(string summaryPath)
{
    public const string RowSchema = "fleet-metrics-daily.v1";
    public const int DefaultDays = 30;
    public const int MaxDays = 366;

    private string File => Path.Combine(Path.GetDirectoryName(Path.GetFullPath(summaryPath))!, "metrics", "daily.jsonl");

    /// <summary>The <c>days</c> query value as a window size: absent, not a positive integer or
    /// zero is the default, anything above the cap is the cap.</summary>
    public static int ClampDays(string? raw) =>
        int.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var days) && days > 0
            ? Math.Min(days, MaxDays)
            : DefaultDays;

    /// <summary>The last row per (date, home) in the <paramref name="days"/> UTC days ending
    /// <paramref name="today"/>, oldest first.</summary>
    public IReadOnlyList<MetricsRow> Read(int days, DateOnly today)
    {
        string[] lines;
        try
        {
            lines = System.IO.File.ReadAllLines(File);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return [];
        }

        var from = today.AddDays(1 - days);
        var latest = new Dictionary<(DateOnly, string), MetricsRow>();
        foreach (var line in lines)
        {
            if (Parse(line) is { } row && row.DateOnly >= from && row.DateOnly <= today)
            {
                latest[(row.DateOnly, row.Home)] = row;
            }
        }
        return [.. latest.Values.OrderBy(r => r.DateOnly).ThenBy(r => r.Home, StringComparer.Ordinal)];
    }

    private static MetricsRow? Parse(string line)
    {
        if (string.IsNullOrWhiteSpace(line))
        {
            return null;
        }
        try
        {
            using var doc = JsonDocument.Parse(line);
            var o = doc.RootElement;
            if (o.ValueKind != JsonValueKind.Object
                || Str(o, "schema") != RowSchema
                || Str(o, "date") is not { } date
                || !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)
                || Str(o, "home") is not { Length: > 0 } home)
            {
                return null;
            }

            var asks = o.TryGetProperty("asks_new", out var a) && a.ValueKind == JsonValueKind.Object ? a : default;

            return new MetricsRow
            {
                Date = date,
                DateOnly = day,
                Home = home,
                Partial = o.TryGetProperty("partial", out var p) && p.ValueKind == JsonValueKind.True,
                Runs = Num(o, "runs"),
                FirstPassRuns = Num(o, "first_pass_runs"),
                FixRounds = Num(o, "fix_rounds"),
                MergedPrs = Num(o, "merged_prs"),
                WeightedTokens = Num(o, "weighted_tokens"),
                StallTaskHours = Num(o, "stall_task_hours"),
                AsksNew = asks.ValueKind == JsonValueKind.Object
                    ? new AskTiers(Num(asks, "t0"), Num(asks, "t1"), Num(asks, "t2"), Num(asks, "untiered"))
                    : null,
                AskAnswerHoursMedian = Num(o, "ask_answer_hours_median"),
                AllowanceWeekPct = Num(o, "allowance_week_pct"),
                FiveHourPeakPct = Num(o, "five_hour_peak_pct"),
                PeakWorkers = Num(o, "peak_workers"),
                MemAvailableMin = Num(o, "mem_available_min"),
                SwapUsedMax = Num(o, "swap_used_max"),
                PsiSomeMax = Num(o, "psi_some_max"),
            };
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? Str(JsonElement o, string name) =>
        o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    // null for absent, null or non-numeric: a missing measurement is never a zero.
    private static double? Num(JsonElement o, string name) =>
        o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d)
            ? d
            : null;
}

/// <summary>One (date, home) count row as served. A null field is missing, not zero.</summary>
public sealed class MetricsRow
{
    [JsonPropertyName("date")] public required string Date { get; init; }
    [JsonIgnore] public DateOnly DateOnly { get; init; }
    [JsonPropertyName("home")] public required string Home { get; init; }
    [JsonPropertyName("partial")] public bool Partial { get; init; }
    [JsonPropertyName("runs")] public double? Runs { get; init; }
    [JsonPropertyName("first_pass_runs")] public double? FirstPassRuns { get; init; }
    [JsonPropertyName("fix_rounds")] public double? FixRounds { get; init; }
    [JsonPropertyName("merged_prs")] public double? MergedPrs { get; init; }
    [JsonPropertyName("weighted_tokens")] public double? WeightedTokens { get; init; }
    [JsonPropertyName("stall_task_hours")] public double? StallTaskHours { get; init; }
    [JsonPropertyName("asks_new")] public AskTiers? AsksNew { get; init; }
    [JsonPropertyName("ask_answer_hours_median")] public double? AskAnswerHoursMedian { get; init; }
    [JsonPropertyName("allowance_week_pct")] public double? AllowanceWeekPct { get; init; }
    [JsonPropertyName("five_hour_peak_pct")] public double? FiveHourPeakPct { get; init; }
    [JsonPropertyName("peak_workers")] public double? PeakWorkers { get; init; }
    [JsonPropertyName("mem_available_min")] public double? MemAvailableMin { get; init; }
    [JsonPropertyName("swap_used_max")] public double? SwapUsedMax { get; init; }
    [JsonPropertyName("psi_some_max")] public double? PsiSomeMax { get; init; }
}

public sealed record AskTiers(
    [property: JsonPropertyName("t0")] double? T0,
    [property: JsonPropertyName("t1")] double? T1,
    [property: JsonPropertyName("t2")] double? T2,
    [property: JsonPropertyName("untiered")] double? Untiered);
