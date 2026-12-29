using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace LifekitDashboard;

/// <summary>
/// Reads the publisher's screen-changes feed (<c>screen-changes.json</c>, schema
/// <c>fleet-screen-changes.v1</c>, documented in docs/SCREEN-CHANGES.md) from the directory that
/// holds home-summary.json: one item per open (or recently merged) pull request whose diff changes a screen-baseline
/// image, with the before and after image of each changed screen under
/// <c>screen-changes/&lt;id&gt;/</c>. It is a pull feed: nothing here pushes, and the web push
/// watcher never reads it.
/// Nothing is passed through. Every value is re-read into a fixed shape (slugs, one-line text
/// with a cut, an https link, PNG file names), so a field the publisher adds later cannot reach
/// the page; a screen that lacks the images its status needs is skipped, and a pull request left
/// with no screen is dropped, so a PR without baseline changes is never an item.
/// </summary>
public sealed partial class FleetScreens(string summaryPath)
{
    public const string FileName = "screen-changes.json";
    public const string ImageDir = "screen-changes";
    public const string PublishedSchema = "fleet-screen-changes.v1";
    public const string ResponseSchema = "fleet-screens.v1";
    public const int MaxItems = 20;
    public const int MaxScreens = 40;

    private const long MaxFileBytes = 4 * 1024 * 1024;
    private const int TitleMax = 160;
    private const int FieldMax = 64;
    private const int UrlMax = 300;

    // Ids, home ids and screen names are slugs; an image is a PNG of such a name.
    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\z")]
    private static partial Regex IdPattern();

    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.png\z")]
    private static partial Regex ImagePattern();

    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\z")]
    private static partial Regex NamePattern();

    [GeneratedRegex(@"[\p{C}\s]+")]
    private static partial Regex WhitespacePattern();

    private string Dir => Path.GetDirectoryName(Path.GetFullPath(summaryPath))!;

    /// <summary>The published items as the page gets them; an unpublished, unreadable or
    /// malformed file is an empty list with <c>status</c> "empty", never an error.</summary>
    public ScreensPayload Read()
    {
        var items = ReadItems();
        return new ScreensPayload { Schema = ResponseSchema, Status = items.Count == 0 ? "empty" : "ok", Items = items };
    }

    /// <summary>The path of an image the publisher copied to <c>screen-changes/&lt;id&gt;/&lt;file&gt;</c>
    /// and an item lists, or null when the names are not slugs or no such file is listed and there.</summary>
    public string? ImagePath(string id, string file)
    {
        if (!IdPattern().IsMatch(id) || !ImagePattern().IsMatch(file) || file.Contains("..", StringComparison.Ordinal))
        {
            return null;
        }
        var listed = ReadItems().Any(i => i.Id == id && i.Screens.Any(s => s.Before == file || s.After == file));
        var path = Path.Combine(Dir, ImageDir, id, file);
        return listed && File.Exists(path) ? path : null;
    }

    private List<ScreenChange> ReadItems()
    {
        var path = Path.Combine(Dir, FileName);
        string json;
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists || info.Length > MaxFileBytes)
            {
                return [];
            }
            json = File.ReadAllText(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return [];
        }

        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object
                || StringOf(root, "schema") != PublishedSchema
                || !root.TryGetProperty("items", out var list) || list.ValueKind != JsonValueKind.Array)
            {
                return [];
            }
            var seen = new HashSet<(string, string)>();
            var items = new List<ScreenChange>();
            foreach (var raw in list.EnumerateArray())
            {
                if (ItemOf(raw) is { } item && seen.Add((item.HomeId, item.Id)))
                {
                    items.Add(item);
                }
            }
            // Newest first; the cap keeps a stuck publisher from filling the page.
            return items.OrderByDescending(i => i.Ts).ThenBy(i => i.Id, StringComparer.Ordinal).Take(MaxItems).ToList();
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static ScreenChange? ItemOf(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object
            || SlugOf(raw, "id") is not { } id
            || SlugOf(raw, "home_id") is not { } home
            || SlugOf(raw, "repo") is not { } repo
            || !raw.TryGetProperty("pr", out var prValue) || !prValue.TryGetInt32(out var pr) || pr <= 0
            || !raw.TryGetProperty("ts", out var tsValue) || !tsValue.TryGetInt64(out var ts) || ts <= 0
            || OneLine(StringOf(raw, "title"), TitleMax) is not { } title)
        {
            return null;
        }
        var url = StringOf(raw, "url") is { Length: > 0 and <= UrlMax } u
            && Uri.TryCreate(u, UriKind.Absolute, out var parsed) && parsed.Scheme == Uri.UriSchemeHttps ? parsed.AbsoluteUri : null;

        var screens = new List<ScreenImage>();
        if (raw.TryGetProperty("screens", out var list) && list.ValueKind == JsonValueKind.Array)
        {
            foreach (var s in list.EnumerateArray())
            {
                if (ScreenOf(s) is { } screen && screens.All(x => x.Name != screen.Name))
                {
                    screens.Add(screen);
                }
                if (screens.Count == MaxScreens)
                {
                    break;
                }
            }
        }
        // A merged pull request stays listed for the publisher's window (7 days); a missing or
        // unknown state is an open one, as before the publisher wrote it.
        long mergedEpoch = 0;
        var merged = StringOf(raw, "state") == "merged"
            && raw.TryGetProperty("merged_epoch", out var mergedValue) && mergedValue.TryGetInt64(out mergedEpoch) && mergedEpoch > 0;
        return screens.Count == 0 ? null : new ScreenChange
        {
            Id = id,
            HomeId = home,
            Repo = repo,
            Pr = pr,
            Title = title,
            Url = url,
            Ts = ts,
            Screens = screens,
            State = merged ? "merged" : "open",
            MergedEpoch = merged ? mergedEpoch : null,
        };
    }

    // changed: both images; added: the after image only; removed: the before image only.
    private static ScreenImage? ScreenOf(JsonElement s)
    {
        if (s.ValueKind != JsonValueKind.Object || StringOf(s, "name") is not { } name || !NamePattern().IsMatch(name))
        {
            return null;
        }
        var before = StringOf(s, "before") is { } b && ImagePattern().IsMatch(b) ? b : null;
        var after = StringOf(s, "after") is { } a && ImagePattern().IsMatch(a) ? a : null;
        return StringOf(s, "status") switch
        {
            "changed" when before is not null && after is not null => new ScreenImage { Name = name, Status = "changed", Before = before, After = after },
            "added" when after is not null => new ScreenImage { Name = name, Status = "added", Before = null, After = after },
            "removed" when before is not null => new ScreenImage { Name = name, Status = "removed", Before = before, After = null },
            _ => null,
        };
    }

    private static string? SlugOf(JsonElement obj, string name) =>
        StringOf(obj, name) is { } v && IdPattern().IsMatch(v) && v.Length <= FieldMax ? v : null;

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

public sealed class ScreensPayload
{
    [JsonPropertyName("schema")] public required string Schema { get; init; }
    [JsonPropertyName("status")] public required string Status { get; init; }
    [JsonPropertyName("items")] public required IReadOnlyList<ScreenChange> Items { get; init; }
}

public sealed class ScreenChange
{
    [JsonPropertyName("id")] public required string Id { get; init; }
    [JsonPropertyName("home_id")] public required string HomeId { get; init; }
    [JsonPropertyName("repo")] public required string Repo { get; init; }
    [JsonPropertyName("pr")] public required int Pr { get; init; }
    [JsonPropertyName("title")] public required string Title { get; init; }
    [JsonPropertyName("url")] public string? Url { get; init; }
    [JsonPropertyName("ts")] public required long Ts { get; init; }
    [JsonPropertyName("state")] public string State { get; init; } = "open";
    [JsonPropertyName("merged_epoch")] public long? MergedEpoch { get; init; }
    [JsonPropertyName("screens")] public required IReadOnlyList<ScreenImage> Screens { get; init; }
}

public sealed class ScreenImage
{
    [JsonPropertyName("name")] public required string Name { get; init; }
    [JsonPropertyName("status")] public required string Status { get; init; }
    [JsonPropertyName("before")] public string? Before { get; init; }
    [JsonPropertyName("after")] public string? After { get; init; }
}
