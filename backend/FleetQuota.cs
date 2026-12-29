using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace LifekitDashboard;

/// <summary>
/// Reads the publisher's sanitised quota copy from the directory that holds home-summary.json:
/// <c>metrics/quota.jsonl</c> (hourly samples, one per (ts, slot)) and <c>metrics/quota-snapshot.json</c>
/// (schema fleet-quota-snapshot.v1, the quota gauge's latest numbers). Both files are only read,
/// and a missing, unreadable or malformed one is an empty part, never an error: the card is a
/// reading, not a health signal.
/// Nothing is passed through. Every value is re-read into a fixed shape, so a field the publisher
/// adds later (an account key, an email, a plan, an error text) cannot reach the page: the response
/// carries slot numbers, percentages and reset or forecast times only.
/// </summary>
public sealed class FleetQuota(string summaryPath)
{
    public const string ResponseSchema = "fleet-quota.v1";
    public const string SnapshotSchema = "fleet-quota-snapshot.v1";
    public const int DefaultDays = 8;
    public const int MaxDays = 90;

    /// <summary>Samples come hourly; three missed hours is a stale history.</summary>
    public static readonly TimeSpan HistoryStaleAfter = TimeSpan.FromHours(3);

    /// <summary>The gauge writes every five minutes; four missed runs is a stale snapshot.</summary>
    public static readonly TimeSpan SnapshotStaleAfter = TimeSpan.FromMinutes(20);

    private const long MaxFileBytes = 16 * 1024 * 1024;
    private static readonly HashSet<string> WindowKeys = new(StringComparer.Ordinal) { "five_hour", "seven_day", "model:fable" };
    private static readonly HashSet<string> RunwayStatuses = new(StringComparer.Ordinal) { "projected_exhaustion" };
    private const double MaxPercent = 100;

    private string Dir => Path.Combine(Path.GetDirectoryName(Path.GetFullPath(summaryPath))!, "metrics");

    /// <summary>The <c>days</c> query value as a window size: absent, not a positive integer or
    /// zero is the default, anything above the cap is the cap.</summary>
    public static int ClampDays(string? raw) =>
        int.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var days) && days > 0
            ? Math.Min(days, MaxDays)
            : DefaultDays;

    public QuotaPayload Read(int days, DateTimeOffset now)
    {
        var all = ReadHistory();
        var snapshot = ReadSnapshot(now);

        var nowSeconds = now.ToUnixTimeSeconds();
        var from = nowSeconds - days * 86_400L;
        var rows = all.Where(r => r.Ts >= from).ToList();
        var historyStale = all.Count > 0 && now - DateTimeOffset.FromUnixTimeSeconds(all[^1].Ts) > HistoryStaleAfter;

        var status = all.Count == 0 && snapshot is null ? "empty"
            : historyStale || snapshot is { Stale: true } ? "stale"
            : "ok";
        return new QuotaPayload
        {
            Schema = ResponseSchema,
            Status = status,
            Now = nowSeconds,
            Days = days,
            HistoryStale = historyStale,
            Rows = rows,
            Snapshot = snapshot,
        };
    }

    private List<QuotaRow> ReadHistory()
    {
        string[] lines;
        try
        {
            var file = Path.Combine(Dir, "quota.jsonl");
            if (new FileInfo(file).Length > MaxFileBytes)
            {
                return [];
            }
            lines = System.IO.File.ReadAllLines(file);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return [];
        }

        // One sample per (ts, slot); the later line wins, as in the publisher's own file.
        var latest = new Dictionary<(long, int?), QuotaRow>();
        foreach (var line in lines)
        {
            if (ParseRow(line) is { } row)
            {
                latest[(row.Ts, row.Slot)] = row;
            }
        }
        return [.. latest.Values.OrderBy(r => r.Ts).ThenBy(r => r.Slot ?? 0)];
    }

    private QuotaSnapshot? ReadSnapshot(DateTimeOffset now)
    {
        try
        {
            var file = Path.Combine(Dir, "quota-snapshot.json");
            if (new FileInfo(file).Length > MaxFileBytes)
            {
                return null;
            }
            using var doc = JsonDocument.Parse(System.IO.File.ReadAllText(file));
            var o = doc.RootElement;
            if (o.ValueKind != JsonValueKind.Object
                || Str(o, "schema") != SnapshotSchema
                || Num(o, "generated_epoch") is not { } generated)
            {
                return null;
            }

            var windows = new SortedDictionary<string, QuotaGaugeWindow>(StringComparer.Ordinal);
            if (o.TryGetProperty("windows", out var w) && w.ValueKind == JsonValueKind.Object)
            {
                foreach (var win in w.EnumerateObject()
                    .Where(p => p.Value.ValueKind == JsonValueKind.Object && WindowKeys.Contains(p.Name)))
                {
                    windows[win.Name] = new QuotaGaugeWindow(
                        Num(win.Value, "percent_remaining"),
                        Num(win.Value, "burn_multiple"),
                        Num(win.Value, "reserve_percent_points"),
                        Num(win.Value, "resets_at"));
                }
            }

            var generatedAt = (long)generated;
            return new QuotaSnapshot
            {
                GeneratedEpoch = generatedAt,
                Stale = now - DateTimeOffset.FromUnixTimeSeconds(generatedAt) > SnapshotStaleAfter,
                Windows = windows,
                RunwaySeconds = Num(o, "runway_seconds"),
                ProjectedExhaustedAt = Num(o, "projected_exhausted_at"),
                RunwayStatus = OneOf(o, "runway_status", RunwayStatuses),
                LimitingWindow = OneOf(o, "limiting_window", WindowKeys),
            };
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or ArgumentOutOfRangeException)
        {
            return null;
        }
    }

    private static QuotaRow? ParseRow(string line)
    {
        if (string.IsNullOrWhiteSpace(line))
        {
            return null;
        }
        try
        {
            using var doc = JsonDocument.Parse(line);
            var o = doc.RootElement;
            if (o.ValueKind != JsonValueKind.Object || Num(o, "ts") is not { } ts || ts < 0 || ts > 253_402_300_799)
            {
                return null;
            }

            int? slot = null;
            if (o.TryGetProperty("slot", out var s) && s.ValueKind == JsonValueKind.Number)
            {
                if (!s.TryGetInt32(out var n) || n < 0)
                {
                    return null;
                }
                slot = n;
            }

            return new QuotaRow
            {
                Ts = (long)ts,
                Slot = slot,
                FiveHour = Window(o, "five_hour"),
                SevenDay = Window(o, "seven_day"),
                FableWeek = Window(o, "fable_week"),
            };
        }
        catch (JsonException)
        {
            return null;
        }
    }

    // An absent, out-of-range or malformed window reads as an unreadable one (both null).
    private static QuotaWindow Window(JsonElement row, string name)
    {
        if (!row.TryGetProperty(name, out var w) || w.ValueKind != JsonValueKind.Object)
        {
            return new QuotaWindow(null, null);
        }
        var used = Num(w, "percent_used") is { } p and >= 0 and <= MaxPercent ? p : (double?)null;
        string? resets = null;
        if (Str(w, "resets_at") is { } raw
            && DateTimeOffset.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at))
        {
            resets = at.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
        }
        return new QuotaWindow(used, resets);
    }

    private static string? Str(JsonElement o, string name) =>
        o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    // A word from a fixed vocabulary (a window key, a status word); anything else is dropped.
    private static string? OneOf(JsonElement o, string name, HashSet<string> vocabulary) =>
        Str(o, name) is { } v && vocabulary.Contains(v) ? v : null;

    // null for absent, null, non-numeric or non-finite: a missing measurement is never a zero.
    private static double? Num(JsonElement o, string name) =>
        o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) && double.IsFinite(d)
            ? d
            : null;
}

/// <summary>What GET /api/fleet/quota serves. <c>status</c>: <c>empty</c> (nothing published),
/// <c>stale</c> (a published part is older than its cadence allows) or <c>ok</c>.</summary>
public sealed class QuotaPayload
{
    [JsonPropertyName("schema")] public required string Schema { get; init; }
    [JsonPropertyName("status")] public required string Status { get; init; }
    [JsonPropertyName("now")] public long Now { get; init; }
    [JsonPropertyName("days")] public int Days { get; init; }
    [JsonPropertyName("history_stale")] public bool HistoryStale { get; init; }
    [JsonPropertyName("rows")] public required IReadOnlyList<QuotaRow> Rows { get; init; }
    [JsonPropertyName("snapshot")] public QuotaSnapshot? Snapshot { get; init; }
}

/// <summary>One hourly sample for one account slot. A null slot is a sample with no account.</summary>
public sealed class QuotaRow
{
    [JsonPropertyName("ts")] public long Ts { get; init; }
    [JsonPropertyName("slot")] public int? Slot { get; init; }
    [JsonPropertyName("five_hour")] public required QuotaWindow FiveHour { get; init; }
    [JsonPropertyName("seven_day")] public required QuotaWindow SevenDay { get; init; }
    [JsonPropertyName("fable_week")] public required QuotaWindow FableWeek { get; init; }
}

public sealed record QuotaWindow(
    [property: JsonPropertyName("percent_used")] double? PercentUsed,
    [property: JsonPropertyName("resets_at")] string? ResetsAt);

public sealed class QuotaSnapshot
{
    [JsonPropertyName("generated_epoch")] public long GeneratedEpoch { get; init; }
    [JsonPropertyName("stale")] public bool Stale { get; init; }
    [JsonPropertyName("windows")] public required IReadOnlyDictionary<string, QuotaGaugeWindow> Windows { get; init; }
    [JsonPropertyName("runway_seconds")] public double? RunwaySeconds { get; init; }
    [JsonPropertyName("projected_exhausted_at")] public double? ProjectedExhaustedAt { get; init; }
    [JsonPropertyName("runway_status")] public string? RunwayStatus { get; init; }
    [JsonPropertyName("limiting_window")] public string? LimitingWindow { get; init; }
}

public sealed record QuotaGaugeWindow(
    [property: JsonPropertyName("percent_remaining")] double? PercentRemaining,
    [property: JsonPropertyName("burn_multiple")] double? BurnMultiple,
    [property: JsonPropertyName("reserve_percent_points")] double? ReservePercentPoints,
    [property: JsonPropertyName("resets_at")] double? ResetsAt);
