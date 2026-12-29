using System.Text.Json;

namespace LifekitDashboard.Push;

/// <summary>One web push: the task (or decision) name plus one line, and the
/// URL a tap opens. <c>Tag</c> lets a newer push for the same task replace the
/// older one on the phone.</summary>
public sealed record PushNote(string Title, string Body, string Url, string Tag, bool Urgent, bool Emergency = false);

/// <summary>
/// Diffs successive fleet summaries (the publisher's home-summary.json,
/// schema fm-secondmate-home-summary.v1) and yields the pushes for four
/// transitions: the batch going idle (no active children left), a task
/// becoming blocked, a decision opening, and a task done with a report (the
/// summary's landed entry carries its PR or report path). The landed entry can
/// show up a publish after the task turns done, so each done task is
/// remembered as notified and pushes once, when its report first appears.
///
/// The publisher merges several fleet homes into one summary: every item
/// carries a <c>home_id</c> and <c>homes[]</c> carries each home's own
/// <c>valid</c>, <c>generated_epoch</c> and <c>counts</c>. Ids are per home, so
/// each home is diffed on its own and an item is (home, id), never the id
/// alone. A summary without <c>homes[]</c> is the single legacy home.
///
/// A home's first summary is its baseline and pushes nothing, so a restart (or
/// a home newly added to the publisher) never replays the fleet. Task states
/// are remembered per item across summaries, so a task that drops out of the
/// publisher's truncated lists and comes back unchanged is not news. A home
/// the publisher marks <c>valid: false</c> (or did not publish) is skipped:
/// its lists may be empty for a reason other than the fleet, and diffing them
/// would fake an idle batch. The other homes are still diffed.
///
/// Delivery follows P1 in ~/memory/domains/agent-behavior.md, "Adopted
/// workflow policies P1-P6". Only a hold carrying the emergency marker is
/// pushed, on any day; every other transition is still diffed and remembered,
/// just not returned.
/// </summary>
public sealed class FleetWatch
{
    // The approved policy-enforcement design: the class comes from policy.toml
    // in the fleet-policy layer, which stamps it on the hold's reason.
    internal const string EmergencyMarker = "[P1 emergency=";

    /// <summary>Where a tap lands when there is no board: the fleet view.</summary>
    public const string FleetViewUrl = "/#fleet";

    // The legacy single home (no homes[] in the summary) is keyed "": real
    // home ids are directory names, never empty.
    private readonly Dictionary<string, HomeWatch> _homes = new(StringComparer.Ordinal);

    /// <summary>The pushes to send for this summary: only the emergency-marked
    /// ones, on every day of the week (P1: nothing pushes except an incident).
    /// Every other transition is diffed and remembered by <see cref="Diff"/>,
    /// just not returned.</summary>
    public IReadOnlyList<PushNote> Observe(JsonElement summary) =>
        Diff(summary).Where(n => n.Emergency).ToList();

    /// <summary>Every transition this summary shows against the last one, the
    /// emergency-marked and the rest alike.</summary>
    internal IReadOnlyList<PushNote> Diff(JsonElement summary)
    {
        if (summary.ValueKind != JsonValueKind.Object) return [];

        var notes = new List<PushNote>();
        foreach (var home in Homes(summary))
        {
            if (!_homes.TryGetValue(home.Id ?? "", out var watch)) _homes[home.Id ?? ""] = watch = new HomeWatch(home.Id);
            watch.Observe(summary, home, notes);
        }
        return notes;
    }

    internal static bool IsEmergency(string? reason) =>
        reason is not null && reason.Contains(EmergencyMarker, StringComparison.Ordinal);

    // Lavish boards are http(s) on the tailnet; anything else never becomes a
    // tap target (the page's safeBoardUrl rule).
    internal static string? SafeBoardUrl(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
            ? url
            : null;

    /// <summary>One home's slice of the summary: its id (null for the legacy
    /// single home), whether to diff it, its publish epoch and its counts.</summary>
    private sealed record HomeView(string? Id, bool Valid, long? Epoch, JsonElement Counts);

    private static IEnumerable<HomeView> Homes(JsonElement summary)
    {
        var homes = Objects(summary, "homes").Where(h => Str(h, "id") is not null).ToList();
        if (homes.Count == 0)
        {
            yield return new HomeView(null, !IsFalse(summary, "valid"), Epoch(summary), Prop(summary, "counts"));
            yield break;
        }
        foreach (var home in homes)
        {
            yield return new HomeView(Str(home, "id"), !IsFalse(home, "published") && !IsFalse(home, "valid"), Epoch(home), Prop(home, "counts"));
        }
    }

    private sealed class HomeWatch(string? homeId)
    {
        private readonly Dictionary<string, string> _states = new(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _names = new(StringComparer.Ordinal);
        private readonly HashSet<string> _decisions = new(StringComparer.Ordinal);
        private readonly HashSet<string> _doneNotified = new(StringComparer.Ordinal);
        private bool _baselined;
        private bool _hadActive;
        private long? _lastEpoch;

        public void Observe(JsonElement summary, HomeView home, List<PushNote> notes)
        {
            if (!home.Valid) return;
            if (home.Epoch is not null && home.Epoch == _lastEpoch) return;
            _lastEpoch = home.Epoch;

            RememberNames(summary);
            DiffTasks(summary, notes);
            DiffDecisions(summary, home, notes);
            DiffIdle(summary, home, notes);
            _baselined = true;
        }

        // A home's pushes replace only that home's older ones on the phone.
        private string Tag(string kind, string? id) =>
            string.Join('-', new[] { kind, homeId, id }.Where(p => p is not null));

        private void DiffTasks(JsonElement summary, List<PushNote> notes)
        {
            // endpoints[] carries every task's state; active_children[] only the
            // working ones (with their name and what they are doing).
            var observed = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var item in Items(summary, "endpoints").Concat(Items(summary, "active_children")))
            {
                if (Str(item, "id") is { } id && Str(item, "state") is { } state) observed[id] = state;
            }

            foreach (var (id, state) in observed)
            {
                var known = _states.TryGetValue(id, out var prev);
                _states[id] = state;

                if (state == "done")
                {
                    if (!_baselined) _doneNotified.Add(id);
                    else if (!_doneNotified.Contains(id) && LandedReport(summary, id) is { } report)
                    {
                        _doneNotified.Add(id);
                        notes.Add(new PushNote(_names.GetValueOrDefault(id, id), $"Done: {report}", FleetViewUrl, Tag("task", id), Urgent: false));
                    }
                    continue;
                }

                _doneNotified.Remove(id);
                if (!_baselined || (known && prev == state) || state != "blocked") continue;

                var detail = HoldReason(summary, id);
                notes.Add(new PushNote(_names.GetValueOrDefault(id, id), detail is null ? "Blocked" : $"Blocked: {detail}", FleetViewUrl, Tag("task", id), Urgent: true, Emergency: IsEmergency(detail)));
            }
        }

        private void DiffDecisions(JsonElement summary, HomeView home, List<PushNote> notes)
        {
            var open = new HashSet<string>(StringComparer.Ordinal);
            var listed = 0;
            foreach (var item in Items(summary, "decisions_open"))
            {
                if (Str(item, "id") is not { } id) continue;
                listed++;
                open.Add(id);
                if (!_decisions.Add(id) || !_baselined) continue;

                var title = Str(item, "summary") ?? id;
                var reason = Str(item, "reason");
                var line = reason ?? "Decision waiting on you";
                var url = SafeBoardUrl(Str(item, "board_url")) ?? FleetViewUrl;
                notes.Add(new PushNote(title, line, url, Tag("decision", id), Urgent: true, Emergency: IsEmergency(reason)));
            }

            // A decision missing from a truncated list may still be open; forget
            // it only when the list is complete, so a re-opened one pushes again.
            // A home can list one id twice, so completeness counts entries.
            var total = Count(home.Counts, "decisions_open");
            if (total is null || total <= listed) _decisions.IntersectWith(open);
        }

        private void DiffIdle(JsonElement summary, HomeView home, List<PushNote> notes)
        {
            var active = Count(home.Counts, "active_children") ?? Items(summary, "active_children").Count();
            if (_baselined && _hadActive && active == 0)
            {
                var where = homeId is null ? "" : $" in {FleetSummary.HomeLabel(homeId)}";
                notes.Add(new PushNote("Fleet idle", $"No active children{where}: the batch is finished.", FleetViewUrl, Tag("fleet-idle", null), Urgent: false));
            }
            _hadActive = active > 0;
        }

        // Names come from whichever list currently carries the task; the last one
        // seen is kept, since a done task has left active_children.
        private void RememberNames(JsonElement summary)
        {
            foreach (var (list, field) in new[] { ("queued", "title"), ("landed", "title"), ("holds", "title"), ("active_children", "name") })
            {
                foreach (var item in Items(summary, list))
                {
                    if (Str(item, "id") is { } id && Str(item, field) is { } name) _names[id] = name;
                }
            }
        }

        private string? HoldReason(JsonElement summary, string id) =>
            Items(summary, "holds")
                .Where(h => Str(h, "id") == id)
                .Select(h => Str(h, "reason"))
                .FirstOrDefault(r => r is not null);

        private string? LandedReport(JsonElement summary, string id) =>
            Items(summary, "landed")
                .Where(l => Str(l, "id") == id)
                .Select(l => Str(l, "pr_url") ?? Str(l, "report_path"))
                .FirstOrDefault(r => r is not null);

        // This home's items; the legacy home owns every item.
        private IEnumerable<JsonElement> Items(JsonElement summary, string name) =>
            homeId is null ? Objects(summary, name) : Objects(summary, name).Where(i => Str(i, "home_id") == homeId);
    }

    private static IEnumerable<JsonElement> Objects(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var list) && list.ValueKind == JsonValueKind.Array
            ? list.EnumerateArray().Where(i => i.ValueKind == JsonValueKind.Object)
            : [];

    private static JsonElement Prop(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var value) ? value : default;

    private static bool IsFalse(JsonElement parent, string name) =>
        parent.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.False;

    private static long? Epoch(JsonElement parent) =>
        parent.TryGetProperty("generated_epoch", out var e) && e.ValueKind == JsonValueKind.Number && e.TryGetInt64(out var v) ? v : null;

    private static int? Count(JsonElement counts, string name) =>
        counts.ValueKind == JsonValueKind.Object
        && counts.TryGetProperty(name, out var n) && n.ValueKind == JsonValueKind.Number && n.TryGetInt32(out var count)
            ? count
            : null;

    private static string? Str(JsonElement item, string name) =>
        item.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String && value.GetString() is { Length: > 0 } s
            ? s
            : null;
}
