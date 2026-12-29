# Honest Card Follow-ups — Plan

## Decisions

- **US1 surface**: All errors listed in a `<ul>` in the alert div — no truncation or "+N more". Rationale: dashboard is a single-operator view and the worst-case count (one error per repo per endpoint = ~8) is small enough to read in full.
- **US2 concurrency**: `Task.WhenAll` on two pre-allocated arrays (PRs tasks + issues tasks), collected by index. Avoids the `Task.WhenAny` / streaming approach since we need all results before sorting.
- **US2 cache**: Same `TimeProvider`-based pattern as `UsageService` — singleton field `_cachedResult` + `_cacheTime`, TTL 60 s. `TimeProvider.System` in production, `FakeTimeProvider` in tests for deterministic TTL assertions.
- **DI shape**: `ActivityService` registered via explicit factory (same pattern as `PrsService`) — takes named `"github"` `HttpClient`, `GitHubOptions`, `TimeProvider`, and resolved repos list.

## Slice surface

| Slice | Files |
|-------|-------|
| US1 — HonestCard multi-error | `frontend/src/components/HonestCard.tsx`, `frontend/src/components/__tests__/HonestCard.test.tsx` |
| US2 — ActivityService concurrency + cache | `backend/Services/ActivityService.cs`, `backend/LifekitDashboard.Tests/ActivityServiceTests.cs` |
