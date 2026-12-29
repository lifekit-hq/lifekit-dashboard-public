# lifekit-dashboard — Agent Context

Single-user central panel for the lifekit box: an Angular 21 app
served by a .NET 10 minimal API host in one container, exposed only over
Tailscale. Shows the fleet now (what is working, what needs the captain, what
landed), shows the open calls waiting on the captain, tracks fleet health and quota, and
links the OpenClaw Control UI (and its Agents, Sessions, Tasks and
Automations views), Grafana, finance-sentry and the other product surfaces. **Audience: one user (the owner).** Not multi-tenant, never
public-internet. Sole developer: the owner.

The page makes no upstream calls of its own (the browser only reads the sign-in gate's
same-origin `/oauth2/userinfo` for the header's account menu); the backend has two outbound paths (plus one inbound check, the fleet-agent token on the fleet read endpoints, `docs/MACHINE-ACCESS.md`, which fetches Logto's signing keys once activated). One is the proposal box's
SSH note (a task or a proposal) to the captain inbox (`POST /api/relay/note`, no model call, so it works
when Claude quota is exhausted). The other is the People
page's thin proxy to lifekit-stack's `people-serve` (`/api/people/*`: http, on the internal `lifekit-people` network, the shared
secret and the gate's `X-Auth-Request-Email` added by the backend; with the secret unset or the service
unreachable the page says "People service not enabled"). Its host mount is the fleet
publisher's output dir (`/var/lib/lifekit-fleet`, read-only). The fleet publisher was retired in
lifekit-stack PR #1156 (18 December), so nothing writes there now and the fleet read routes below
serve no data. They were served by `GET /api/fleet` for the fleet view (and the published reports under it,
`GET /api/reports/{id}/report.md`, and the daily count rows next to it,
`metrics/daily.jsonl`, served by `GET /api/fleet/metrics` for the Pace page, and the
sanitised quota copy, `metrics/quota.jsonl` and `metrics/quota-snapshot.json`, served by
`GET /api/fleet/quota` for the allowance card). Its only
state is a SQLite file: web push, and each signed-in user's appearance preferences
(`GET`/`PATCH /api/me/preferences`, keyed by the gate's email). The
`FleetPushWatcher` diffs that summary every 30s, each home on its own (`FleetWatch`;
items are `(home_id, id)`, an invalid or unpublished home is skipped), and pushes only the
emergency-marked ones, on any day (of its four transitions: batch idle, task blocked, decision opened, task done with a report), to the browser
subscriptions in a SQLite file on a named volume
(`/var/lib/lifekit-dashboard/push.db`, which also holds the `user_preferences` table); its secrets are its own VAPID key
pair (without it push is off) and the proposal box's relay key (without it the
box reports "relay not configured"). No Grafana panel is embedded or proxied (the allowance
card draws from `/api/fleet/quota`). Every link lives in
`frontend/src/app/links/links.ts`, taken from the box itself (`tailscale serve status`,
compose port maps, lifekit-stack's Grafana provisioning) — never guessed.

## Stack

- **Backend**: .NET 10 minimal API (`backend/LifekitDashboard.csproj`),
  `net10.0`, `TreatWarningsAsErrors=true` — serves the page plus the platform
  contract endpoints, `/api/fleet`, `/api/fleet/metrics`, `/api/fleet/screens/*`, `/api/fleet/taken`, `/api/fleet/journal`, `/api/reports/*`, `/api/push/*`, `/api/people/*` and `/api/relay/note`, nothing else
- **Frontend**: Angular 21 (standalone, zoneless, signals) + TypeScript + Tailwind 3 on
  `@lifekit-hq/ui` + `@lifekit-hq/tokens` (`frontend/`)
- **Tests**: xUnit in `backend/LifekitDashboard.Tests/` (contract endpoints +
  fleet endpoint + fleet metrics + fleet quota + fleet screens + fleet taken + fleet journal + fleet-agent token + push diff/store/endpoints + relay endpoint + log formatter); Angular unit specs (vitest runner via `ng test`) + Playwright e2e in `frontend/`
- **Runtime**: single .NET container serving the compiled page from
  `wwwroot/` via `MapStaticAssets` (gzip + brotli precompressed at publish;
  only the SPA fallback's HTML, the API JSON and the report text are compressed on the fly); loopback
  `127.0.0.1:18800` + `tailscale serve`

## How to run

```bash
# @lifekit-hq/* packages come from GitHub Packages; export once per shell
# before npm install, docker compose build, or the verify gate:
export NODE_AUTH_TOKEN=$(gh auth token)

# Supported production-parity path (no host toolchain needed):
docker compose up --build          # http://127.0.0.1:18800

# Dev loop without Docker (`ng serve`; /api and /oauth2 proxy to a backend on 127.0.0.1:18800 if one runs):
cd frontend && npm install && npm start
```

## Mandatory gates (verify gate)

All suites must pass before a change is considered done (with
`NODE_AUTH_TOKEN` exported, see How to run):

```bash
cd backend && dotnet test --verbosity minimal \
  && dotnet format LifekitDashboard.sln --verify-no-changes \
  && cd ../frontend && npm install --silent && npm run build && npm test \
  && npm run lint \
  && npx playwright install chromium \
  && npx playwright test --reporter=json \
  && npm run test:routes
```

- Backend: xUnit (207 tests) + `dotnet format --verify-no-changes` (whitespace
  + style; CI enforces it, fix with `dotnet format`).
- Frontend: unit specs (549 tests, `ng test`, vitest runner) + `ng build` +
  `npm run lint` (theme-script sync check, the What's new build
  `lifekit-whats-new --changelog ../CHANGELOG.md`, the `@lifekit-hq` design drift check
  `npm run drift` = `lifekit-chrome-check drift src public`, then Angular ESLint
  `--max-warnings 0`) + Playwright e2e (330 tests, headless, JSON reporter; `e2e/phone.spec.ts` holds the phone-contract checks at seven phone widths, 320 to 430, by 667 and 932 tall)
  + the route scan (`npm run test:routes`, lifekit-common's design judge + axe on every route).
- CI (`.github/workflows/ci.yml`) runs the same gates on every PR and on
  main — backend test + format check, frontend lint + test + build, and the
  `screens` job (screen check, route scan, pixel baselines) — no soft-fail. The
  Playwright behaviour suite is local-only and the pixel baselines are CI-only
  (see divergences; the step-by-step mapping is `docs/DEVCLAW.md`).

The gate installs Chromium itself via `npx playwright install chromium`; if
system libraries are also missing, use `--with-deps` (needs root) or an image
that already ships them — never libraries vendored into this repo.

A committed pre-commit hook mirrors the fast gates locally (backend format
check, frontend `ng lint`). One-time setup after clone:

```bash
git config core.hooksPath .githooks
```

## Layout

```
backend/
  Program.cs                # Composition root: static assets + contract endpoints, /healthz version
  Preferences/              # per-user appearance preferences (SQLite store + /api/me/preferences)
  Observability/            # JsonConsoleFormatter, ReadinessCheck (platform contract)
  LifekitDashboard.Tests/   # xUnit tests
frontend/                   # Angular app (src/app/<feature>/; links in src/app/links/links.ts; e2e/ holds Playwright tests)
  src/app/demo/             # the hosted demo's backend: invented showcase data + an interceptor that answers every read and refuses every write but the appearance save
  e2e/showcase/             # checks of the demo bundle and the renderer of docs/screens (own config, not in the verify gate)
docs/screens/               # the README's pictures, rendered from the demo (`npm run showcase:screens`)
deploy/                     # scoped VPS deploy script + compose file
docs/                       # durable docs (PLAN.md — destination and decisions)
specs/                      # speckit feature artifacts (spec.md, tasks.md per feature)
Dockerfile                  # 3-stage build: frontend → backend → runtime
docker-compose.yml
```

## Demo build and showcase

`npm run build:demo` (`ng build --configuration production,demo`, output `frontend/dist-demo/`) is the
production bundle with `src/main.demo.ts` as its entry: `createAppConfig({interceptors:
[demoInterceptor], whatsNewUrl: 'whats-new.json'})` answers every HttpClient `GET` from
`src/app/demo/showcase-fixture.ts` (invented data, relative to the clock of the request) and refuses
every other method with 403, except the appearance `PATCH`, which it echoes so a theme change shows no
false error. The push code and the release notes use `fetch`, not HttpClient: the notes come from a
path relative to the base href, and the push key is asked of the page's own origin, which has none, so
push stays off. `npm run test:showcase` checks the built demo at the root, `npm run build:demo:pages`
plus `npm run test:showcase:pages` check it under `/lifekit-dashboard/` as Pages serves it (the manifest
moves under the base and 404.html becomes the app: `scripts/demo-pages.mjs`).
`npm run showcase:screens` renders Now, Calls, a call, Pace and Overview at 1280x800 and 390x844, light
and dark, into `docs/screens/` on the pinned clock `SHOWCASE_NOW`, with no mask; rerun it after the
fixture or a page changes. `.github/workflows/pages.yml` publishes the demo to Pages only while the
repository is public (both jobs are skipped on a private one); Pages must be switched on (Source: GitHub
Actions) and the workflow dispatched once.

## Platform contract (guardrail 1)

Every product on the box meets lifekit-stack's platform contract
(`docs/platform-contract.md` there; `scripts/platform-contract.py` is the
checker and the label reference). This repo's side of it:

- **Declaration**: `lifekit.contract.*` labels on the service in
  `deploy/docker-compose.dashboard.yml` (and the dev `docker-compose.yml`):
  port 8080, health `/healthz`, ready `/readyz`, metrics `/metrics`, ingress
  `edge`, service `lifekit-dashboard`.
- **Endpoints**: `/healthz`, `/readyz` and `/metrics` answer anonymously so
  the box can probe them. Readiness (`Observability/ReadinessCheck.cs`) = SPA
  bundle present; the linked surfaces are deliberately not part of it, so one
  of them being down never turns a dashboard deploy red.
- **Metrics**: OpenTelemetry (ASP.NET Core + runtime instrumentation) with the
  Prometheus exporter, same stack as finance-sentry. The checker's `scraped`
  item needs a Prometheus job for `lifekit-dashboard:8080` in lifekit-stack's
  `compose/observability/prometheus/prometheus.yml` - that file, not this
  repo, decides whether the runtime gate passes `scraped`.
- **Logs**: `Observability/JsonConsoleFormatter.cs` is the only console
  formatter - one JSON object per stdout line with top-level `trace_id` /
  `span_id` from the current Activity (the built-in `AddJsonConsole` nests
  the trace id in `Scopes`, which the checker does not read).
  `Microsoft.AspNetCore.Hosting.Diagnostics` logs at Information so every
  request writes a traced start/finish pair; the checker's probe
  `traceparent` shows up as that request's `trace_id`.
- **Deploy** (`deploy/deploy-dashboard.sh`): runs the checker `--static` on
  the compose declaration before `up`, waits on `/readyz`, then runs the
  runtime check with `--project dashboard`. A missing checker fails the
  deploy on purpose (no `|| true`, no existence check). Override the path
  with `PLATFORM_CONTRACT`.

## Conventions (ecosystem-standard)

- **Branch**: `<type>/<issue#>-<slug>` (e.g. `feat/73-box-vitals`); create via
  `gh issue develop <n>`.
- **Commits / PR titles**: conventional commits — release-please parses them
  into the CHANGELOG. Scope = area: `feat(home): …`, `fix(backend): …`.
- **PR body**: what + why, plus a **Validation** section saying what was run.
- **Issues**: imperative title, no priority prefix — priority lives in the
  `P1`/`P2` label. P1 issues carry traceability → acceptance criteria → shape
  (N PRs, never time estimates); P2/P3 stay one-liners until promoted.
- **Milestones**: `M<n> — <outcome>`, named for the outcome, never a date.
- **Releases**: release-please maintains the release PR (version bump +
  CHANGELOG); the Weekly Release workflow merges it Mondays 08:00 UTC
  (`workflow_dispatch` = release now). The release PR is opened with
  `GITHUB_TOKEN`, so its own `pull_request` CI never runs; Weekly Release
  runs `ci.yml` on the PR head commit itself and merges only on green (the
  why, including the single-runner constraint, is in the
  `weekly-release.yml` header). Never merge a release PR by hand without
  that. Opening the PR needs the repo setting "Allow GitHub Actions to
  create and approve pull requests" ON (#103). The version lives in
  `.release-please-manifest.json` and is synced into `backend/Program.cs`
  (`/healthz`) and `frontend/package.json`.
- Main is protected in spirit: all changes land via squash-merged PR, CI
  green first.
- Only `README.md`, `AGENTS.md`, and the `CLAUDE.md` import (`@AGENTS.md`) belong at the
  repo root — durable docs go to `docs/`, specs to `specs/`.

## Gold-standard divergences

Audited against [REPO-STANDARD.md](https://github.com/lifekit-hq/.github/blob/main/REPO-STANDARD.md)
(issue #84). Where this repo deliberately differs:

- **Branch protection is in spirit, not enforced** — the free
  org plan, so GitHub-enforced protection rules are unavailable. The contract
  (all changes via PR, CI green before merge) is held by discipline + this
  file.
- **Deploys do NOT hang off release-created** — they hang off CI on main
  (captain's decision, 2026-12-06; see `deploy.yml`): a `workflow_run` on the CI
  workflow deploys the live VPS with that commit's SHA after a push to main whose
  CI passed (a red CI starts none). The manual `workflow_dispatch`, with a tag
  input, stays for rollback and redeploy. The Weekly Release therefore tags +
  updates the CHANGELOG but does not dispatch `deploy.yml`; its merge is a push
  to main and deploys like any other.
- **Every workflow runs on GitHub-hosted runners** — `ci.yml` runs on `runs-on: ubuntu-latest` only. The screens job is pinned to `ubuntu-latest`, because its pixel baselines are that image's renders. `deploy.yml` is removed with the dashboard's retirement.
- **The Playwright behaviour suite is not a CI gate** — it is part of the
  local/agent verify gate; CI's one browser job is `screens` (the screen check
  spec, the route scan and the pixel baselines, which only CI can run). CI
  gates = lint, format check, tests, build, the three screen gates.
- **Frontend style gate is ESLint only** — `@lifekit-hq/config`'s Prettier preset is
  wired (`prettier.config.mjs`, run `npx prettier --write "src/**/*.ts"`) but not a
  CI step; `ng lint` (the shared strict ESLint config) is the gate,
  `dotnet format` the backend one.
- **Pre-commit via `.githooks/` + `core.hooksPath`, not husky+lint-staged** —
  there is no root `package.json` (two-toolchain repo; the only
  `package.json` lives in `frontend/`), so the hook is a committed shell
  script instead.

## Environment variables

`ASPNETCORE_URLS` (and `TZ` in the deploy compose), plus optional
`FLEET_SUMMARY_PATH` (default `/var/lib/lifekit-fleet/home-summary.json`) and
`PUSH_DB_PATH` (default `/var/lib/lifekit-dashboard/push.db`), plus the
proposal box's `RELAY_DIR` (default `/run/lifekit/dashboard-relay`),
`RELAY_SSH_HOST` (default `host.docker.internal`) and `RELAY_SSH_USER` (needed
only when the relay directory has no `ssh_config`), plus `RELAY_EDGE_PROOF` (the secret the edge adds as
`X-Lifekit-Edge-Proof`; unset = the relay and `/api/me/*` endpoints refuse every call with 503); compose mounts
`${LIFEKIT_SECRETS_DIR:-/srv/lifekit-secrets}/dashboard-relay` there. Web push needs
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`mailto:` or
`https:`) from `/srv/dashboard/.env`; any of them unset = push off. The People
page needs `PEOPLE_SERVE_SECRET` (the people-serve shared secret; unset or empty = page off, and
`deploy-dashboard.sh` then does not join the external `lifekit-people` network, via the opt-in
`deploy/docker-compose.people.yml`) and takes an optional `PEOPLE_SERVE_URL` (default
`http://people-serve:8095`). Machine reads take `FLEET_AGENT_ISSUER` (Logto's tailnet `<IDENTITY_ENDPOINT>/oidc`; unset = every bearer is refused; the compose pass-through and, when it is set, the `identity-oidc` network join (`deploy/docker-compose.identity.yml`, added by `deploy-dashboard.sh`) are in the repo, the host value and the edge router are the activation step in `docs/MACHINE-ACCESS.md`), `FLEET_AGENT_AUDIENCE` (default `https://fleet.lifekit.internal/api`) and `FLEET_AGENT_JWKS_URL` (default `http://logto:3001/oidc/jwks`). No other upstream URLs.

The proposal box's relay key lives in `/srv/lifekit-secrets/dashboard-relay`
(mounted at `RELAY_DIR`). The container runs as uid 1654, so that directory
must be owned by 1654 with mode `0500`, and its files (`id_ed25519`,
`known_hosts`, `ssh_config` if present) mode `0400`; otherwise the box reports
"relay not configured" or the key is rejected. The host also needs the
lifekit-stack kit-relay installed (its forced command runs sender `dashboard`,
selecting the `dash-` request-id prefix, and takes `note <request id>`).

## API endpoints

The fleet publisher was retired (lifekit-stack PR #1156, 18 December). The `/api/fleet*` and `/api/reports/*` read routes in this table are retired and serve no data; the rows describe their contract as it was.

| Method | Path | Service | Notes |
|---|---|---|---|
| GET | `/healthz` | - | anonymous liveness `{ status, version }` |
| GET | `/readyz` | `ReadinessCheck` | anonymous readiness; 200 `{ status: "ready" }` or 503 `{ status, problems }` |
| GET | `/metrics` | OpenTelemetry Prometheus exporter | anonymous Prometheus text; scraped by the box Prometheus |
| GET | `/api/fleet` | `FleetSummary` | the publisher's `home-summary.json` passed through (path: `FLEET_SUMMARY_PATH`); 404 `{status:"missing"}` until published, 503 `{status:"unreadable"}` when malformed |
| GET | `/api/fleet/metrics?days=N` | `FleetMetrics` | the publisher's daily count rows (`metrics/daily.jsonl`, schema `fleet-metrics-daily.v1`, next to `home-summary.json`): the last row per `(date, home)` of the last N UTC days (default 30, cap 366), oldest first, as `{schema, days, rows}`; always 200 (a missing, unreadable or malformed file is an empty series, bad lines and unknown fields are skipped), `no-store` |
| GET | `/api/fleet/quota?days=N` | `FleetQuota` | the publisher's sanitised quota copy next to `home-summary.json`: `metrics/quota.jsonl` (hourly rows `{ts, slot, five_hour, seven_day, fable_week}`, each window `{percent_used, resets_at}`) and `metrics/quota-snapshot.json` (schema `fleet-quota-snapshot.v1`: the gauge's windows, `projected_exhausted_at`, `runway_status`, `limiting_window`), as `{schema:"fleet-quota.v1", status, now, days, history_stale, rows, snapshot}`; `days` default 8, cap 90, oldest first, one row per `(ts, slot)` (the later line wins). Every value is re-read into a fixed shape (window keys and the two status fields are an exact vocabulary: `five_hour`, `seven_day`, `model:fable`, `projected_exhaustion`; anything else is dropped), so an account key, email, plan or error text the publisher might add never reaches the page: slot numbers, percentages and times only. `status` is `empty` (nothing published), `stale` (history older than 3h or snapshot older than 20 min, the numbers still served) or `ok`; always 200 (a missing, unreadable or malformed part is empty, bad lines are skipped, a percentage outside 0-100 is null), `no-store` |
| GET | `/api/fleet/screens` | `FleetScreens` | the publisher's `screen-changes.json` (schema `fleet-screen-changes.v1`, next to `home-summary.json`; contract in `docs/SCREEN-CHANGES.md`): one item per open (or, for 7 days, merged) pull request that changes a screen baseline, as `{schema:"fleet-screens.v1", status:"ok"\|"empty", items}` (newest first, at most 20, each item `{id, home_id, repo, pr, title, url, ts, state:"open"\|"merged", merged_epoch, screens:[{name, status:"changed"\|"added"\|"removed", before, after}]}`), every value re-read into that fixed shape (slugs, one-line title, https link, PNG names; a screen lacking the images its status needs is skipped, an item with no screen dropped); always 200 (a missing, unreadable or malformed file is `empty`), `no-store`; sign-in gate only, no machine token |
| GET | `/api/fleet/screens/{id}/{file}` | `FleetScreens.ImagePath` | a before or after PNG the publisher copied to `screen-changes/<id>/<file>`, served only when the feed lists it for that item, as `image/png` + `nosniff`; 404 `{status:"missing"}` otherwise |
| GET | `/api/fleet/taken` | `FleetTaken` | the publisher's `taken-for-you.json` (schema `fleet-taken-feed.v1`, next to `home-summary.json`; lifekit-stack `scripts/fleet-publisher/README.md`, "Taken for you feed"): what the fleet did under a standing ruling instead of asking, as `{schema:"fleet-taken.v1", status:"ok"\|"empty", generated_epoch, items}` (newest first, at most 200, each item `{id, ts, ruling, subject, outcome, line, home_id}`), every value re-read into that fixed shape (a slug id, one-line text with a cut; the publisher's `class`, `actor` and anything else never reach the page; an item missing a field the line needs is skipped); always 200 (a missing, unreadable or malformed file is `empty` with a null `generated_epoch`), `no-store`; sign-in gate only, no machine token |
| GET | `/api/fleet/journal?days=N` | `FleetJournal` | the publisher's daily activity journal (`journal/activity.jsonl`, schema `fleet-activity-journal.v1`, next to `home-summary.json`) as `{schema:"fleet-journal.v1", status:"ok"\|"empty", days, retro}`: the last N UTC days (default 14, cap 60), oldest first, one row per date (the later line wins), every field re-read into a fixed shape, a value the publisher could not read (or of the wrong shape) is the string `"unavailable"`, never zero; `retro` is `{from, to, url}` for the newest `journal/retro/<from>_<to>.md` or null; always 200, `no-store` |
| GET | `/api/fleet/journal/retro/{name}.md` | `FleetJournal.RetroPath` | a retro board's markdown, `text/plain` + `nosniff`; the name must be `YYYY-MM-DD_YYYY-MM-DD`; 404 `{status:"missing"}` otherwise |
| GET | `/api/push/key` | `PushEndpoints` | 200 `{ publicKey }` (VAPID, base64url); 404 `{status:"disabled"}` when push is off (as are the two below) |
| POST | `/api/push/subscribe` | `SubscriptionStore` | a browser `PushSubscription` JSON; upsert by endpoint, 204; 400 `{status:"invalid", problem}` |
| POST | `/api/push/unsubscribe` | `SubscriptionStore` | `{ endpoint }`; 204 |
| GET | `/api/reports/{id}/report.md` | `FleetSummary.ReportPath` | a landed task's report copied by the publisher next to `home-summary.json` (`reports/<id>/report.md`), as `text/plain` + `nosniff`; id must be a slug; 404 `{status:"missing"}` otherwise |
| GET | `/api/me/preferences` | `PreferencesEndpoints` | the signed-in user's synced preferences in the shared shape `{appearance:{theme:"system"\|"light"\|"dark", seed?, intensity?}}` (never derived CSS), keyed by the lower-cased `X-Auth-Request-Email`; default `{appearance:{theme:"system"}}`; only through the edge (`EdgeGate`, as the relay: 401/403/503 `{status:"not-configured"}`); 503 `{status:"unavailable"}` when the SQLite file cannot be used |
| PATCH | `/api/me/preferences` | `PreferencesStore` | `{ appearance? }`; a present `appearance` replaces the stored one, an absent one is untouched; `seed` is `#rrggbb` (stored lower-case), `intensity` 0..1; 200 the new document; 400 `{status:"invalid", problem, errors}` |
| POST | `/api/relay/note` | `RelayEndpoints` | `{ kind: "task"\|"proposal", text }`; any other kind is 400 (answers, confirms, vetoes and reversals are not sent from here), as is an empty text or one over 32768 bytes, with a NUL or invalid UTF-8. Request id `dash-<UTC day>-<sha256(text)[:16]>`; the ssh command is `note <rid>`, with no home word, and the text goes on stdin. → ssh to kit-relay with the key in `RELAY_DIR` (`/run/lifekit/dashboard-relay`); only through the edge (`EdgeGate`: `X-Lifekit-Edge-Proof` + `X-Auth-Request-Email`; 401 without them, 403 when wrong, 503 `{status:"not-configured"}` with no `RELAY_EDGE_PROOF`); 200 `{status:"saved", id, outcome, announced}` (`announced:false` = saved but not woken, or relay exit 3; ssh exit 0 with no parseable outcome receipt is a 502 error, not saved); 400 invalid; 503 `{status:"try-later", problem}` on relay exit 75 (rate limit, inbox closed or off, or unconfirmed: the same text the same day is the same request id); 503 `{status:"not-configured"}` with no key; 502 `{status:"error", problem}` |
| GET, POST | `/api/people/rights`, `/api/people`, `/api/people/invite`, `/api/people/resend` | `PeopleEndpoints`, `PeopleClient` | a thin proxy to people-serve's `/v1/rights`, `/v1/people`, `/v1/people/invite` and `/v1/people/resend`: every call carries `X-People-Secret` (`PEOPLE_SERVE_SECRET`) and the gate's own `X-Auth-Request-Email`; a client-supplied email (body, query or header) is never forwarded, bodies are rebuilt from a whitelist (`email`, `rights`, plus `send` and `invite_url` on invite), 8 KiB cap (413), edge-gated like the relay. With no secret, an unset or non-http base URL, an unreachable service or a service answering 503 `not_configured`: `{status:"not-enabled"}` (200 on GET, 503 on POST), never a 5xx page error. The service's own `{ok:false,error:{code,message,output?}}` refusals (400, 403, 413, 500, 502, 503) pass through with their status; its 401 (a wrong shared secret) is a 502 `upstream_unauthorized`; a timeout is a 502 `timeout`. No revoke: the service does not serve one |

A request to `/api/fleet`, `/api/fleet/metrics` or `/api/fleet/quota` that carries an `Authorization` header is a machine call: it needs a valid `fleet-agent` token (ES384 signature from Logto's keys, issuer, audience, unexpired) holding scope `fleet:read`, else 401 (invalid, or machine access off) or 403 (no scope); without the header the endpoints behave as above.

Every other path is the page (`MapFallbackToFile("index.html")`).

## Key conventions (code)

- `TreatWarningsAsErrors=true` in the main project — all CS warnings must be
  resolved.
- Frontend classes follow lifekit-common 5.0: Tailwind's default spacing and type
  classes no longer generate (the preset sets `theme.spacing` and `theme.fontSize`), so use
  `p-cmn-4`, `gap-cmn-2`, `-mt-cmn-1`, `text-cmn-sm` / `text-cmn-lg`; the page wrapper is
  `cmn-page` and `lifekit/page-root` is a lint error. The library's `docs/MIGRATING-TO-5.md` owns the rest.

## Key behaviours

- **PWA and web push.** Angular's ngsw: the production `ng build` (`serviceWorker` in
  `angular.json`, `ngsw-config.json`) emits `ngsw-worker.js` and `ngsw.json`, and
  `provideLifekitServiceWorker({script: 'sw.js'})` (`@lifekit-hq/core/pwa`) in `app.config.ts` registers `public/sw.js`, which is
  `importScripts('./ngsw-worker.js', './push-sw.js')`. `push-sw.js` (`push` and
  `notificationclick`, unit-tested in `src/app/push-sw.spec.ts`) shows the backend's
  `{title, body, url, tag}`; ngsw's own push handler only fires for a `notification` key, so
  they do not double-fire. There is no `dataGroups`, so no `/api` or personal data is stored
  on the device, and `/api`, `/oauth2`, `/healthz`, `/readyz` and `/metrics` are negative
  `navigationUrls`. `AppUpdateService` (`@lifekit-hq/core/pwa`) drives the prompt update:
  `<lk-update-prompt>` Reload activates the downloaded version and reloads. ngsw has no
  `ng serve` worker (`enabled: !isDevMode()`), and fills its cache on the first request it
  handles, so a first visit is not offline-ready until the next load. The e2e config blocks
  service workers (ngsw would re-fetch `/api` past `page.route`); only the `service worker`
  describe turns them on.
  `PushToggleComponent` (`src/app/push/`, the Notifications section of Settings, off the Fleet
  page) drives `PushSubscriptionService` (`@lifekit-hq/core/pwa`) and talks to `/api/push/*`;
  where push cannot work (off on the server, unsupported, blocked) the row says so.
  The offline banner, update prompt and install hint (`<lk-offline-banner>`,
  `<lk-update-prompt>`, `<lk-install-hint>` from `@lifekit-hq/elements`,
  `CUSTOM_ELEMENTS_SCHEMA`) mount in the shell's `[cmnAppLayoutNotice]` slot (`app-shell.component.ts`).
- **Brand assets come from `@lifekit-hq/tokens`, not this repo.** `angular.json` copies
  `node_modules/@lifekit-hq/tokens/brand/dist/lk` to the site root (favicon.ico/svg,
  apple-touch-icon, `icon-192`/`icon-512`/`icon-maskable-512`.png) and loads its
  `fonts.css` (self-hosted IBM Plex Sans, `--font-sans`, and IBM Plex Mono). `index.html`, `manifest.webmanifest`
  and `public/push-sw.js` reference those root paths, so never add icons under
  `public/`; a rename upstream breaks them (the e2e manifest test catches it). The
  manifest colours and the `theme-color` metas are the surface tokens (light
  `#f2f3f8`, dark `#0e0f13`, the derived `seeds/lk.css` surface), not an accent; `index.html` ships them as the static
  fallback and `ThemeService` rewrites the metas to the live `--color-surface-bg`.
- **Theme.** The pre-paint script in `index.html` (between the `theme-init` markers) is
  generated from `@lifekit-hq/tokens` by `lifekit-theme-sync` (the tokens package's bin) -
  never edit it by hand; `npm run sync:theme` rewrites it after a tokens bump and `npm run lint`
  fails (`lifekit-theme-sync --check`) when it is out of sync. The page sets no CSP, so no script
  hash is pinned. `ThemeService` (`@lifekit-hq/ui`) owns the `cmn-theme` choice (light, dark or
  system, system following the OS live) and the `cmn-theme-seed` colour as the device cache,
  re-applied by the pre-paint script. Appearance is per user and synced: `provideAccountAppearance()`
  in `app.config.ts` (the library's `AppPreferencesStore` from `@lifekit-hq/core/preferences`)
  loads `GET /api/me/preferences` at start, applies it and PATCHes each change; the account
  document wins over the device cache, and a failed load (503 without the edge proof, local dev)
  leaves the device cache in charge. The design preset is per device (`cmn-preset`): Lifekit is the
  default (no `data-preset` on `<html>`), Carbon and Linear set `data-preset`; the presets ship in
  `@lifekit-hq/tokens` `theme.css`, so the app adds none. Appearance is set from Settings >
  Appearance (`<cmn-appearance-settings>`: Theme System/Light/Dark, Design Lifekit/Carbon/Linear
  and the seed colour picker, applied at once, no page Save) and the command
  palette's "Appearance: System / Light / Dark"; there is no top-bar light/dark toggle
  (`showThemeToggle` stays off). `seeds/lk.css` (loaded in `angular.json`) is the default lk
  palette.
  `angular.json` also loads `@lifekit-hq/tokens` `base.css` (global scrollbars, links, heading
  reset, button cursor, box-sizing), so `styles.scss` carries no such resets of its own. The
  Now (`/fleet`) and Calls pages wrap their content in `<cmn-async-state>` bound to `FleetStore`
  (`status`, `offline`, `lastSynced`, `reload()` for Retry); a failed load is an error, never empty.
- The shell (`src/app/shell/app-shell.component.ts`) wraps `cmn-app-layout` from
  `@lifekit-hq/ui` with the Now (`/fleet`) / Calls (`/decisions`) / Pace (`/pace`) routes, which
  with More are the phone's four tabs; Links is a sidebar and palette entry and a row of the More
  page (Runway retired into Pace). People is a sidebar, palette and More-page entry only while
  `/api/people/rights` answers something other than not-enabled (`PeopleAvailabilityService`, read
  once at start, hidden until then; the `/people` route itself stays, and says "People service not
  enabled" when opened directly). `/fleet/health` and `/runway` redirect to `/pace`. The Calls nav badge counts every open call, any day (`badgeCount` in `landing.model.ts`,
  `FleetStore.badge`). Settings (lazy) is not a nav
  item: it is the account menu's first item, the More page's account row and a palette page.
  `/more` (`src/app/shell/more-page.component.ts`, wrapping `cmn-more-page`; `moreRoute`,
  the version label from `CmnWhatsNewService`, whose tap opens What's new) is the phone's account surface, where the top-bar avatar is dropped
  (`accountOnPhone` 'more'); routes in `app.routes.ts`, unknown paths redirect to Now. The
  sidebar brand reads "Lifekit". The layout owns Cmd-K, the palette, the active route, the theme
  and the account menu; the shell passes only the nav items, brand, palette items and the
  account, and handles the `paletteAction` (New note, Reload), `avatarMenuSelect` (What's new)
  and `signOut` outputs; the layout raises `signOut` for every Sign out (the avatar menu, the
  palette, the More page and Settings).
- The account menu is the layout's built-in avatar menu (the layout has no slot for
  `<lk-account-menu>`): the library's gateway account (`provideGatewayAccount`, wired by
  `provideLifekitGate()` in `src/app/account/gate.ts`, read as `GATEWAY_ACCOUNT`) reads the sign-in
  gate's same-origin `/oauth2/userinfo`, and the shell turns it into the layout's account model
  (`layoutAccountFor`: an identity header, then Settings, What's new (`whatsNewMenuItem`, keyed
  `WHATS_NEW_MENU_ID`) and Sign out, keyed `ACCOUNT_SIGN_OUT_ID`); the account's place is a
  placeholder disc until that call answers (`GateSessionSettled`, set by `gateSettledInterceptor`
  in `gate.ts`: the library's account has no pending state); no session (local dev, 401, failed
  call) shows "Not signed in" and no Sign out. Settings is the
  library's `cmn-settings-page` (Account, About and Session from the library, Appearance and
  Notifications from the app). Sign out (`GATEWAY_ACCOUNT.signOut()` clears the preferences store,
  then) goes to `/oauth2/sign_out?rd=` Logto's end_session (`signOutUrl`, `ISSUER` and
  `GATE_CLIENT_ID` in `src/app/account/gate.ts`, the gate's Logto application)
  with `post_logout_redirect_uri` the page root, so the gate and Logto sessions
  both end.
- Links open in a new tab (`target="_blank"`, `rel="noopener noreferrer"`).
  The Control UI cannot be framed, and the page embeds nothing: the allowance card is drawn
  from `/api/fleet/quota`, not from Grafana (`GRAFANA` in `links.ts` is a link base only).
- The proposal box is the Note dialog (`src/app/note/`, opened from the Fleet
  top bar's Note action (route data) or the command palette): one text field with Task and Proposal buttons
  posting to `/api/relay/note`; it shows the receipt (saved, a replay of the same
  text the same UTC day, or why not). The backend runs `ssh` directly (no shell;
  the image installs `openssh-client`) against the host's kit-relay forced command
  with the box's own key.
- The Now page (`src/app/fleet/`, `/fleet`) is the landing over `/api/fleet` (polled every
  30s by the shared root `FleetStore`, which the Calls pages and the nav badge also
  read): first This week (`this-week.model.ts`, `this-week.component.ts`: the status page's
  `goal_outcomes`, one block per ranked goal in the publisher's order with its `landed_count`, a
  silent goal as 0, and its outcome lines linked to their `ref`; no list = one "has not published
  goal outcomes yet" line), then a fixed-height status strip (working, calls, and one dot per home with its state, never a
  count; the PC is a `remote` home whose published `state` shows unless it has been quiet past the stale limit
  by its `last_seen_epoch` or was never seen, which turns it off like any other home), one
  health line, then a main column in the living status page order (Freshness, Needs you, Now,
  Queue runway, Projects, Next, Delivered, Screen changes, Taken for you, Open items, Stalled, Parked collapsed, Queues, Scheduled, Intake, How it works) and from xl the
  overview template's 320px rail (the Pace card, `src/app/health/pace-rail.component.ts`: three fixed
  rows from the same daily metrics, then the allowance card). Queue runway (`queue-runway.model.ts`,
  `queue-runway.component.ts`) is the summary's `queue_runway` block (`fleet-queue-runway.v1`,
  lifekit-stack#963): the balance (C - W, merges to spare or items carried into next week), the
  clear-by date, the workable queue W against capacity C, and apart from them the host steps waiting;
  a null or missing value reads "unknown" with the publisher's reason, never 0, and a block computed
  more than 15 minutes ago says it is stale. Freshness, Projects, Next's count, ETA and top 10,
  Parked's owner groups, Intake and How it works come from the publisher's `status_page`
  (`fleet-status-page.v1`, lifekit-stack `scripts/fleet-publisher/README.md` "Status page
  sections"; `status-page.model.ts`, `status-sections.component.ts`): Freshness is one chip per
  home with valid or invalid, the invalidity reason in short words (`plainReason`: no task ids; the
  publisher's raw reason sits behind a tap on the chip and as its tooltip, one line per chip on a phone), and "stale" past 10 minutes;
  Projects ends with the "no project" group listing the open records without a repo; the queue ETA
  is the ready count (queued minus blocked) over the 7-day merged-PR rate. A null `status_page` or section shows that section's
  "Unavailable: ..." line with the status page's `errors`; Next and Parked then fall back to
  `queued[]` and the holds below. Needs you holds only calls and owed actions, one row each (verb chip, question, how long it has waited; the row opens the call's page), emergencies first. Next is `queued[]` (dated starts by day, then ready by
  `priority`, then waiting on another task); Delivered is newest first by `landed_at`. The feed
  fields the publisher has not added yet (`started_at`, `landed_at`, `priority`, `blocked_by_ids`,
  `ask` options) are optional: a missing one is a gap in the row, never an invented
  value. Diagnostics are one health line (offline, stale, incomplete summary,
  stuck tasks), never banners of the page's own (the state component's offline and
  failed-refresh banner aside); the publisher's raw `reason` is shown only behind a Freshness chip's tap; when the summary carries `homes[]`
  the incomplete clause names the home(s) that are unpublished or invalid. A summary that may miss
  items (`valid:false` or an incomplete home, `mayMissItems`) shows the strip's call count as `-`
  and the Calls pages' empty list as an error, never a derived 0 or "nothing"; a positive count
  still shows. Partial `contributions.complete:false` coverage alone only reaches the health line. A home invalid only with
  `invalidity.kind == "terminal_in_flight"` (finished work waiting on validation or merge, nothing
  missing) is complete (`onlyTerminalInFlight`); a home is off when unpublished or quiet past 15
  minutes (`STALE_AFTER_SECONDS`, matching the
  fleet-summary-stale alert's 900 s; the main home used to publish about every 7.6 minutes, before the publisher's retirement); any other
  invalid, fresh home keeps its working or idle dot with an "incomplete" mark. The summary may
  merge several homes: every item is `(home_id, id)`, never the id alone (a missing `home_id`
  is the single legacy home), and rows show their home as `main` (firstmate), `vps` (fm-vps) or `pc`. Captain-facing text carries no
  run ids, task kinds or status words (`plainTitle` in `fleet.model.ts`). Every
  `decisions_open` item is an ask (question = `ask.question`, else its `summary`); Parked is the holds plus the `queued[]` items held by age, a blocker or a non-captain reason (`hold_kind` set, no bucket; dated ones are in Next, a dated one with no `hold_until` stays here). `/decisions` lists
  the asks as the same rows and `/decisions/:home/:id` (`/decisions/:id` for a legacy item without a home;
  route params bound to the page's `home` and `id` inputs) shows one in the detail template's 720px
  column, or "not open any more", with a "See open calls" action. The ask card (`src/app/decisions/`), the body of that page, shows the
  question, the hold reason, how long it has waited, an Emergency tag, options (recommended
  first and marked, read-only) and an Open board button (a secondary button above the options, opening the board in a new tab with the full address as its title; the address is the structured `board_url` or `ask.link`, else the first http(s) address written in the call's text, a Lavish board first; addresses in the card's text are whole links (an address the publisher cut short with `…` or `...` is plain text, never a link, and a closing "Board <address>" clause in the reason is dropped while the button is there)). The page sends no answers: the card says to answer on the call's board, or where it was asked. Without
  an `ask`, the options are decoded from the fleet-policy call format in the item's `reason`
  (`rec=<id> opts: <id>=<label>; ...`, `decodeReason` in `fleet.model.ts`); with none decodable the
  call is an owed action, tagged "Needs your words". A row's verb chip is Emergency or Review.
- The Pace page (`/pace`, `src/app/health/`, `GET /api/fleet/metrics?days=36`, polled every 5 min)
  charts the daily fleet numbers: a tile per target (first-try pass above 60%, fix rounds per run
  under 0.8; each shows its rolling 7 days, last week, target, a trend line over the charted days and a
  one-word suggestion: tighten? / keep / adjust or act / fix measurement; a missed target is never
  "keep"). The weekly allowance has no target and no verdict: its tile shows used (latest reading),
  the forecast end-of-week use (`weekForecast` in `quota.model.ts`, 100 when it runs out) and what is
  then unused; with no quota reading the forecast and unused are "-". Charts start at the first day
  with data (at least 7 days, at most 30): the two target panels and the allowance panel (no band), then
  asks per day (a plain count, no target), median answer time (`ask_answer_hours_median`, the slowest
  home's per day; read beside the oldest open call's age from `FleetStore`), unused allowance at each
  weekly reset (`unusedAtResetOf` in `quota.model.ts`, from the quota feed's hourly rows, one bar per
  completed week per account slot), tokens per merged PR, stall task-hours, and one line for the newest
  day's peak workers with swap and memory (no chart). The daily allowance reading stays the last sample
  of the day from any account. A 7-day value is the sum of numerators over the
  sum of denominators across homes and days (`health.model.ts`), never a mean of daily ratios; an
  in-progress (`partial`) day is drawn hollow and never moves a 7-day value; a null reading is a gap,
  not a zero. The panels are one local `lkd-metric-chart` on `chart.js` with the `@lifekit-hq/charts-core`
  palette (the packaged chart elements draw no target lines or bands).
- The allowance card (`src/app/health/quota-card.component.ts`, `lkd-quota-card`, `size`
  `compact` on the Now rail under the Pace card, `full` at the top of Pace; `GET /api/fleet/quota?days=36`,
  polled every 5 min by `QuotaService`) is a weekly burn-down per readable account slot: the used share of the
  current week (window start = the reset minus 7 days), the even pace (a seventh a day), a dashed forecast from
  the newest sample to the run-out (the gauge's `projected_exhausted_at` when its seven-day numbers match that
  slot, else the same even extrapolation: used share over elapsed share), a marker at the reset, and at full
  size last week faded behind it and the five-hour window as a small bar. An account whose newest sample has no
  weekly reading is an "unreadable" row (compact folds them into one row), never a zero. The card keeps its
  blocks while loading and says "No allowance reading published yet.", "The readings are old...", or
  "Allowance unavailable right now." in one reserved note line; a failed refresh keeps the last reading.
  Times are Europe/London. The maths is `quota.model.ts`; the chart is the same `lkd-metric-chart`, extended with
  dashed and faint lines, per-point axis labels and tooltip titles, vertical markers and a `compact` size.
- The Control UI answers 200 for any path (SPA fallback), so a curl status
  does not prove a deep link exists: the `/agents`, `/sessions`, `/tasks`,
  `/automations` paths are checked against the route table in the running
  Control UI bundle (`agents-home`, `sessions`, `tasks`, `cron`).

## Known gotchas

- The version in `backend/Program.cs` (the `Version` const behind `/healthz`)
  and `frontend/package.json` is release-please-managed — never bump it by
  hand; it moves when the release PR merges.
- The platform contract checker accepts `/metrics` only when the content type
  starts with `text/plain; version=0.0.4` or `application/openmetrics-text`
  (its `PROM_TYPES`, a prefix match). The OpenTelemetry Prometheus exporter
  emits `text/plain; version=0.0.4; charset=utf-8` — keep it; a formatter
  that puts `charset` first would fail the gate.
- `/healthz` and `/readyz` must return a non-`text/html` body: the SPA
  fallback (`MapFallbackToFile`) answers 200 HTML to any unknown path, which
  the checker treats as a failed probe.

## Platform first

Use the framework's or platform's standard mechanism before writing a bespoke one, and name it in the PR.
Already in use here, do not reimplement:

- .NET: `TimeProvider` for time (`AddSingleton(TimeProvider.System)`); `BackgroundService` + `AddHostedService` + `PeriodicTimer` for loops (`FleetPushWatcher`); `IConfiguration` for env/settings; `ILogger<T>` with the `JsonConsoleFormatter`; OpenTelemetry + `MapPrometheusScrapingEndpoint` for metrics; `MapGroup` / minimal-API `Results` and DI parameter binding; `MapStaticAssets` (the publish manifest's gzip/brotli precompressed bundle) + `MapFallbackToFile` for the SPA, with `UseResponseCompression` for the fallback's HTML, the API JSON and the report text.
- Angular: standalone components, signals and zoneless change detection; `provideRouter` with lazy `loadComponent`; `HttpClient` (`provideHttpClient(withFetch())`) for requests; `inject()` for DI; `toSignal` for observables; `DomSanitizer` for trusted URLs; `CmnDialogService` from `@lifekit-hq/ui` for dialogs (the layout owns theme and the palette).
