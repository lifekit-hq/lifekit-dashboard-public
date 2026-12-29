using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace LifekitDashboard;

/// <summary>
/// Reads the publisher's daily activity journal (<c>journal/activity.jsonl</c>, schema
/// <c>fleet-activity-journal.v1</c>) and the latest retro board (<c>journal/retro/&lt;from&gt;_&lt;to&gt;.md</c>)
/// from the directory that holds home-summary.json (lifekit-stack
/// <c>scripts/fleet-publisher/README.md</c>, "Activity journal and retro board"). Read-only.
/// Every value is re-read into a fixed shape: a counter the publisher could not read is the string
/// <c>"unavailable"</c> and stays that way, and a value of an unexpected shape is also
/// "unavailable", never a zero, so a gap cannot read as a quiet day.
/// </summary>
public sealed partial class FleetJournal(string summaryPath)
{
    public const string Unavailable = "unavailable";
    public const string PublishedSchema = "fleet-activity-journal.v1";
    public const string ResponseSchema = "fleet-journal.v1";
    public const int DefaultDays = 14;
    public const int MaxDays = 60;

    private const long MaxFileBytes = 8 * 1024 * 1024;
    private const long MaxRetroBytes = 256 * 1024;
    private const int KeyMax = 100;
    private const int MaxKeys = 200;

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}\z")]
    private static partial Regex DatePattern();

    [GeneratedRegex(@"^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})\z")]
    private static partial Regex RetroNamePattern();

    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._/ :#-]{0,99}\z")]
    private static partial Regex KeyPattern();

    private string Dir => Path.GetDirectoryName(Path.GetFullPath(summaryPath))!;

    private string JournalDir => Path.Combine(Dir, "journal");

    /// <summary>The newest <paramref name="days"/> rows (oldest first) and the latest retro board; a
    /// missing or unreadable file is an empty list with status "empty", never an error.</summary>
    public JournalPayload Read(int days = DefaultDays)
    {
        days = Math.Clamp(days, 1, MaxDays);
        var rows = ReadRows().TakeLast(days).ToList();
        return new JournalPayload
        {
            Schema = ResponseSchema,
            Status = rows.Count == 0 ? "empty" : "ok",
            Days = rows,
            Retro = LatestRetro(),
        };
    }

    /// <summary>The path of a retro board's text, only for a well-formed name that exists.</summary>
    public string? RetroPath(string name)
    {
        if (!RetroNamePattern().IsMatch(name))
        {
            return null;
        }
        var path = Path.Combine(JournalDir, "retro", name + ".md");
        try
        {
            var info = new FileInfo(path);
            return info.Exists && info.Length <= MaxRetroBytes ? path : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    private RetroLink? LatestRetro()
    {
        var dir = Path.Combine(JournalDir, "retro");
        try
        {
            if (!Directory.Exists(dir))
            {
                return null;
            }
            foreach (var file in Directory.EnumerateFiles(dir, "*.md").OrderByDescending(f => f, StringComparer.Ordinal))
            {
                var name = Path.GetFileNameWithoutExtension(file);
                if (RetroNamePattern().Match(name) is { Success: true } m && RetroPath(name) is not null)
                {
                    return new RetroLink { From = m.Groups[1].Value, To = m.Groups[2].Value, Url = $"/api/fleet/journal/retro/{name}.md" };
                }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
        }
        return null;
    }

    private List<JournalRow> ReadRows()
    {
        var path = Path.Combine(JournalDir, "activity.jsonl");
        string[] lines;
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists || info.Length > MaxFileBytes)
            {
                return [];
            }
            lines = File.ReadAllLines(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return [];
        }

        // One row per date; the later line wins.
        var byDate = new Dictionary<string, JournalRow>(StringComparer.Ordinal);
        foreach (var line in lines)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                continue;
            }
            try
            {
                using var doc = JsonDocument.Parse(line);
                if (RowOf(doc.RootElement) is { } row)
                {
                    byDate[row.Date] = row;
                }
            }
            catch (JsonException)
            {
            }
        }
        return byDate.Values.OrderBy(r => r.Date, StringComparer.Ordinal).ToList();
    }

    private static JournalRow? RowOf(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object
            || StringOf(raw, "schema") != PublishedSchema
            || StringOf(raw, "date") is not { } date || !DatePattern().IsMatch(date)
            || !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
        {
            return null;
        }
        return new JournalRow
        {
            Date = date,
            MergedPrsByRepo = CountMap(raw, "merged_prs_by_repo"),
            DecisionsOwner = Count(raw, "decisions_owner"),
            DecisionsTaken = TakenOf(raw),
            FailedTasks = Count(raw, "failed_tasks"),
            RedCiRuns = Count(raw, "red_ci_runs"),
            StalledTaskHours = Number(raw, "stalled_task_hours"),
            FleetWeightedTokens = Number(raw, "fleet_weighted_tokens"),
            DevclawSessions = Count(raw, "devclaw_sessions"),
            OpenclawRuns = Count(raw, "openclaw_runs"),
            OpenclawErrors = Count(raw, "openclaw_errors"),
        };
    }

    private static string? StringOf(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static object Count(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var n) && n >= 0
            ? n
            : Unavailable;

    private static object Number(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n) && double.IsFinite(n) && n >= 0
            ? n
            : Unavailable;

    private static object CountMap(JsonElement obj, string name) =>
        Map<long>(obj, name, e => e.ValueKind == JsonValueKind.Number && e.TryGetInt64(out var n) && n >= 0 ? n : null);

    // A map whose every value is readable; one that is not is unavailable as a whole, so a partial
    // map never reads as the full picture. Keys are one-line and bounded.
    private static object Map<T>(JsonElement obj, string name, Func<JsonElement, T?> read)
        where T : struct
    {
        if (!obj.TryGetProperty(name, out var v) || v.ValueKind != JsonValueKind.Object)
        {
            return Unavailable;
        }
        var map = new SortedDictionary<string, T>(StringComparer.Ordinal);
        foreach (var p in v.EnumerateObject())
        {
            if (map.Count >= MaxKeys || p.Name.Length > KeyMax || !KeyPattern().IsMatch(p.Name) || read(p.Value) is not { } value)
            {
                return Unavailable;
            }
            map[p.Name] = value;
        }
        return map;
    }

    private static object TakenOf(JsonElement obj)
    {
        if (!obj.TryGetProperty("decisions_taken_for_owner", out var v) || v.ValueKind != JsonValueKind.Object
            || Count(v, "total") is not long total
            || !v.TryGetProperty("by_ruling", out _)
            || CountMap(v, "by_ruling") is not SortedDictionary<string, long> byRuling)
        {
            return Unavailable;
        }
        return new TakenCount { Total = total, ByRuling = byRuling };
    }
}

public sealed class JournalPayload
{
    [JsonPropertyName("schema")] public required string Schema { get; init; }
    [JsonPropertyName("status")] public required string Status { get; init; }
    [JsonPropertyName("days")] public required IReadOnlyList<JournalRow> Days { get; init; }
    [JsonPropertyName("retro")] public RetroLink? Retro { get; init; }
}

public sealed class RetroLink
{
    [JsonPropertyName("from")] public required string From { get; init; }
    [JsonPropertyName("to")] public required string To { get; init; }
    [JsonPropertyName("url")] public required string Url { get; init; }
}

public sealed class TakenCount
{
    [JsonPropertyName("total")] public required long Total { get; init; }
    [JsonPropertyName("by_ruling")] public required IReadOnlyDictionary<string, long> ByRuling { get; init; }
}

/// <summary>One day. Each field is its value or the string "unavailable".</summary>
public sealed class JournalRow
{
    [JsonPropertyName("date")] public required string Date { get; init; }
    [JsonPropertyName("merged_prs_by_repo")] public required object MergedPrsByRepo { get; init; }
    [JsonPropertyName("decisions_owner")] public required object DecisionsOwner { get; init; }
    [JsonPropertyName("decisions_taken_for_owner")] public required object DecisionsTaken { get; init; }
    [JsonPropertyName("failed_tasks")] public required object FailedTasks { get; init; }
    [JsonPropertyName("red_ci_runs")] public required object RedCiRuns { get; init; }
    [JsonPropertyName("stalled_task_hours")] public required object StalledTaskHours { get; init; }
    [JsonPropertyName("fleet_weighted_tokens")] public required object FleetWeightedTokens { get; init; }
    [JsonPropertyName("devclaw_sessions")] public required object DevclawSessions { get; init; }
    [JsonPropertyName("openclaw_runs")] public required object OpenclawRuns { get; init; }
    [JsonPropertyName("openclaw_errors")] public required object OpenclawErrors { get; init; }
}
