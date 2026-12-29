# Remove devclaw sandbox lore — Plan

## Decisions

- **Removal, not history rewrite**: the blob stays in history; a plain deletion
  commit satisfies the issue. Rewriting history on a repo with open PRs costs
  more than the 67 KB it reclaims.
- **Browser deps come from Playwright**: its own installer is the single
  documented mechanism — `npx playwright install chromium` for the browser
  binary, the `--with-deps` variant when the system libraries are missing too.
  Anything else (vendoring a `.so`, a container-specific `LD_LIBRARY_PATH`) is
  environment lore and does not belong in the repo.
- **Both gate copies edited**: `AGENTS.md` is the thin pointer, `CLAUDE.md`
  holds the full contract — they quote the same command, so both change or the
  pointer goes stale. This change is *about* those files (issue #100 names
  them), which is why editing them is in scope here.
- **`.gitignore` entry is the durable fix**: deleting `.claude/settings.local.json`
  alone would let the next Claude Code session re-commit it.
- **The installer is a gate step, not just prose**: a fresh clone has no browser
  binary, so the chain died on "Executable doesn't exist" while the install
  command sat in a note beside it. That gap is what made vendoring a `.so` look
  necessary in the first place; wiring `npx playwright install chromium` into
  the gate removes the incentive to re-add the lore. The bare form is used, not
  `--with-deps`, because the latter shells out to apt and needs root. Accepted
  cost: the gate now *provisions* as well as verifies, writing to the shared
  `~/.cache/ms-playwright`. Judged worth it — the alternative (a one-time setup
  note) is exactly the arrangement that failed and produced the vendored `.so`.
- **The provisioning note is one line in `AGENTS.md`/`CLAUDE.md`**: those files
  are a thin pointer and a contract, not a home for rationale — the reasoning
  above (cache behaviour, why not `--with-deps`) belongs here instead. The
  prohibition itself is not reasoning, so "never libraries vendored into this
  repo" stays in `CLAUDE.md`, the durable contract; `AGENTS.md` keeps the bare
  provisioning line and points at it.
- **Playwright stays out of CI**: the self-hosted runner has no browser stack;
  the existing divergence note in `CLAUDE.md` still holds. The suite is verified
  locally on this branch instead.

## Slice surface

| Slice | Files |
|-------|-------|
| US1 — remove sandbox workaround | `frontend/.pw-libs/` (delete), `AGENTS.md`, `CLAUDE.md`, `.gitignore`, `.claude/settings.local.json` (delete) |
