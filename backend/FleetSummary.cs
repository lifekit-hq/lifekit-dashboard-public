using System.Text.Json;
using System.Text.RegularExpressions;

namespace LifekitDashboard;

/// <summary>
/// Reads the fleet publisher's home-summary.json (lifekit-stack
/// scripts/fleet-publisher) from a read-only bind mount. The file is served
/// as published: the dashboard copies no data out of it and rewrites nothing.
/// </summary>
public sealed partial class FleetSummary(string path)
{
    public const string DefaultPath = "/var/lib/lifekit-fleet/home-summary.json";

    /// <summary>The captain-facing name of a fleet home (the summary's
    /// <c>home_id</c>): "main" for firstmate, "vps" for fm-vps, else the id
    /// itself. The page's homeLabel is the same rule.</summary>
    public static string HomeLabel(string homeId) => homeId switch
    {
        "firstmate" => "main",
        "fm-vps" => "vps",
        _ => homeId,
    };

    // The publisher's report directory ids are task slugs; anything else is not a report.
    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\z")]
    private static partial Regex ReportIdPattern();

    /// <summary>
    /// The path of a finished report the publisher copied to <c>reports/&lt;id&gt;/report.md</c>
    /// beside the summary, or null when the id is not a slug or there is no such file.
    /// </summary>
    public string? ReportPath(string id)
    {
        if (!ReportIdPattern().IsMatch(id) || id.Contains("..", StringComparison.Ordinal))
        {
            return null;
        }
        var file = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path))!, "reports", id, "report.md");
        return File.Exists(file) ? file : null;
    }

    public FleetSummaryResult Read()
    {
        string json;
        try
        {
            json = File.ReadAllText(path);
        }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            return new FleetSummaryResult(FleetSummaryStatus.Missing, null, "fleet summary not published yet");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return new FleetSummaryResult(FleetSummaryStatus.Unreadable, null, "fleet summary unreadable");
        }

        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Object
                || !doc.RootElement.TryGetProperty("generated_epoch", out var epoch)
                || epoch.ValueKind != JsonValueKind.Number)
            {
                return new FleetSummaryResult(FleetSummaryStatus.Unreadable, null, "fleet summary has no generated_epoch");
            }
        }
        catch (JsonException)
        {
            return new FleetSummaryResult(FleetSummaryStatus.Unreadable, null, "fleet summary is not valid JSON");
        }

        return new FleetSummaryResult(FleetSummaryStatus.Ok, json, null);
    }
}

public enum FleetSummaryStatus { Ok, Missing, Unreadable }

public sealed record FleetSummaryResult(FleetSummaryStatus Status, string? Json, string? Problem);
