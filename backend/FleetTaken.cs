using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace LifekitDashboard;

/// <summary>
/// Reads the publisher's "Taken for you" feed (<c>taken-for-you.json</c>, schema
/// <c>fleet-taken-feed.v1</c>; lifekit-stack <c>scripts/fleet-publisher/README.md</c>, "Taken for
/// you feed") from the directory that holds home-summary.json: one item per action the fleet took
/// under a standing ruling instead of asking the owner, newest first. It is a pull feed: nothing
/// here pushes, and the web push watcher never reads it.
/// Nothing is passed through. Every value is re-read into a fixed shape (a slug id, one-line text
/// with a cut, a slug home), so a field the publisher adds later (its <c>class</c> and <c>actor</c>
/// included) cannot reach the page; an item missing a field the line needs is skipped.
/// </summary>
public sealed partial class FleetTaken(string summaryPath)
{
    public const string FileName = "taken-for-you.json";
    public const string PublishedSchema = "fleet-taken-feed.v1";
    public const string ResponseSchema = "fleet-taken.v1";
    public const int MaxItems = 200;

    private const long MaxFileBytes = 4 * 1024 * 1024;
    private const int SubjectMax = 160;
    private const int LineMax = 300;
    private const int FieldMax = 64;

    // The publisher's id is `p16-` or `self-calls-` plus 16 hex; any slug of that length class is kept.
    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\z")]
    private static partial Regex IdPattern();

    [GeneratedRegex(@"[\p{C}\s]+")]
    private static partial Regex WhitespacePattern();

    private string Dir => Path.GetDirectoryName(Path.GetFullPath(summaryPath))!;

    /// <summary>The published items as the page gets them; an unpublished, unreadable or malformed
    /// file is an empty list with <c>status</c> "empty" and no <c>generated_epoch</c>, never an error.</summary>
    public TakenPayload Read()
    {
        var (items, generated) = ReadFeed();
        return new TakenPayload
        {
            Schema = ResponseSchema,
            Status = items.Count == 0 ? "empty" : "ok",
            GeneratedEpoch = generated,
            Items = items,
        };
    }

    private (List<TakenAction> Items, long? Generated) ReadFeed()
    {
        var path = Path.Combine(Dir, FileName);
        string json;
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists || info.Length > MaxFileBytes)
            {
                return ([], null);
            }
            json = File.ReadAllText(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return ([], null);
        }

        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object
                || StringOf(root, "schema") != PublishedSchema
                || !root.TryGetProperty("items", out var list) || list.ValueKind != JsonValueKind.Array)
            {
                return ([], null);
            }
            long? generated = root.TryGetProperty("generated_epoch", out var g) && g.TryGetInt64(out var epoch) && epoch > 0 ? epoch : null;
            var seen = new HashSet<string>(StringComparer.Ordinal);
            var items = new List<TakenAction>();
            foreach (var raw in list.EnumerateArray())
            {
                if (ItemOf(raw) is { } item && seen.Add(item.Id))
                {
                    items.Add(item);
                }
            }
            // Newest first, as published; the cap keeps a stuck publisher from filling the page.
            return (items.OrderByDescending(i => i.Ts).ThenBy(i => i.Id, StringComparer.Ordinal).Take(MaxItems).ToList(), generated);
        }
        catch (JsonException)
        {
            return ([], null);
        }
    }

    private static TakenAction? ItemOf(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object
            || StringOf(raw, "id") is not { } id || !IdPattern().IsMatch(id)
            || !raw.TryGetProperty("ts", out var tsValue) || !tsValue.TryGetInt64(out var ts) || ts <= 0
            || OneLine(StringOf(raw, "ruling"), FieldMax) is not { } ruling
            || OneLine(StringOf(raw, "subject"), SubjectMax) is not { } subject
            || OneLine(StringOf(raw, "outcome"), FieldMax) is not { } outcome)
        {
            return null;
        }
        var line = OneLine(StringOf(raw, "line"), LineMax) ?? $"{outcome} {subject} ({ruling})";
        var home = StringOf(raw, "home_id") is { } h && IdPattern().IsMatch(h) ? h : null;
        return new TakenAction { Id = id, Ts = ts, Ruling = ruling, Subject = subject, Outcome = outcome, Line = line, HomeId = home };
    }

    private static string? OneLine(string? value, int limit)
    {
        if (value is null)
        {
            return null;
        }
        var text = WhitespacePattern().Replace(value, " ").Trim();
        if (text.Length == 0)
        {
            return null;
        }
        return text.Length <= limit ? text : text[..(limit - 1)].TrimEnd() + "…";
    }

    private static string? StringOf(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}

public sealed class TakenPayload
{
    [JsonPropertyName("schema")] public required string Schema { get; init; }
    [JsonPropertyName("status")] public required string Status { get; init; }
    [JsonPropertyName("generated_epoch")] public long? GeneratedEpoch { get; init; }
    [JsonPropertyName("items")] public required IReadOnlyList<TakenAction> Items { get; init; }
}

public sealed class TakenAction
{
    [JsonPropertyName("id")] public required string Id { get; init; }
    [JsonPropertyName("ts")] public required long Ts { get; init; }
    [JsonPropertyName("ruling")] public required string Ruling { get; init; }
    [JsonPropertyName("subject")] public required string Subject { get; init; }
    [JsonPropertyName("outcome")] public required string Outcome { get; init; }
    [JsonPropertyName("line")] public required string Line { get; init; }
    [JsonPropertyName("home_id")] public string? HomeId { get; init; }
}
