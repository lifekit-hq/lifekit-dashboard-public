# Inbox Redesign — Tasks

## US1 — Feed honesty
- [x] Remove full-page ErrorState takeover on network failure
- [x] Show error banner inline; keep stale PR list visible
- [x] Show API-level `_errors` in error banner
- [x] Covered by vitest unit tests (Inbox.test.tsx) and Playwright e2e (inbox.spec.ts)

## US2 — Repo grouping
- [x] Group PRs by `repo` field under repo-header rows
- [x] Sort groups by oldest PR's createdAt (most urgent first)
- [x] Each group header shows `owner/repo` and PR count
- [x] Covered by vitest unit tests and Playwright e2e

## US3 — Richer PR metadata
- [x] Show `headRefName` in monospace text beneath PR title
- [x] Omit branch line when `headRefName` is absent
- [x] Covered by vitest unit tests and Playwright e2e

## US4 — Improved empty state
- [x] Empty state heading: "Inbox clear"
- [x] Sub-text: "No open PRs waiting for a decision across the ecosystem."
- [x] Shows timestamp of last successful fetch
- [x] Covered by vitest unit tests and Playwright e2e
