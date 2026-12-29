using System.Text.Json;
using LifekitDashboard.Push;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The four push transitions, diffed from successive fleet summaries
/// (fm-secondmate-home-summary.v1 shape, fixture JSON only).
/// </summary>
public class FleetWatchTests
{
    private static long _epoch = 1_790_000_000;

    // Each call is a new publish: a fresh generated_epoch.
    private static JsonElement Summary(
        object[]? active = null,
        object[]? endpoints = null,
        object[]? decisions = null,
        object[]? holds = null,
        object[]? landed = null,
        object? counts = null)
    {
        var doc = new Dictionary<string, object?>
        {
            ["schema"] = "fm-secondmate-home-summary.v1",
            ["generated_epoch"] = ++_epoch,
            ["active_children"] = active ?? [],
            ["endpoints"] = endpoints ?? [],
            ["decisions_open"] = decisions ?? [],
            ["holds"] = holds ?? [],
            ["landed"] = landed ?? [],
        };
        if (counts is not null) doc["counts"] = counts;
        return JsonSerializer.SerializeToElement(doc);
    }

    private static object Working(string id, string name) => new { id, state = "working", name };

    private static object Endpoint(string id, string state) => new { id, state };

    [Fact]
    public void TheFirstSummaryIsTheBaselineAndPushesNothing()
    {
        var watch = new FleetWatch();

        var notes = watch.Diff(Summary(
            endpoints: [Endpoint("t1", "blocked"), Endpoint("t2", "done")],
            decisions: [new { id = "d1", summary = "Pick one" }]));

        Assert.Empty(notes);
    }

    [Fact]
    public void ATaskTurningBlockedPushesItsNameAndHoldReason()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "Ship: ledger")], endpoints: [Endpoint("t1", "working")]));

        var notes = watch.Diff(Summary(
            endpoints: [Endpoint("t1", "blocked")],
            holds: [new { id = "t1", title = "Ship: ledger", reason = "waiting on CI", source = "child-state" }]));

        var note = Assert.Single(notes, n => n.Tag == "task-t1");
        Assert.Equal("Ship: ledger", note.Title);
        Assert.Equal("Blocked: waiting on CI", note.Body);
        Assert.Equal(FleetWatch.FleetViewUrl, note.Url);
        Assert.Equal("task-t1", note.Tag);
        Assert.True(note.Urgent);
    }

    [Fact]
    public void AFailedTaskPushesNothing()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "Scout: edge")], endpoints: [Endpoint("t1", "working")]));

        var notes = watch.Diff(Summary(endpoints: [Endpoint("t1", "failed")]));

        Assert.DoesNotContain(notes, n => n.Tag == "task-t1");
    }

    [Fact]
    public void ADoneTaskWithoutAReportPushesNothing()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "A")], endpoints: [Endpoint("t1", "working")]));

        var notes = watch.Diff(Summary(endpoints: [Endpoint("t1", "done")]));

        Assert.DoesNotContain(notes, n => n.Tag == "task-t1");
    }

    [Fact]
    public void ADoneTaskWhoseReportArrivesLaterPushesOnce()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "Ship: ledger")], endpoints: [Endpoint("t1", "working")]));
        Assert.DoesNotContain(watch.Diff(Summary(endpoints: [Endpoint("t1", "done")])), n => n.Tag == "task-t1");

        var landed = new object[] { new { id = "t1", title = "Ship: ledger", pr_url = (string?)null, report_path = "reports/t1.md" } };
        var note = Assert.Single(watch.Diff(Summary(endpoints: [Endpoint("t1", "done")], landed: landed)), n => n.Tag == "task-t1");

        Assert.Equal("Ship: ledger", note.Title);
        Assert.Equal("Done: reports/t1.md", note.Body);
        Assert.Empty(watch.Diff(Summary(endpoints: [Endpoint("t1", "done")], landed: landed)));
    }

    [Fact]
    public void ADoneTaskThatLeavesDoneCanPushAgainWhenItFinishesAgain()
    {
        var watch = new FleetWatch();
        var landed = new object[] { new { id = "t1", pr_url = "https://github.com/o/r/pull/1" } };
        watch.Diff(Summary(endpoints: [Endpoint("t1", "working")]));
        Assert.Single(watch.Diff(Summary(endpoints: [Endpoint("t1", "done")], landed: landed)), n => n.Tag == "task-t1");

        watch.Diff(Summary(endpoints: [Endpoint("t1", "working")], landed: landed));
        Assert.Single(watch.Diff(Summary(endpoints: [Endpoint("t1", "done")], landed: landed)), n => n.Tag == "task-t1");
    }

    [Fact]
    public void ADoneTaskAlreadyWithAReportAtTheBaselinePushesNothingLater()
    {
        var watch = new FleetWatch();
        var landed = new object[] { new { id = "t1", pr_url = "https://github.com/o/r/pull/1" } };
        watch.Diff(Summary(endpoints: [Endpoint("t1", "done")], landed: landed));

        Assert.Empty(watch.Diff(Summary(endpoints: [Endpoint("t1", "done")], landed: landed)));
    }

    [Fact]
    public void ADoneTaskPushesWithItsPrWhenLanded()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "Ship: fleet view")], endpoints: [Endpoint("t1", "working")]));

        var note = Assert.Single(watch.Diff(Summary(
            endpoints: [Endpoint("t1", "done")],
            landed: [new { id = "t1", title = "Ship: fleet view", pr_url = "https://github.com/o/r/pull/1", report_path = (string?)null }])),
            n => n.Tag == "task-t1");

        Assert.Equal("Ship: fleet view", note.Title);
        Assert.Equal("Done: https://github.com/o/r/pull/1", note.Body);
        Assert.False(note.Urgent);
    }

    [Fact]
    public void AnUnchangedStateIsNotNewsEvenAfterDroppingOutOfTheList()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(endpoints: [Endpoint("t1", "working")]));
        Assert.Single(watch.Diff(Summary(endpoints: [Endpoint("t1", "blocked")])));

        // Truncated out, then back with the same state: nothing new.
        Assert.Empty(watch.Diff(Summary()));
        Assert.Empty(watch.Diff(Summary(endpoints: [Endpoint("t1", "blocked")])));
    }

    [Fact]
    public void ATaskFirstSeenAfterTheBaselineStillPushes()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary());

        var note = Assert.Single(watch.Diff(Summary(endpoints: [Endpoint("t9", "blocked")])));

        Assert.Equal("t9", note.Title); // no name anywhere: the id stands in
    }

    [Fact]
    public void ARepublishWithTheSameEpochIsIgnored()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(endpoints: [Endpoint("t1", "working")]));
        var blocked = Summary(endpoints: [Endpoint("t1", "blocked")]);

        Assert.Single(watch.Diff(blocked));
        Assert.Empty(watch.Diff(blocked));
    }

    [Fact]
    public void AnOpenedDecisionPushesWithItsBoardUrl()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(decisions: [new { id = "d1", summary = "Old" }]));

        var notes = watch.Diff(Summary(decisions:
        [
            new { id = "d1", summary = "Old" },
            new { id = "d2", summary = "Pick the IdP", reason = "two options", board_url = "http://lifekit-vps.example.ts.net:4387/session/abc" },
        ]));

        var note = Assert.Single(notes);
        Assert.Equal("Pick the IdP", note.Title);
        Assert.Equal("two options", note.Body);
        Assert.Equal("http://lifekit-vps.example.ts.net:4387/session/abc", note.Url);
        Assert.Equal("decision-d2", note.Tag);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("javascript:alert(1)")]
    [InlineData("not a url")]
    public void ADecisionWithoutASafeBoardOpensTheFleetView(string? boardUrl)
    {
        var watch = new FleetWatch();
        watch.Diff(Summary());

        var note = Assert.Single(watch.Diff(Summary(decisions: [new { id = "d1", summary = "Parked", board_url = boardUrl }])));

        Assert.Equal(FleetWatch.FleetViewUrl, note.Url);
        Assert.Equal("Decision waiting on you", note.Body);
    }

    [Fact]
    public void AClosedDecisionThatReopensPushesAgainOnlyWhenTheListWasComplete()
    {
        var watch = new FleetWatch();
        var d1 = new { id = "d1", summary = "Pick" };
        watch.Diff(Summary(decisions: [d1], counts: new { decisions_open = 1 }));

        // Truncated: d1 is out of the window but still counted as open.
        watch.Diff(Summary(decisions: [], counts: new { decisions_open = 1 }));
        Assert.Empty(watch.Diff(Summary(decisions: [d1], counts: new { decisions_open = 1 })));

        // Complete and absent: closed. Back again: a new decision.
        watch.Diff(Summary(decisions: [], counts: new { decisions_open = 0 }));
        Assert.Single(watch.Diff(Summary(decisions: [d1], counts: new { decisions_open = 1 })));
    }

    [Fact]
    public void TheBatchGoingIdlePushesOnce()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "A")], endpoints: [Endpoint("t1", "working")], counts: new { active_children = 1 }));

        var notes = watch.Diff(Summary(endpoints: [Endpoint("t1", "paused")], counts: new { active_children = 0 }));

        var note = Assert.Single(notes);
        Assert.Equal("Fleet idle", note.Title);
        Assert.Equal("fleet-idle", note.Tag);
        Assert.Empty(watch.Diff(Summary(counts: new { active_children = 0 })));
    }

    [Fact]
    public void TheLastWorkingTaskFinishingPushesBothItsDoneAndTheIdle()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "A")], endpoints: [Endpoint("t1", "working")]));

        var notes = watch.Diff(Summary(
            endpoints: [Endpoint("t1", "done")],
            landed: [new { id = "t1", title = "A", pr_url = "https://github.com/o/r/pull/2" }]));

        Assert.Equal(["task-t1", "fleet-idle"], notes.Select(n => n.Tag));
        Assert.Equal("Done: https://github.com/o/r/pull/2", notes[0].Body);
    }

    [Fact]
    public void IdleUsesTheUntruncatedCount()
    {
        var watch = new FleetWatch();
        watch.Diff(Summary(active: [Working("t1", "A")], counts: new { active_children = 3 }));

        // The list is empty but the publisher counts two still working.
        Assert.Empty(watch.Diff(Summary(active: [], counts: new { active_children = 2 })));
    }

    [Fact]
    public void AnIdleBaselineIsNotATransition()
    {
        var watch = new FleetWatch();

        Assert.Empty(watch.Diff(Summary()));
        Assert.Empty(watch.Diff(Summary()));
    }

    [Fact]
    public void AnInvalidSummaryIsSkippedNotDiffed()
    {
        var watch = new FleetWatch();
        var d1 = new { id = "d1", summary = "Pick" };
        watch.Diff(Summary(active: [Working("t1", "A")], decisions: [d1], counts: new { active_children = 1, decisions_open = 1 }));

        var broken = JsonSerializer.SerializeToElement(new { generated_epoch = ++_epoch, valid = false, reason = "state dir unreadable" });
        Assert.Empty(watch.Diff(broken));

        // Recovery: nothing changed, so nothing is news.
        Assert.Empty(watch.Diff(Summary(active: [Working("t1", "A")], decisions: [d1], counts: new { active_children = 1, decisions_open = 1 })));
    }

    [Fact]
    public void ToleratesASummaryWithMissingOrOddFields()
    {
        var watch = new FleetWatch();
        watch.Diff(JsonSerializer.SerializeToElement(new { generated_epoch = "soon", counts = new { active_children = "x" } }));

        var notes = watch.Diff(JsonSerializer.SerializeToElement(new
        {
            generated_epoch = 5,
            endpoints = new object[] { 7, new { id = "t1" }, new { state = "blocked" } },
            decisions_open = "nope",
        }));

        Assert.Empty(notes);
    }

    // A merged summary from the publisher: each item tagged with its home_id,
    // homes[] carrying each home's own validity, epoch and counts.
    private sealed record Home(string Id, long Epoch, bool Valid = true, object? Counts = null,
        object[]? Active = null, object[]? Endpoints = null, object[]? Decisions = null, object[]? Landed = null);

    private static JsonElement Merged(params Home[] homes)
    {
        object[] Tag(Home h, object[]? items) =>
            (items ?? []).Select(i => (object)JsonSerializer.SerializeToElement(i).EnumerateObject()
                .ToDictionary(p => p.Name, p => (object?)p.Value).Append(new("home_id", h.Id)).ToDictionary()).ToArray();
        return JsonSerializer.SerializeToElement(new Dictionary<string, object?>
        {
            ["schema"] = "fm-secondmate-home-summary.v1",
            ["generated_epoch"] = homes.Min(h => h.Epoch),
            ["valid"] = homes.All(h => h.Valid),
            ["homes"] = homes.Select(h => new { id = h.Id, published = true, valid = h.Valid, generated_epoch = h.Epoch, counts = h.Counts ?? new { } }).ToArray(),
            ["active_children"] = homes.SelectMany(h => Tag(h, h.Active)).ToArray(),
            ["endpoints"] = homes.SelectMany(h => Tag(h, h.Endpoints)).ToArray(),
            ["decisions_open"] = homes.SelectMany(h => Tag(h, h.Decisions)).ToArray(),
            ["holds"] = Array.Empty<object>(),
            ["landed"] = homes.SelectMany(h => Tag(h, h.Landed)).ToArray(),
        });
    }

    [Fact]
    public void TheSameTaskIdInTwoHomesIsTwoTasks()
    {
        var watch = new FleetWatch();
        watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Active: [Working("t1", "Ship: ledger")], Endpoints: [Endpoint("t1", "working")]),
            new Home("firstmate", ++_epoch, Active: [Working("t1", "Scout: edge")], Endpoints: [Endpoint("t1", "working")])));

        var notes = watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Active: [Working("t1", "Ship: ledger")], Endpoints: [Endpoint("t1", "working")]),
            new Home("firstmate", ++_epoch, Active: [Working("t2", "Scout: next")], Endpoints: [Endpoint("t1", "blocked")])));

        var note = Assert.Single(notes);
        Assert.Equal("Scout: edge", note.Title);
        Assert.Equal("task-firstmate-t1", note.Tag);
    }

    [Fact]
    public void ADecisionOpeningInOneHomeWithAnIdTheOtherAlreadyHasStillPushes()
    {
        var watch = new FleetWatch();
        watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Decisions: [new { id = "d1", summary = "Pick the IdP" }]),
            new Home("firstmate", ++_epoch)));

        var notes = watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Decisions: [new { id = "d1", summary = "Pick the IdP" }]),
            new Home("firstmate", ++_epoch, Decisions: [new { id = "d1", summary = "Pick a name" }])));

        var note = Assert.Single(notes);
        Assert.Equal("Pick a name", note.Title);
        Assert.Equal("decision-firstmate-d1", note.Tag);
    }

    [Fact]
    public void AnInvalidHomeIsSkippedWhileTheOtherHomeIsStillDiffed()
    {
        var watch = new FleetWatch();
        watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Endpoints: [Endpoint("t1", "working")]),
            new Home("firstmate", ++_epoch, Valid: false)));

        var notes = watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Endpoints: [Endpoint("t1", "blocked")]),
            new Home("firstmate", ++_epoch, Valid: false, Endpoints: [Endpoint("t2", "blocked")])));
        Assert.Equal(["task-fm-vps-t1"], notes.Select(n => n.Tag));

        // Its first valid summary is that home's baseline: nothing replays.
        Assert.Empty(watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Endpoints: [Endpoint("t1", "blocked")]),
            new Home("firstmate", ++_epoch, Endpoints: [Endpoint("t2", "blocked")]))));
    }

    [Fact]
    public void AHomeThatStopsRefreshingDoesNotMuteTheOther()
    {
        var watch = new FleetWatch();
        var stuck = ++_epoch;
        watch.Diff(Merged(new Home("fm-vps", ++_epoch, Endpoints: [Endpoint("t1", "working")]), new Home("firstmate", stuck)));

        var notes = watch.Diff(Merged(new Home("fm-vps", ++_epoch, Endpoints: [Endpoint("t1", "blocked")]), new Home("firstmate", stuck)));

        Assert.Equal(["task-fm-vps-t1"], notes.Select(n => n.Tag));
    }

    [Fact]
    public void EachHomeGoesIdleOnItsOwn()
    {
        var watch = new FleetWatch();
        watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Counts: new { active_children = 1 }, Active: [Working("t1", "A")]),
            new Home("firstmate", ++_epoch, Counts: new { active_children = 1 }, Active: [Working("t1", "B")])));

        var notes = watch.Diff(Merged(
            new Home("fm-vps", ++_epoch, Counts: new { active_children = 0 }),
            new Home("firstmate", ++_epoch, Counts: new { active_children = 1 }, Active: [Working("t1", "B")])));

        var note = Assert.Single(notes);
        Assert.Equal("fleet-idle-fm-vps", note.Tag);
        Assert.Equal("No active children in vps: the batch is finished.", note.Body);
    }

    [Fact]
    public void AnIdListedTwiceInOneHomeDoesNotHideAClosedDecision()
    {
        var watch = new FleetWatch();
        object D(string id) => new { id, summary = id };
        watch.Diff(Merged(new Home("firstmate", ++_epoch, Counts: new { decisions_open = 3 }, Decisions: [D("d1"), D("d1"), D("d2")])));

        // Complete list without d2: it closed.
        watch.Diff(Merged(new Home("firstmate", ++_epoch, Counts: new { decisions_open = 2 }, Decisions: [D("d1"), D("d1")])));

        var note = Assert.Single(watch.Diff(Merged(new Home("firstmate", ++_epoch, Counts: new { decisions_open = 3 }, Decisions: [D("d1"), D("d1"), D("d2")]))));
        Assert.Equal("decision-firstmate-d2", note.Tag);
    }

    private static JsonElement Blocked() => Summary(
        endpoints: [Endpoint("t1", "blocked")],
        holds: [new { id = "t1", title = "Ship: ledger", reason = "waiting on CI" }]);

    private static JsonElement Landed() => Summary(
        endpoints: [Endpoint("t1", "done")],
        landed: [new { id = "t1", title = "Ship: ledger", pr_url = "https://example.test/pr/1" }]);

    [Fact]
    public void ABlockedTaskPushesNothing()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary(active: [Working("t1", "Ship: ledger")], endpoints: [Endpoint("t1", "working")]));

        Assert.Empty(watch.Observe(Blocked()));
    }

    [Fact]
    public void ADoneTaskWithAReportPushesNothing()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary(active: [Working("t1", "Ship: ledger")], endpoints: [Endpoint("t1", "working")]));

        Assert.Empty(watch.Observe(Landed()));
    }

    [Fact]
    public void AnIdleBatchPushesNothing()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary(active: [Working("t1", "Ship: ledger")], counts: new { active_children = 1 }));

        Assert.Empty(watch.Observe(Summary(counts: new { active_children = 0 })));
    }

    [Fact]
    public void ADecisionPushesNothing()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary());

        Assert.Empty(watch.Observe(Summary(decisions: [new { id = "d1", summary = "Pick one", reason = "needs a call" }])));
    }

    [Fact]
    public void AnEmergencyMarkedDecisionPushesAtOnce()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary());

        var notes = watch.Observe(Summary(decisions:
        [
            new { id = "d1", summary = "Disk full", reason = "[P1 emergency=incident] box is down" },
            new { id = "d2", summary = "Pick one", reason = "needs a call" },
        ]));

        var note = Assert.Single(notes);
        Assert.Equal("decision-d1", note.Tag);
    }

    [Fact]
    public void AnEmergencyMarkedHoldPushesABlockedTaskAtOnce()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary(
            active: [Working("t1", "Ship: ledger"), Working("t2", "Scout: edge")],
            endpoints: [Endpoint("t1", "working"), Endpoint("t2", "working")]));

        var notes = watch.Observe(Summary(
            endpoints: [Endpoint("t1", "blocked"), Endpoint("t2", "blocked")],
            holds:
            [
                new { id = "t1", title = "Ship: ledger", reason = "[P1 emergency=incident] box is down" },
                new { id = "t2", title = "Scout: edge", reason = "waiting on CI" },
            ]));

        var note = Assert.Single(notes);
        Assert.Equal("task-t1", note.Tag);
    }

    [Fact]
    public void ASuppressedTransitionIsRememberedAndNotReplayed()
    {
        var watch = new FleetWatch();
        watch.Observe(Summary(active: [Working("t1", "Ship: ledger")], endpoints: [Endpoint("t1", "working")]));
        Assert.Empty(watch.Observe(Blocked()));

        Assert.Empty(watch.Observe(Blocked()));
    }
}
