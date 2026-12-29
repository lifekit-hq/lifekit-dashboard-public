# Honest Card Follow-ups — Design Spec

**Issue**: #75  
**Branch**: goal/lkd-honest-card-2026-08-31

## Goal

Two structural concerns surfaced by the done-gate on #74 (honest-widgets close).
Both are now fixed.

## Stories

### US1 — HonestCard shows all errors

**Status**: done

**As** the operator,  
**I want** `HonestCard` to surface every error in its payload,  
**So that** with N failing feeds, all N messages are readable without leaving the page.

**Acceptance criteria**:
- Single error: renders `feed error: <message>`.
- Multiple errors: shows header "N feed errors:" followed by a bulleted list of every message — none silently dropped.
- Org activity widget (#72) fans out across five repos; multi-error payloads are the normal case, not the edge.
- Covered by vitest tests in `HonestCard.test.tsx` (two-error and ten-error cases).

**Files touched**: `frontend/src/components/HonestCard.tsx`, `frontend/src/components/__tests__/HonestCard.test.tsx`.

---

### US2 — ActivityService: concurrent fetches + 60 s cache

**Status**: done

**As** the operator,  
**I want** `ActivityService` to fan out its per-repo fetches concurrently and cache results for 60 s,  
**So that** total latency tracks the slowest repo (not the sum of all ten calls) and the 30 s frontend poll doesn't fan out to GitHub on every tick.

**Acceptance criteria**:
- `Task.WhenAll` fans out all 2 × N requests simultaneously; proven by a barrier-style concurrency test that deadlocks under serial execution.
- `TimeProvider`-based 60 s cache: second call within TTL returns the same object with zero new HTTP calls; call after TTL refetches.
- Partial failure (one repo down): remaining repos still render; error entries recorded per-endpoint.
- Matches the pattern already established by `UsageService`.
- Covered by xUnit tests in `ActivityServiceTests.cs`.

**Files touched**: `backend/Services/ActivityService.cs`, `backend/LifekitDashboard.Tests/ActivityServiceTests.cs`.
