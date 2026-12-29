# Remove devclaw sandbox lore — Design Spec

**Issue**: #100
**Branch**: goal/lkd-100-remove-sandbox-lore-2026-09-03

## Goal

A devclaw worker whose sandbox lacked `libxfixes3` could not launch Chromium, so
it committed the missing system library into the repo (`frontend/.pw-libs/`) and
baked `LD_LIBRARY_PATH=.pw-libs` into the documented verify gate. The same run
also committed a personal Claude Code settings file. None of these are artifacts
of this application; remove them and let Playwright provide its own browser
dependencies.

## Stories

### US1 — Repo carries no sandbox workaround

**As** the sole developer,
**I want** the repo to contain no vendored system library, no `LD_LIBRARY_PATH`
in the verify gate, and no personal editor settings,
**So that** verification is reproducible from the toolchain alone and a fresh
clone contains only application code.

**Acceptance criteria**:
- `frontend/.pw-libs/` (the `libXfixes.so.3` symlink and the 67,640-byte
  `libXfixes.so.3.1.0` ELF) is deleted from the tree; history is not rewritten.
- The verify gate in `AGENTS.md` and `CLAUDE.md` ends with
  `npx playwright test --reporter=json` — no `LD_LIBRARY_PATH` prefix.
- Both files state, in one line, that the browser comes from
  `npx playwright install chromium` and its system libraries from the
  `--with-deps` variant or an image that ships them; `CLAUDE.md`, the durable
  contract, also rules out vendoring a library into this repo. Any further
  reasoning lives in `plan.md`, not in the gate prose.
- The gate itself runs `npx playwright install chromium`, so a fresh clone with
  no browser cache passes without anyone re-vendoring a library.
- `.claude/settings.local.json` is deleted and `.gitignore` ignores it, so it
  cannot be re-committed.
- The Playwright e2e suite passes with the un-prefixed command.

**Files touched**: `frontend/.pw-libs/` (deleted), `AGENTS.md`, `CLAUDE.md`
(gate command + browser-provisioning note), `.gitignore`,
`.claude/settings.local.json` (deleted).

## Out of scope

- Rewriting git history to purge the blob — a plain removal commit is enough
  (stated in the issue).
- Adding Playwright to CI. The CI runner has no browser stack; Playwright
  remains a local/agent gate, a divergence already documented in `CLAUDE.md`.
  The issue's "suite passes on the branch's CI" clause was settled by the owner
  on 2026-09-06: accept the gap and close. The suite is proven locally instead.
