# Honest Card Follow-ups — Tasks

## US1 — HonestCard shows all errors
- [x] Single error renders `"feed error: <message>"`
- [x] Multiple errors render header "N feed errors:" + bulleted list of all N messages
- [x] Covered by vitest: single-error, two-error, six-error, ten-error cases in `HonestCard.test.tsx`

## US2 — ActivityService: concurrent fetches + 60 s cache
- [x] Fan out all repo×endpoint fetches concurrently via `Task.WhenAll`
- [x] Cache result for 60 s using `TimeProvider` (matches `UsageService` pattern)
- [x] Partial repo failure: errors recorded, successful repos still render
- [x] Covered by xUnit: happy-path, partial-failure, cache TTL, concurrency barrier, isolation tests in `ActivityServiceTests.cs`
