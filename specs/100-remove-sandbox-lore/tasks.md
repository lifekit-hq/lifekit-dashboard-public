# Remove devclaw sandbox lore — Tasks

## US1 — Repo carries no sandbox workaround
- [x] Delete `frontend/.pw-libs/` (`libXfixes.so.3` symlink + `libXfixes.so.3.1.0`)
- [x] Drop `LD_LIBRARY_PATH=.pw-libs` from the verify gate in `AGENTS.md` and `CLAUDE.md`
- [x] State that the browser comes from `npx playwright install chromium` and its
      system libraries from the `--with-deps` variant (or an image that ships them)
- [x] Delete `.claude/settings.local.json` and add it to `.gitignore`
- [x] Run the full verify gate, Playwright included, with the un-prefixed command
- [x] Make `npx playwright install chromium` a gate step so a fresh clone has a
      browser without anyone re-vendoring one
- [x] Cut the browser-provisioning note to one line in `AGENTS.md` and
      `CLAUDE.md`; its reasoning moves to `plan.md`
