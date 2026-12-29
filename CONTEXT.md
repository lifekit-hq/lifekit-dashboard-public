# Lifekit Dashboard
The single-user central panel for the lifekit box: an Angular page served by a small .NET host that shows the fleet of agent sessions now and the open calls waiting on the captain, tracks quota and pace, and links the box's product surfaces. The glossary covers the fleet-facing vocabulary the page reads from the fleet publisher and the pieces this repo owns (push, relay, preferences, machine access).

## Language

**Captain**:
The one signed-in human the dashboard serves; the fleet's open calls wait on the captain's answer. The app is deliberately single-user, never multi-tenant.
_Avoid_: owner, user

**Fleet**:
The set of agent sessions and tasks running across the box's homes, as published in one summary. The dashboard only reads it (`GET /api/fleet`); the publisher that wrote it was retired on 18 December, so no new summaries arrive.

**Home**:
One fleet home that publishes its own state (`firstmate`, `fm-vps`, plus the remote `pc` that reports state and last-seen only). Items are identified by `(home_id, id)`, never the id alone.
_Avoid_: host, box (the box is the whole VPS)

**Fleet publisher**:
Retired on 18 December (lifekit-stack PR #1156). It was the lifekit-stack job that wrote `home-summary.json`, `screen-changes.json` and the metrics and quota files the dashboard served read-only; nothing writes them now. The page makes no upstream calls of its own.

**Home summary**:
`home-summary.json`, the publisher's merged snapshot of all homes (`FleetSummary`): active children, open decisions, queued, landed, holds, the scheduled list (timers, cron rows and standing intents) and the status page.

**Child**:
One active fleet session or task in the summary (`FleetChild`), with a `state`; a home shows as working when any of its children is `working`, else idle.

**Call**:
An open question the fleet is waiting on the captain to answer, shown as a row on Now and Calls with its own read-only page at `/decisions/:home/:id`; it is answered on its board or where it was asked.
_Avoid_: ask (when meaning the whole item), decision, open ask

**Ask**:
The payload inside a call (`FleetAsk`): the question and the options with the recommended one marked.

**Now**:
The landing page (`/fleet`): a status strip and the living status page showing what the fleet is doing across homes.

**Status page**:
The living status sections the publisher builds (`StatusPage`): freshness per home, calls, running work, projects, queue, delivered, taken-for-you, open items and stalled (each with the sources it could not read).

**Freshness chip**:
A per-home indicator on Now that says whether that home's status page is fresh or stale (stale after 10 minutes; a home is off after 15 minutes without a summary).

**Hold**:
A parked item with a restart condition (`FleetHold`, `restart.kind`: `proposals`, `captain_word`, `date`, `after_work`, `event`). Queued items in a hold bucket (`aged`, `dated`, `blocked`) are parked with it.

**Parked**:
The Now section for holds and queued items held back by a dated, aged or blocked hold bucket, grouped by who restarts them (`ParkedGroup`). Older code calls the same thing Later (`LaterView`).
_Avoid_: Later (in new text)

**Pace**:
The page (`/pace`) that charts the daily fleet counts from `metrics/daily.jsonl` below the allowance card.

**Allowance card**:
The burn-down of the weekly Claude quota per account: used share, an even pace, a dashed forecast to run-out, the reset and the five-hour window, read from `GET /api/fleet/quota`.

**Quota**:
The sanitised allowance readings the publisher copies (`metrics/quota.jsonl`, `quota-snapshot.json`) that feed the allowance card.

**Taken for you**:
The actions the fleet took under a standing ruling instead of asking the captain (`TakenAction`), listed read-only (`GET /api/fleet/taken`).

**Ruling**:
A standing policy or decision identifier (`P8`, `Q3`, `Tier 1`) under which the fleet acts without asking.

**Screen change**:
A pull request that changes a screen-baseline image, shown on Now with before and after images (`GET /api/fleet/screens`).

**Journal**:
The publisher's per-day activity record (`GET /api/fleet/journal`): merged PRs, decisions, failed tasks, red CI runs, tokens. A counter the publisher cannot read is `unavailable`, never zero.

**Proposal box**:
The note dialog's way to send a task or proposal to the captain inbox over SSH (`POST /api/relay/note`), with no model call.

**Relay**:
The backend path that carries the Proposal box's notes (`/api/relay/note`); it names no home, the host's relay decides where a note lands.

**Fleet watch**:
`FleetWatch` and `FleetPushWatcher`: the 30-second diff of the summary that decides which transitions to web-push (batch idle, task blocked, decision opened, task done with a report).

**Emergency marker**:
The `[P1 emergency=` marker on a hold; only emergency-marked transitions are pushed, on any day, under policy P1.

## Relationships
- A **Home** publishes into one **Home summary**; the **Fleet publisher** (retired 18 December) merged all homes; the dashboard served the result read-only.
- A **Call** belongs to exactly one **Home** and carries an **Ask**; the dashboard shows it and sends no answer.
- A **Child** is the working unit on **Now**; its `state` decides whether its home shows as working or idle.
- A **Hold** has a restart condition; held queued items appear in **Parked**.
- **Taken for you** lists actions made under a **Ruling**.
- **Fleet watch** reads the **Home summary** and pushes only **Emergency marker** transitions.
- **Pace** hosts the **Allowance card**, which draws from **Quota**.

## Flagged ambiguities
- "Call" vs "decision" vs "ask" for one concept: the nav and page title say Calls (`frontend/src/app/app.routes.ts:40`), the route and summary use `decisions` (`app.routes.ts:39`, `FleetDecision` in `fleet.model.ts:50`), and `FleetAsk` is the question payload (`fleet.model.ts:43`).
- "Captain" vs "owner": `AGENTS.md` and `docs/PLAN.md` say captain, while `docs/SCREEN-CHANGES.md` and `docs/MACHINE-ACCESS.md` say "owner"; both mean the one human user.
- Home ids vs labels: ids are `firstmate`, `fm-vps`, `pc` but the page labels them `main`, `vps`, `pc` (`fleet.model.ts:256`); `README.md` refers to "both firstmate homes (`main` and `vps`)".
- "Parked" vs "Later": the page section is labelled Parked (`fleet-page.component.ts:502`), while the model and some comments still say Later (`fleet.model.ts:597`).
