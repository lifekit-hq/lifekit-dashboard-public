# Screen changes: the pull feed

> Retired: the fleet publisher that wrote this feed was retired in lifekit-stack PR #1156 (18 December). The text below is the design. `GET /api/fleet/screens` serves no new items.

Issue [#208](https://github.com/lifekit-hq/lifekit-dashboard/issues/208): a pull request that changes a
screen-baseline image (any app, `*-linux.png`, lifekit-common `docs/SCREEN-BASELINES.md`) shows up on
the Now page with the screens before and after. It follows the fleet rulings
(`system/fleet-decisions`): a visual change merges and the owner looks when he next uses the app; nothing pushes to his phone (Reaching the owner point 2, zero
notifications except incidents).

## What is where

| Part | Lives in | State |
| --- | --- | --- |
| Before and after images in a PR comment | lifekit-common `baseline-report` action, called by each app's CI | exists |
| The feed file `screen-changes.json` and its images | lifekit-stack `scripts/fleet-publisher` | built (lifekit-stack PRs 532 and 555); this page is its contract |
| `GET /api/fleet/screens`, the image route, the Now page section | this repo | built |

The dashboard makes no upstream call of its own, so it cannot read GitHub: the publisher is the one
that sees the pull requests and copies what the page needs next to `home-summary.json`.

## The feed the publisher writes

`screen-changes.json` beside `home-summary.json` (`FLEET_SUMMARY_PATH`'s directory), written
atomically and world-readable like the other files:

```json
{
  "schema": "fleet-screen-changes.v1",
  "generated_epoch": 1800000000,
  "items": [
    {
      "id": "lifekit-dashboard-212",
      "home_id": "fm-vps",
      "repo": "lifekit-dashboard",
      "pr": 212,
      "title": "Root every routed page on cmn-page",
      "url": "https://github.com/lifekit-hq/lifekit-dashboard/pull/212",
      "ts": 1799999000,
      "state": "open",
      "screens": [
        {"name": "fleet-phone-light", "status": "changed",
         "before": "before-fleet-phone-light.png", "after": "after-fleet-phone-light.png"},
        {"name": "pace-desktop-dark", "status": "added", "before": null,
         "after": "after-pace-desktop-dark.png"}
      ]
    }
  ]
}
```

- **One item per open (or recently merged) pull request whose diff adds, changes or removes a baseline image.** A pull
  request with no baseline change is not an item. An item leaves the file when its pull request is
  closed, or 7 days after it merged; a merged one carries `"state": "merged"` and `merged_epoch`
  (epoch seconds), an open one `"state": "open"` (a missing state reads as open). The card says
  "merged <age> ago". `ts` is when it was opened or last pushed (epoch seconds).
- **`id`** is a slug (`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`), unique per `home_id`, stable across runs.
  **`home_id`** is the home that owns the work (`fm-vps` or `firstmate`).
- **`screens[]`** is the baseline images the pull request touches, at most 40 (more are dropped), named
  as the baseline without `-<project>-linux.png` (`fleet-phone-light`). `status` is `changed` (both
  images), `added` (`after` only) or `removed` (`before` only); a screen without the images its status
  needs is skipped, and an item left with no screen is dropped.
- **Images** are copied PNGs at `screen-changes/<id>/<file>` beside the feed, the file names exactly as
  listed (`[A-Za-z0-9][A-Za-z0-9._-]{0,127}.png`). Before is the base commit's image, after is the head's;
  the baseline-report action's `base` and `head` are the two commits. The dashboard serves an image
  only when the feed lists it for that item.
- **No personal data.** Titles are one line (cut at 160), nothing else free-form is published; the
  dashboard re-reads every value into this fixed shape, so a field added later never reaches the page.

## What the dashboard does with it

- `GET /api/fleet/screens` returns `{schema: "fleet-screens.v1", status: "ok" | "empty", items}`, newest
  first, at most 20; `no-store`, always 200 (a missing, unreadable or malformed file is `empty`).
  `GET /api/fleet/screens/{id}/{file}` returns a listed image as `image/png` + `nosniff`, else 404.
  Both are behind the sign-in gate like the page; neither accepts the fleet-agent machine token.
- The Now page shows a **Screen changes** section after Delivered, one card per item: the pull request
  (a link), its home, screen count and age ("merged <age> ago" for a merged one), and each screen before beside after (two screens, then
  "Show all"). With no item the section is not drawn; a failed read says "Screen changes unavailable
  right now." and never reads as "nothing".
- It is a **pull item**: the section is read when the owner looks. It adds nothing to the Calls badge
  and the push watcher (`FleetWatch`) reads `home-summary.json` only, so no push is sent for it.

## No actions

The section is read-only. The one-tap veto it used to offer is retired with the relay's `veto` note;
reverting a change is asked for where the fleet takes its instructions.

## Done-when, clause by clause

- *A baseline-changing PR produces a feed item with the images* (the one-tap veto the issue also asked for is retired):
  the dashboard half is built and tested here (backend `FleetScreensTests`, frontend specs, e2e); the
  producing half is the publisher change above (lifekit-stack PRs 532 and 555).
- *A PR without baseline changes produces none*: the dashboard drops an item with no usable screen;
  the publisher emits an item only for a baseline diff.
- *The feed stays within zero notifications except incidents*: no push path reads this feed, no badge
  counts it, and the section is absent when empty.
