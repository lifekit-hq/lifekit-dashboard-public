# How work is planned, built and shipped here

The manifest for this repository. Correct it in place when a change makes it
wrong; never append session history to it.

## Planning

No planning harness to install and none to add: **the GitHub issue is the
contract** (`.github/ISSUE_TEMPLATE/devclaw-work.md` — What / Acceptance / Out
of scope / Invariants / Established; the done-gate judges the Acceptance
words). Issues are tracked with `gh`; priority lives in the `P1`/`P2` label,
never in the title.

Where durable plan material lives:

- `docs/PLAN.md` — the destination and the decisions behind it. owner-curated:
  propose changes, do not rewrite it as a side effect of a feature.
- `specs/<issue#>-<slug>/` — speckit artifacts (`spec.md` and `tasks.md`, plus
  `plan.md` where it helps) for a feature big enough to need them; the older
  `specs/inbox-redesign/` predates the naming. Small changes do not get a spec.
- The PR description — what + why, plus a **Validation** section naming what
  was run. A load-bearing choice (a stack, a schema, an API shape) is recorded
  there with a one-line why, and in `docs/` or `specs/` if it outlives the PR.
- `AGENTS.md` — the thin pointer to commands, layout and behaviours. Correct a
  line the shipped change made wrong; never append notes to it. A DevClaw
  session is the exception: the harness holds AGENTS.md off-limits unless the
  ticket names it, so a session that makes a line stale says so in the PR body
  instead of editing it.

One coherent reviewable increment per session; if the work grows past that,
stop at the finished slice and propose the split.

## Build / test / verify

`.devclaw/verify` is the gate — every check CI gates except the pixel
baselines, plus the Playwright behaviour suite and the route scan (not
command-for-command; see the doc below).
`export NODE_AUTH_TOKEN=$(gh auth token)` first. What it runs, what
`DEVCLAW_DOCS_ONLY=1` skips (only the browser steps) and why CI never calls it:
**`docs/DEVCLAW.md`**.

It cannot run three things, each of which needs more than a checkout: the pixel
baselines (`npm run test:screens` — the images are ubuntu-latest renders,
written only by the **Update screen baselines** workflow), the
production-parity `docker compose up --build` path (no Docker on the session
host) and `deploy/deploy-dashboard.sh` with lifekit-stack's platform-contract
checker (needs the box). Only the first is a CI gate (`ci.yml`'s `screens`
job); `deploy.yml` runs the deploy script after CI passes on main, or on a manual dispatch.

## Conventions

- **Branch**: `<type>/<issue#>-<slug>` by hand (`gh issue develop <n>`);
  DevClaw names its own goal branches `goal/<slug>-<issue#>` and that is fine.
- **Commits / PR titles**: conventional commits — release-please parses them
  into the CHANGELOG. Scope is an area (`fix(backend):`, `feat(frontend):`),
  never a bare issue number. A commit resolving a tracked issue adds
  `Fixes #<n>` so the PR closes it (harness convention; the squash merge itself
  only carries the `(#PR)` suffix).
- **Shipping**: squash-merged PR with CI green; never push or open the PR by
  hand — hand the branch to the no-mistakes pipeline. Main is protected in
  spirit only (free org plan).
- **Never bump by hand**: the version in `backend/Program.cs` and
  `frontend/package.json` is release-please-managed.
  and the `CLAUDE.md` import (plus the release-please-managed `CHANGELOG.md`);
  durable docs go to `docs/`, specs to `specs/`. Never create a root
  `PLAN.md`. (Build and tooling files at the root are a different matter.)

## Learned constraints

CONSTRAINT: a screen baseline is only valid from GitHub's `ubuntu-latest`
renderer — rendering the 36 screens on the session host succeeds but produces
that machine's anti-aliasing, so the images are written only by
`.github/workflows/update-screen-baselines.yml` (the `update-baselines` label or
the Actions button) and never committed from a session. The label fires on the
`labeled` event, so a second render on the same pull request needs the label
removed and added again; a session that changes a page's layout or a baseline
mask therefore leaves the baselines step red until that happens, and says so.
CONSTRAINT: the route scan's impeccable judge dies with "No usable sandbox!" on
the session host; `.devclaw/verify` points `IMPECCABLE_BROWSER` at
`.devclaw/chromium-no-sandbox` unless the variable is already exported, and CI
needs neither.
CONSTRAINT: `cmn-page kind="overview"`'s `cmnPageRail` is a 320px column beside
the WHOLE page body, so on a page of several screens the design judge raises
exactly one `first-viewport-column-overflow` at 1280 whatever the data volume
(measured at 608%, 319% and 293% of the viewport against a 72% rail) and none at
390, where the rail stacks. The finding is on the template's own columns `div`,
so it is the library's shape to fix (lifekit-common#292): the Now page keeps the
rail and `e2e/routes/routes.spec.ts` carries the one named route-scan exception
for it, to be deleted with the release that closes #292.
