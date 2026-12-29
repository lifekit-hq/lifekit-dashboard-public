# Inbox Redesign — Design Spec

**Issue**: #57  
**Owner override**: 2026-08-24 (in scope per goal backlog item 4)

## Goal

Transform the Decisions Inbox from a flat, all-or-nothing PR list into an honest,
ergonomic surface: feed failures degrade gracefully (stale data stays visible),
PRs are grouped by repository for faster scanning, and each row surfaces enough
metadata for a confident merge/reject decision without opening GitHub.

The current Inbox uses a full-page `ErrorState` takeover on network failure —
inconsistent with every other Home widget which shows errors inline and keeps
stale data visible. The redesign corrects this and adds progressive enhancements
story by story.

## Stories

### US1 — Feed honesty (no full-page error takeover)

**Status**: done — shipped in increment 2 (2026-08-24)

**As** the operator,  
**I want** the Inbox to surface feed errors inline,  
**So that** I can see stale PR data even when the API is degraded, rather than a
blank error screen that hides what was there before.

**Acceptance criteria**:
- Network failure with no prior data: page heading stays, error banner at top, empty state below.
- Network failure with prior data: error banner at top, stale PR list still visible.
- API-level `_errors` in response body: shown in error banner.
- `ErrorState` (full-page takeover) is never shown for transient feed failures.
- Covered by vitest unit tests (`Inbox.test.tsx`) and Playwright e2e (`e2e/inbox.spec.ts`).

---

### US2 — Repo grouping

**Status**: done — shipped in PR #83 (`6291d20`, 2026-08-25)

**As** the operator,  
**I want** open PRs grouped by repository under a static repo-header row,  
**So that** I can process all decisions for one repo in one focused pass.

**Acceptance criteria**:
- PRs from the same repo appear under a single repo-header row showing `owner/repo`.
- Each group header shows the count of open PRs in that repo.
- Groups are sorted by the oldest PR in the group (most urgent first by age).
- Single-PR repos and multi-PR repos both render correctly.
- Covered by vitest unit tests and Playwright e2e.

**UI shape** (sketch):
```
lifekit-hq/lifekit-dashboard   (2 PRs)
  PR #83 — fix: update something     [Approve] [Reject]
  PR #84 — feat: add widget          [Approve] [Reject]

lifekit-hq/devclaw              (1 PR)
  PR #12 — chore: bump deps          [Approve] [Reject]
```

---

### US3 — Richer PR metadata

**Status**: done — shipped in PR #83 (`6291d20`, 2026-08-25)

**As** the operator,  
**I want** to see the source branch name and age alongside each PR,  
**So that** I can make a merge/reject decision without opening GitHub.

**Acceptance criteria**:
- Branch name (`headRefName`) shown in smaller monospace text beneath the PR title.
- Relative age ("opened 3 days ago") shown in the row footer (already present, keep it).
- Merge-state badge color follows the existing `mergeStateBadge` mapping.
- If `headRefName` is missing, the branch line is omitted (no blank space).
- Covered by vitest unit tests and Playwright e2e.

---

### US4 — Improved empty state

**Status**: done — shipped in PR #83 (`6291d20`, 2026-08-25)

**As** the operator,  
**I want** a clear "all clear" empty state when there are no pending PRs,  
**So that** an empty inbox reads as a positive signal rather than a missing feature.

**Acceptance criteria**:
- Empty state heading: "Inbox clear" (replaces generic "Inbox is empty…").
- Sub-text: "No open PRs waiting for a decision across the ecosystem."
- Shows timestamp of last successful fetch.
- Covered by vitest unit tests and Playwright e2e.

---

## Implementation order

Build stories in order: US1 → US2 → US3 → US4.  
Each story ships as its own commit/PR slice — no big-bang rewrite.

US1 (feed honesty) is the highest-priority fix because it corrects a honesty-doctrine
violation (full-page error hides stale data). US2-US4 are progressive enhancements.
