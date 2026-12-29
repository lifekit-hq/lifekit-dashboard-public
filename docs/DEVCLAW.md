# The DevClaw verify gate

`.devclaw/verify` is the one command that reproduces this repo's gates on a
developer machine or in a DevClaw session (DevClaw is the autonomous dev
harness: it opens a session on an issue, works on a `goal/<slug>-<issue#>`
branch and runs this script before handing the branch back). It is tracked
repo content, not scratch — `.gitignore` ignores `/.devclaw/*` and re-includes
the files that are content.

The script `cd`s to the repo root itself, so it can be run from anywhere, and
runs under `set -euo pipefail`: the first failing step fails the gate.

```bash
export NODE_AUTH_TOKEN=$(gh auth token)
.devclaw/verify
```

## What it runs

| # | Step | Command | CI counterpart (`.github/workflows/ci.yml`) |
|---|---|---|---|
| 1 | backend tests | `cd backend && dotnet test --verbosity minimal` | backend job, "Test (xUnit)" |
| 2 | backend format | `cd backend && dotnet format LifekitDashboard.sln --verify-no-changes` | backend job, "Format check" |
| 3 | frontend deps | `cd frontend && npm install --silent` | frontend job, `npm ci` |
| 4 | frontend build | `npm run build` | frontend job, "Build (ng build)" |
| 5 | frontend unit tests | `npm test` (`ng test --no-watch`, vitest runner) | frontend job, "Test (ng test, vitest runner)" |
| 6 | frontend lint | `npm run lint` (theme-script sync check, What's new build from the notes and `../CHANGELOG.md`, `@lifekit-hq` drift check, `ng lint --max-warnings 0`) | frontend job, "Lint (ng lint)" |
| 7 | browser e2e | `npx playwright install chromium && npx playwright test --reporter=json` | `screens` job, "Screen check" (that spec only) |
| 8 | route scan | `npm run test:routes` | `screens` job, "Route scan" |

The gate therefore covers every check CI gates except the pixel baselines
(below), plus the whole Playwright behaviour suite. Not command-for-command: step 3 installs with `npm install`
where CI uses `npm ci` (see below), and the frontend trio runs
build → test → lint where CI runs lint → test → build. Current suite sizes live
in AGENTS.md ("Mandatory gates"), not here.

Steps 7 and 8 are not standalone: each Playwright config serves `frontend/dist`
through `node e2e/serve-dist.mjs`, so they test the bundle step 4 produced.
Re-running only them after a source change tests the old build.

Step 8 runs the impeccable design judge, which launches a Chromium of its own.
A session host is a container whose kernel namespaces cannot carry Chromium's
sandbox, so the script points `IMPECCABLE_BROWSER` at
`.devclaw/chromium-no-sandbox` (the escape hatch lifekit-common's
`docs/ROUTE-SCAN.md` names) unless the variable is already exported. Only the
sandbox differs; CI needs none of it and sets neither variable. The judge is a
pinned release asset the fixture downloads into `~/.impeccable` on the first
run, so step 8 needs network access once.

### The one gate this script cannot run

The pixel baselines (`npm run test:screens`, lifekit-common
`docs/SCREEN-BASELINES.md`) compare every route at 390 and 1280, light and
dark, with a committed Linux image. The images are the renders of GitHub's
`ubuntu-latest` image and are only ever written there, by the **Update screen
baselines** workflow (`.github/workflows/update-screen-baselines.yml`, the
library's reusable one). A baseline rendered on any other machine is that
machine's anti-aliasing, so running the comparison on a session host would
diff the renderer, not the design, and nothing in a plain run may rewrite one
(`updateSnapshots: 'none'`). The `screens` CI job is where that gate lives; a
branch whose screens change on purpose gets its images by adding the
`update-baselines` label to its pull request (or pressing the workflow button
once the file is on main).

Two things the gate does not cover, because both need more than a checkout: the
production-parity `docker compose up --build` path and
`deploy/deploy-dashboard.sh` with lifekit-stack's platform-contract checker
(needs the box). No CI gate runs them either — `deploy.yml` does run the deploy
script, but only after a merge to main passes CI or on a manual dispatch.

### Prerequisites

- **`NODE_AUTH_TOKEN` must be exported** before running it. The
  `@lifekit-hq/*` packages come from GitHub Packages (`frontend/.npmrc` reads
  the variable), so step 3 fails to authenticate without it. The script
  deliberately does not mint the token — `export NODE_AUTH_TOKEN=$(gh auth
  token)` once per shell.
- .NET 10 SDK and Node 22 on `PATH`.
- Nothing else for the browser: step 7 installs Chromium itself. If the host is
  also missing the system libraries Chromium needs (step 8's judge needs them
  too), use
  `npx playwright install --with-deps chromium` (needs root) or an image that
  already ships them — never libraries vendored into this repo.

## What `DEVCLAW_DOCS_ONLY=1` skips

The DevClaw engine exports `DEVCLAW_DOCS_ONLY=1` when the branch's whole diff
is documentation. The only thing that changes is steps 7 and 8: the browser
e2e and the route scan are skipped and the script says so in its output.

Nothing else is skipped. Steps 1-6 run on a docs-only diff exactly as they do
on a code diff, because they are cheap and they catch a stray change the
docs-only detection got wrong. The variable is about the browser stack — the
slowest, heaviest part of the gate — not about trusting the diff.

- **It is not a way to shorten a code change's gate.** Setting it by hand on a
  diff that touches `backend/` or `frontend/src` means the only suite that
  exercises the running page never ran — and since CI runs only the screen
  gates, not the behaviour suite, nothing else will catch it.
- It is the engine's variable: unset locally, so a plain `.devclaw/verify` run
  includes the e2e.
- Whether a diff counts as documentation is the engine's call, not the
  script's.

## CI never calls this script

`.github/workflows/ci.yml` runs its own jobs (backend test + format check,
frontend lint + test + build, and the `screens` job's three screen gates) with
toolchains from `setup-dotnet` / `setup-node`. No workflow invokes
`.devclaw/verify`, and the Playwright *behaviour* suite is still only ever run
by this script or by a developer.

So the two gates check overlapping but not identical things, in both
directions:

- A green CI says nothing about the behaviour e2e.
- A green verify says nothing about the pixel baselines, which it cannot run.
- A green verify does not prove CI will be green. It runs against the
  **working tree**, including files not yet committed, while CI checks out the
  pushed commit — a file left out of `git add` passes verify and fails CI. And
  step 3 uses `npm install`, which resolves version ranges and can rewrite
  `frontend/package-lock.json`, where CI's `npm ci` refuses a lockfile out of
  sync with `package.json`.
- A CI failure that verify *should* have caught means the script is out of
  date: fix the script, not the CI check. If `ci.yml` gains, drops or changes
  a gate, `.devclaw/verify` and the table above are updated in the same PR.

## The other gates around it

- `.githooks/pre-commit` (enable once per clone with
  `git config core.hooksPath .githooks`) is the fast subset: backend format
  check when `backend/` files are staged, `ng lint` when `frontend/` files are.
- `.no-mistakes.yaml` pins `prepare`, `lint` and `test` for the no-mistakes
  ship pipeline, mirroring the backend and frontend CI jobs and omitting every
  Playwright suite (the behaviour e2e for the same reason CI does, the screen
  gates because they need CI's renderer). Its .NET half falls back to the
  `mcr.microsoft.com/dotnet/sdk:10.0` image when `dotnet` is not on `PATH`
  (its host has none), so that pipeline can need Docker where this gate never
  does.
