# Lifekit Dashboard

**One screen for a personal AI fleet: what is running, what needs you, and how much quota is left.**

[![status](https://img.shields.io/badge/status-finished-brightgreen)](#status)
[![.NET](https://img.shields.io/badge/.NET-10-512bd4)](backend)
[![Angular](https://img.shields.io/badge/Angular-21-dd0031)](frontend)
[![tests](https://img.shields.io/badge/tests-xUnit%20%2B%20unit%20%2B%20Playwright-brightgreen)](#engineering)
[![PWA](https://img.shields.io/badge/PWA-installable-5a0fc8)](#design)

| Desktop, dark | Phone, light |
| :--- | :--- |
| <img src="docs/screens/now-desktop-dark.png" alt="The Now page on a desktop in dark: this week's landed work per project, a dot per machine, the calls that need you, what is running and the weekly allowance." width="640"> | <img src="docs/screens/now-phone-light.png" alt="The Now page on a phone in light, with the bottom tab bar." width="195"> |

Now, in dark on a desktop and in light on a phone. Every picture in this file is rendered from the
demo's invented data, not from a real fleet.

## What it did

A coding-agent fleet ran on three machines and asked its owner questions through one page. The
dashboard read what the fleet published and showed four things:

- **Now.** What each agent session was working on, per machine, what landed this week and what
  needed the owner, with a freshness chip per machine.
- **Calls.** Each open question from the agents, its options with the recommended one marked, how
  long it had waited, and the week's decision measures.
- **Pace.** A burn-down of the weekly Claude quota per account: the used share, an even pace and a
  forecast to the run-out.
- **Push.** An installed phone app got a notification when an emergency-marked item changed state:
  a batch went idle, a task blocked, a decision opened, or a task finished with a report.

| Now | Calls | A call | Pace |
| :--- | :--- | :--- | :--- |
| <img src="docs/screens/now-desktop-light.png" alt="The Now page on a desktop in light." width="240"> | <img src="docs/screens/calls-desktop-light.png" alt="The Calls page on a desktop in light: open questions and the week's decision measures." width="240"> | <img src="docs/screens/call-desktop-light.png" alt="One call on a desktop in light: the question, the options with the recommended one marked, and how long it has waited." width="240"> | <img src="docs/screens/pace-desktop-light.png" alt="The Pace page on a desktop in light: the weekly allowance burn-down per account and the daily fleet numbers." width="240"> |

## Design

- **Home and windows.** The dashboard is one home that links the tools it does not copy: the agent
  console, Grafana and the product pages. A link opens the tool in a new tab; no view of another
  tool is embedded (`frontend/src/app/links/links.ts`).
- **What needs you comes first.** The Now page has a Needs you section with the calls that wait
  on the owner, emergencies first, and a count of them in the navigation. The Calls page lists the
  same questions.
- **Phone first.** An installable PWA in light and dark. 11 screens are pinned at 390 and 1280
  pixels wide by 44 pixel baselines (`frontend/e2e/screens/`), and a phone contract check runs
  at seven phone widths from 320 to 430.
- **Read-only by design.** The page never answers a call. It shows the question and links to the
  board where it was asked, so the dashboard is never a second source of truth. Its writes are
  a note to the owner's inbox, push subscriptions, the owner's appearance settings and, on the
  People page, invitations.

| Now on a phone | Calls on a phone | A call on a phone | Pace on a phone |
| :--- | :--- | :--- | :--- |
| <img src="docs/screens/now-phone-dark.png" alt="The Now page on a phone in dark." width="170"> | <img src="docs/screens/calls-phone-dark.png" alt="The Calls page on a phone in dark." width="170"> | <img src="docs/screens/call-phone-dark.png" alt="One call on a phone in dark: the question and its options." width="170"> | <img src="docs/screens/pace-phone-dark.png" alt="The Pace page on a phone in dark." width="170"> |

All 20 renders, five pages at both widths in light and dark, are in [`docs/screens`](docs/screens).

## How it works

```mermaid
flowchart LR
    fleet["Agent fleet<br/>3 machines"] --> files["Summary files<br/>mounted read-only"]
    files --> api[".NET 10 API<br/>one container"]
    api --> pwa["Angular 21 PWA<br/>desktop and phone"]
    api --> watcher["Push watcher<br/>diffs every 30 s"]
    watcher --> push["Web push<br/>to the installed app"]
    pwa -- "note" --> api
    api -. "SSH forced command" .-> inbox["Owner's inbox"]
```

The fleet publisher that wrote the fleet's state as JSON files was retired on 18 December
(lifekit-stack PR #1156), so no new summaries arrive. The read routes that passed those files
through (the `/api/fleet*` routes and `/api/reports/*`) remain in the code as the record
of that design. They are retired and serve no data. The push watcher was built to compare each summary with the last one and push only
the emergency-marked changes: a batch going idle, a task blocked, a decision opened, or a task done
with a report. The container sits on the
owner's private network and was never exposed to the public internet. Sign-in is the edge
gate's job; the app keeps push subscriptions and each user's appearance settings.

## Engineering

- **.NET 10** minimal API and **Angular 21**, zoneless with signals, on a shared design system.
  One container serves both.
- **207** xUnit tests, **549** unit specs, **330** Playwright tests and **44** pixel baselines.
  Backend tests, the format check, lint, unit specs, the build and the screen checks gate every
  pull request; the Playwright behaviour suite runs in the local verify gate.
- **Platform contract.** `/healthz`, `/readyz` and `/metrics` answer anonymously, and the logs
  are one JSON object per line with a trace id.
- **Works when the quota runs out.** A note to the inbox goes over an SSH forced command with no
  model call.

## Try it

The dashboard in your browser, on invented data, with every action refused:
**<https://lifekit-hq.github.io/lifekit-dashboard/>**

To run it:

```bash
export NODE_AUTH_TOKEN=<a GitHub token that can read packages>   # @lifekit-hq/* packages
docker compose up --build    # http://127.0.0.1:18800
```

The same bundle as the hosted demo, from the source:

```bash
cd frontend && npm ci && npm run build:demo
```

Without a fleet publishing summary files the real build has nothing to show; the demo is how to
see it filled. `npm run showcase:screens` renders the pictures in `docs/screens` from it.

## How it was built

Coding agents wrote much of it under my direction. I set each goal and its definition of done,
and the verify gate and CI decided what merged. The agent workflow is in the repository:
[`.devclaw/`](.devclaw) and [`docs/DEVCLAW.md`](docs/DEVCLAW.md).

## Status

**Finished in December 2026.** The dashboard ran a fleet of coding agents across three machines
from May to December. Its views now live in the desktop app those agents moved to. This is the
finished version, and it is read-only. Single-user by design.

The notes that shaped it are in [`docs/PLAN.md`](docs/PLAN.md), the release history in
[`CHANGELOG.md`](CHANGELOG.md), and the working rules in [`AGENTS.md`](AGENTS.md).
