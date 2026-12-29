# Changelog

## 0.19.0 (2026-12-17)


### Features

* **relay:** retire answers, vetoes, reversals and replies from the dashboard (da8e2ab)

## 0.18.1 (2026-12-10)


### Bug Fixes

* **frontend:** fill What's new for 0.13.0 to 0.18.0 and build it from the changelog (#338) (dd264a9)

## 0.18.0 (2026-12-10)


### Features

* **decisions:** show a call's full text and its own link on the call card (#311) (bd40fd0)
* **decisions:** show the week's decision measures and the done-without-you register on Calls (#319) (83335bd)
* **fleet:** link the Grafana box dashboard, drop Capacity and the self-check line (#318) (95f2930)
* **fleet:** show the queue runway card on the fleet page (#316) (b91c9ea)
* **frontend:** move onto lifekit-common 6.0.0 with Lifekit as the default look and drop the local account, appearance and service worker wiring (#334) (553f9f2)
* **frontend:** show the publisher's daily self-check line on the fleet page (#309) (c1206ea)


### Bug Fixes

* **backend:** lift Microsoft.Bcl.Cryptography to 10.0.16 past GHSA-jhxf-6qff-p2jg (#336) (56bf206), closes #335
* **ci:** restore the full history before the baseline report (#327) (d920062), closes #325
* **decisions:** label Needs you and Calls rows without the question's addresses and report paths (#331) (ed70368), closes #321
* **fleet:** show Open items as - while an item source is unread (#285) (#307) (50098cc)
* **fleet:** show This week outcome lines as plain titles, the link in its own field (#329) (c6297b6)
* **fleet:** word every Freshness invalidity kind in short words, one line per chip on a phone (#324) (53914ff)
* **frontend:** drop the empty note line at the bottom of the Pace rail card (#328) (edf5437)
* **frontend:** name every Taken for you rule without its file path and every outcome in plain words (#297) (#323) (eed900a)
* **frontend:** start each e2e run's server on a free port of its own (#333) (73b192c), closes #332

## 0.17.0 (2026-12-06)


### Features

* **frontend:** show the queue system by stage on the fleet page (#302) (3bf0029)

## 0.16.0 (2026-11-28)


### Features

* **fleet:** list the publisher's open items and show unread sources as not read (#284) (553d6e6)
* **fleet:** show a read-only Scheduled group from the publisher's scheduled list (#281) (de8e103)
* **frontend:** act on the Pace stats review (#271) (825dac1)
* **frontend:** add Overview page with running, queued, waiting and done per domain (#273) (6a5a9ad)
* **frontend:** show Open board for calls with the address only in the full question, and on task rows (#276) (8857ffa)


### Bug Fixes

* **backend:** cap metric stream cardinality so test hosts stop retaining memory (#277) (19c0a0a)


### Documentation

* add CONTEXT.md domain glossary (#279) (a3cb62c)

## 0.15.0 (2026-11-22)


### Features

* **frontend:** show daily activity journal, retro board link and delivered-decision outcomes on the Now page (#268) (9b9ce80)
* **frontend:** show Taken for you by rule name and plain outcome, folding repeats per day (#252) (#266) (79df8c8)


### Bug Fixes

* **frontend:** name the in-flight numbers, drop "no cap set", and base the queue estimate on ready items (#267) (eaa964b)
* **frontend:** strip web addresses and report paths from captain-facing titles (#263) (5a3e734)


### Performance

* **backend:** compress API JSON and report text responses (#265) (f5b1de0)

## 0.14.1 (2026-11-19)


### Bug Fixes

* **frontend:** draw a fresh invalid home as working or idle with an incomplete mark (#256) (0cf849b)
* **frontend:** judge the allowance week in progress by its forecast, not its latest reading (#259) (0594ce4)
* **frontend:** never link a cut-short address on the ask card (#258) (60b1306)
* **frontend:** offer People in the nav only once the People service answers (#262) (41edf53)
* **frontend:** polish How it works links, Pace tile grid and Links page (#261) (3e90b83)
* **frontend:** word Freshness chip reasons in short words, raw reason behind a tap (#260) (beb3268)

## 0.14.0 (2026-11-17)


### Features

* **frontend:** hide a vetoed merged screen-change item on the device (#244) (7b69e7a)
* **frontend:** show merged screen-change items on the Now page (#241) (0cb1f46)
* **frontend:** show the publisher's stalled items per owner on the Now page (#239) (e742f35)
* **frontend:** use cmn-empty-state for the Now page's empty sections (#236) (ffffa6b)

## 0.13.0 (2026-11-16)


### Features

* **frontend:** add Apps, Ops and Identity links to the links page (#226) (5f855ea)
* **frontend:** adopt lifekit-common 5.0 (#224) (a07c34a)
* **frontend:** adopt pull to refresh on tab roots (#229) (b9ef101)
* **frontend:** adopt What's new from lifekit-common (#231) (c0670cf)
* **frontend:** replace generic loading bars with page-shaped skeletons (#233) (77eb297)
* **frontend:** swipe to reverse on Taken for you rows (#232) (cc570ad)


### Bug Fixes

* **frontend:** point Basket link at its tailnet-only :3310 address (#227) (7d21c96)


### Documentation

* **backend:** record the coverage-memos job in the infra catalog (#228) (f6c8bdb)

## 0.12.0 (2026-11-09)


### Features

* **backend:** accept the fleet-agent machine token on the fleet read endpoints (#219) (b23333e)
* **deploy:** pass the fleet-agent issuer through and join identity-oidc when it is set (#221) (d1712a0)
* **frontend:** add a Taken for you list on Now with a confirmed reverse tap (#223) (3f3405b)
* **frontend:** an Open board button and clickable addresses on decision cards (#215) (8bbadac)
* **frontend:** one-row calls, an Invite sheet and next steps in empty states (#210) (192e5fc)
* **frontend:** root every routed page on cmn-page and gate the screens in CI (#212) (0a56924)
* **frontend:** show screen-changing PRs on Now with before/after images and a one-tap veto (#222) (8aa1dce)


### Bug Fixes

* **frontend:** turn off the Monday policy (#198) (3e42656)


### Documentation

* **devclaw:** document the verify gate and its docs-only e2e skip (#206) (de67a16), closes #205
* rewrite the PLAN destination to the central-panel destination (#202) (#203) (2417ce3)

## 0.11.0 (2026-10-27)


### Features

* **frontend:** render the living status page on the landing (#194) (ebfb1d1)


### Bug Fixes

* **frontend:** label unpublished capacity and homes with no cap set on the status page (#196) (346baba)

## 0.10.1 (2026-10-23)


### Bug Fixes

* **frontend:** show "Nothing waiting on you" when only contribution coverage is partial (#191) (4ed2ac1)

## 0.10.0 (2026-10-22)


### Features

* **frontend:** adopt [@lifekit-hq](https://github.com/lifekit-hq) 4.0.0 and replace raw controls with library components (#187) (ba17773)
* **frontend:** show decoded call options with the recommended one preselected (#189) (36a3e27)


### Bug Fixes

* **frontend:** drop the retired devclaw links from the Links page (#185) (041e332)
* **frontend:** keep terminal_in_flight homes live and stale after 15 minutes (#182) (e475bc1)

## 0.9.0 (2026-10-17)


### Features

* **frontend:** adopt the lifekit-common 3.7 viewport standard and sweep phone sizes (#179) (52ed7e5)
* **frontend:** Now landing with Calls and Pace tabs (#177) (409a708)
* **frontend:** weekly allowance burn-down card on Pace, Runway retires into Pace (#180) (585f88f)
* **people:** People page to invite and resend through the people-serve proxy (#181) (a8d8609)


### Bug Fixes

* **health:** follow the Monday contract, trim charts and links, reframe as central panel (#176) (ee7f482)

## 0.8.0 (2026-10-15)


### Features

* fleet health page and GET /api/fleet/metrics (#171) (201076f)
* **frontend:** adopt the lifekit-common 3.4 phone contract (#174) (c83cbb1)
* **frontend:** adopt the phone contract (route chrome, async-state pages) (#166) (0f474a7)
* migrate to the lifekit app-shell standard with per-user appearance (#172) (d143020)
* **push:** send fleet pushes on Mondays only, except emergency holds (#175) (672a575)
* **relay:** answer and confirm fleet decisions from the dashboard (#173) (8aecd59)


### Bug Fixes

* **frontend:** include external holds in the Later list (#170) (6e51f4e)
* **frontend:** treat every open decision as an ask; build Later from queued holds (#169) (0afc625)

## 0.7.0 (2026-10-07)


### Features

* **frontend:** adopt [@lifekit-hq](https://github.com/lifekit-hq) 3.0.0 with the lk seed theme, Settings &gt; Appearance and the drift check (#163) (7d6ab6f)
* **frontend:** adopt lifekit Monogram favicon, PWA icons and self-hosted Inter (#147) (69e84d4)
* **frontend:** Cockpit fleet page and decision pages (#148) (2f61e16)
* **frontend:** import tokens base.css and show cmn-async-state while loading (#155) (0dd6cc9)
* **frontend:** move the PWA to Angular ngsw and @lifekit-hq/core/pwa (#149) (0385601)
* **frontend:** register a precache-only service worker and restore the push toggle on the Angular build (#146) (df83960)
* **frontend:** replace React with Angular 21 shell on @lifekit-hq/ui (#143) (a4e2158)
* **frontend:** show both fleet homes and route answers to the owning home (#152) (6f545a3)
* **frontend:** use the shared relative-time formatter from @lifekit-hq/core (#157) (7a2ccba)


### Bug Fixes

* **backend:** refuse relay notes that did not come through the edge (#159) (13f8fc4)
* **backend:** serve the frontend bundle gzip and brotli compressed (#153) (b81f3e3)
* **ci:** run the no-mistakes .NET pre-check in the SDK container (#156) (8178764)
* **deploy:** pass RELAY_EDGE_PROOF into the dashboard container (#162) (b476ab5)
* **frontend:** adopt the shared theme bootstrap from lifekit-common (#154) (fc273df)
* **frontend:** show an unknown Needs you count when the fleet summary is incomplete (#161) (b1f44d8)


### Refactoring

* **frontend:** move to lifekit-common 1.0.0 and the layout-owned palette and account menu (#151) (c55bb7f)


### Documentation

* add Platform first section to AGENTS.md (#145) (17a451a)
* one instruction file - merge CLAUDE.md into AGENTS.md (#158) (ad114c4)

## 0.6.0 (2026-10-05)


### Features

* **backend:** add proposal box that relays tasks and proposals to the fm-vps inbox (#140) (0957aff)
* **backend:** web push of fleet transitions from the dashboard PWA (#138) (8722813)
* **frontend:** add fleet view, open decisions and Grafana quota tile (#135) (b8a85bd)
* **frontend:** make the dashboard an installable PWA (#134) (364cf4c)
* **frontend:** replace state views with a static links page (#130) (e895d87)


### Bug Fixes

* **deploy:** retry runtime platform-contract check until first Prometheus scrape (#128) (71545b0)

## 0.5.0 (2026-09-29)


### Features

* **release:** wire release-please and weekly-release to lifekit-hq/.github@v1 (#126) (f41662f)


### Documentation


## 0.4.0 (2026-09-26)


### Features

* **frontend:** add Grafana embed frame, Box page, and Control UI tiles (#119) (b042262)
* **frontend:** make Home needs-you strip honest about feed errors and staleness (#121) (388e383)
* **home:** link needs-you goal count to devclaw console (#123) (10b72cf)


### Bug Fixes

* **backend:** retire the dashboard's own box-vitals card (#73) (#122) (bfbaa52)


### Documentation

* **inbox:** truth-up PLAN/spec against shipped PR #83, close two test gaps (#117) (428e166)

## 0.3.1 (2026-09-18)


### Bug Fixes

* **ci:** run CI on the release PR head before weekly-release merges it (#115) (9bae1fb)

## 0.3.0 (2026-09-18)


### Features

* Repo notes — observations handed back by previous devclaw runs… ([#74) (3189777)
* Repo notes — observations handed back by previous devclaw runs… ([#83) (6291d20)
* **activity,usage:** concurrent fetch + cache, full error list, config pricing (fb31ac7)
* **activity,usage:** concurrent fetch + cache, full error list, config… (827d944)
* Add frontend tests: set up Vitest and React Testing Library in… (#30) (53e6645)
* Add retry/stale-data UX to the frontend: when a polling request… (#25) (7ef9086)
* Add TODO markers for the path migration deferral: 1) In the… (#28) (6b86644)
* **backend:** conform the dashboard to the lifekit platform contract (#109) (583b4d4)
* **backend:** send devclaw bearer when DEVCLAW_TOKEN is set (#106) (e837dbb)
* Decisions inbox — approve/reject open PRs across ecosystem (#42) (524c723)
* **deploy:** dashboard builds + ships its own image; own compose project (#67) (2d21b1b)
* **devclaw:** treat devclaw as black-box; /node.json for goals, /usage.json for totals (#64) (7d46480), closes #63
* Document missing env vars: add LIFEKIT_OWNED_REPOS and… (#27) (417d21b)
* **home:** add devclaw ops widgets (cycles + goals) to Home page (#53) (4d7441b)
* **home:** read box vitals from Prometheus instead of local /proc (#105) (3355e3a)
* **home:** surface feed errors, lastAt time, remove redundant filter; relative quota time on Usage (#56) (c2bae87)
* In the backend RunsService, the event list is currently capped at… (#29) (1d89718)
* **infra:** denser, scannable Infrastructure page (#90) (88adfcf)
* **infra:** infrastructure catalog page — ecosystem inventory with live health probes (#87) (#88) (f7d7536)
* **infra:** scope-per-project catalog + full-width no-scroll masonry (#93) (#94) (1ae3ed7)
* **layout:** wide-monitor grids for Home and Problems (#96) (#97) (3b741ca)
* **nav:** add Finance Sentry + Grafana external links to sidebar (#52) (887ca62)
* **prs:** add GET /api/prs/{owner}/{repo}/{number} PR detail endpoint (#47) (f3e706f)
* **prs:** add optional ?repo= filter to GET /api/prs (#48) (d88cbd4)
* **prs:** wire LIFEKIT_OWNED_REPOS env-var override into PrsService (#46) (bef527e)
* UI/UX redesign: replace the out-of-the-box shadcn defaults with a… (#31) (be82324)
* **usage:** add AI Usage page and GET /api/usage endpoint (#54) (e917c38)
* **usage:** add caching, concurrent fetches, per-direction pricing, days trend (#55) (061bf31)
* **usage:** remove AI Usage surface from dashboard (#81) (664f0c7)


### Bug Fixes

* **dashboard:** return 503 on read-only proposal mutations instead of exception storm (#7) (f9d9ba8)
* **deploy,prs,ecosystem:** wire devclaw network, GitHub token, and lifekit-hq repos (#79) (95aec8a), closes #77
* **deploy:** log in to ghcr unconditionally — tag/rollback deploys pull a private package (#68) (14438fc)
* **deploy:** self-heal workspace ownership before checkout (#92) (#95) (7b0b05b)
* **deploy:** use per-run DOCKER_CONFIG and always log out of ghcr.io (#108) (6d3005d)
* **docker:** target main project in dotnet publish to avoid Tests restore failure (7f952f2)
* **ecosystem:** fall back to default URL when DEVCLAW_BASE_URL is blank (#44) (2de8983)
* **feed:** surface prs errors on Home; fix stale subprocess label (751b558), closes #65 #62
* **feed:** surface prs errors on Home; fix stale subprocess label (#65) (3ce9742)
* Fix Crons API inconsistency: the Crons endpoint returns a raw… (#24) (add7d1a)
* Fix SpecYaml block scalar parsing in the backend: YAML keys with… (#26) (c554365)
* **infra:** probe via reachable endpoints — tailnet URLs, not host-gateway (#89) (51c4066)
* **prs,home,usage:** complete gh→REST migration + goals-feed error surfacing (#62, #65) (#70) (91886c3)
* **prs:** replace gh subprocess calls with GitHub REST API via HttpClient (d000a00), closes #62
* **tests:** add missing Microsoft.AspNetCore.Hosting using so tests compile (c09bee5)
* **tests:** add missing Microsoft.AspNetCore.Hosting using so tests compile (530e95c)
* **vitals:** read box vitals locally — devclaw never served /vitals.json (#91) (d8963ff)


### Refactoring

* purge stale surface, add Ecosystem Home + external nav (#40) (e4027f3)


### Documentation

* **agents:** record PrsService sort contract (#45) (28ae29a)
* devclaw work-item issue template (spec 024 — the issue is the contract) (#85) (054cdca)
* **repo:** cut the browser-provisioning note to one line (#101) (d1dfd91), closes #100
* **specs:** add speckit artifacts for #75 honest-card follow-ups (#99) (bd82526)
* sync README with read-only + 503 mutation behaviour (#8) (2b85e01)
