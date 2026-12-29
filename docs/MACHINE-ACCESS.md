# Machine access: the fleet-agent identity (issue #217)

The fleet's routine reads of the dashboard use one narrow Logto identity, `fleet-agent`
(lifekit-stack `docs/runbook.md` "Fleet identity (fleet-agent)", `scripts/identity/fleet-agent.sh`),
instead of a signed-in browser session. The owner's decision of 2026-11-08 ("Agree, thats good")
is the authority. The identity can do exactly what its scopes say; for this app that is `fleet:read`.

## What a machine may read

`GET` of these three paths, nothing else. The fleet publisher behind them was retired (lifekit-stack PR #1156, 18 December), so they are retired and serve no data:

| Path | What |
|---|---|
| `/api/fleet` | the publisher's home summary |
| `/api/fleet/metrics?days=N` | the daily fleet counts |
| `/api/fleet/quota?days=N` | the sanitised allowance readings |

Everything else (People, the relay note, preferences, push, reports, the page) has no
machine route: the edge does not forward a bearer there, and those endpoints would not take one
(they need the edge proof and the signed-in email).

## How a call is checked

Two places, each doing its own part:

1. **The edge** (lifekit-stack `compose/edge/traefik/dynamic.yml`). A router `dashboard-machine`
   matches `GET` on exactly the three paths when an `Authorization: Bearer ...` header is present,
   skips the sign-in check, strips `X-Lifekit-Edge-Proof` and `X-Auth-Request-Email` and forwards
   the request to the dashboard. It checks nothing about the token. Anything else, including a
   request without a bearer, stays on the existing `dashboard` router and the sign-in check,
   unchanged. The rule to add (the same shape as `devclaw-machine`):

   ```yaml
   dashboard-machine:
     entryPoints: [dashboard]
     rule: >-
       Method(`GET`) && HeaderRegexp(`Authorization`, `^Bearer .+`) &&
       (Path(`/api/fleet`) || Path(`/api/fleet/metrics`) || Path(`/api/fleet/quota`))
     priority: 50
     middlewares: [dashboard-machine-headers]
     service: dashboard
   # middlewares:
   dashboard-machine-headers:
     headers:
       customRequestHeaders:
         X-Lifekit-Edge-Proof: ""
         X-Auth-Request-Email: ""
   ```

2. **The dashboard** (`backend/Machine/FleetAgent.cs`, the standard ASP.NET Core JWT bearer handler
   on a named scheme, an endpoint filter on the three endpoints). A request WITH an `Authorization`
   header must carry a token that passes all of:
   - signed with a key in Logto's JWKS (`FLEET_AGENT_JWKS_URL`, default `http://logto:3001/oidc/jwks`;
     algorithm ES384 only, so `none` and HMAC tokens fail), keys cached 10 minutes and re-read at most
     every 30 seconds on an unknown `kid`; a failed read keeps the last good keys, and with none ever
   read every bearer is refused (401, never a 500);
   - issuer equal to `FLEET_AGENT_ISSUER` (Logto's tailnet `<IDENTITY_ENDPOINT>/oidc`);
   - audience equal to `FLEET_AGENT_AUDIENCE` (default `https://fleet.lifekit.internal/api`);
   - not expired (30 s skew);
   - a `scope` claim containing `fleet:read`.

   Failure is a `401` (missing, malformed, expired, wrong issuer, audience or key, or
   `FLEET_AGENT_ISSUER` unset) or a `403` (a valid token without `fleet:read`). A bad token is never
   read as "no token". A request without an `Authorization` header is the signed-in path and behaves
   as before.

`FLEET_AGENT_ISSUER` is the switch: unset (the state this code ships in), every bearer is refused
and nothing running changes. The settings are read from the container environment:
`FLEET_AGENT_ISSUER`, `FLEET_AGENT_AUDIENCE`, `FLEET_AGENT_JWKS_URL`.

## Activation (a separate step; it recreates the dashboard container)

The fleet routes this activates are retired and serve no data: the publisher behind them was retired (lifekit-stack PR #1156, 18 December). The steps stay as the record of the design.

Merging this code activates nothing. Turning it on needs, in order:

1. **Edge router** in lifekit-stack (`dashboard-machine`, the snippet above), deployed with the edge.
2. **Issuer setting:** set `FLEET_AGENT_ISSUER` (Logto's tailnet `<IDENTITY_ENDPOINT>/oidc`, the same value
   as the edge's `OAUTH2_PROXY_OIDC_ISSUER_URL`; not a secret) in `/srv/dashboard/.env`.
   `deploy/docker-compose.dashboard.yml` passes it, `FLEET_AGENT_AUDIENCE` and `FLEET_AGENT_JWKS_URL`
   through to the container; audience and key URL take the defaults
   (`https://fleet.lifekit.internal/api`, `http://logto:3001/oidc/jwks`) while empty. This host edit is
   made outside the repo.
3. **Identity network:** with a non-empty issuer, `deploy/deploy-dashboard.sh` adds
   `deploy/docker-compose.identity.yml`, which joins the container to lifekit-stack's external
   `identity-oidc` network (the route the edge's oauth2-proxy uses) so it reads Logto's keys. The script
   refuses, before `up`, if that network does not exist. With the issuer empty the network is never
   referenced, the same opt-in shape as the People page's `lifekit-people`.
4. The normal dashboard deploy, which recreates the container.

## Use

```bash
# a token for the read scope (secret never printed; same pattern as the runbook)
TOKEN=$(sops exec-env ~/.config/firstmate/fleet-agent.env.sops 'curl -s -u "$FLEET_AGENT_CLIENT_ID:$FLEET_AGENT_CLIENT_SECRET" \
  -d grant_type=client_credentials --data-urlencode "resource=$FLEET_AGENT_RESOURCE" -d scope=fleet:read \
  http://127.0.0.1:3001/oidc/token' | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')
curl -s -H "Authorization: Bearer $TOKEN" https://<dashboard tailnet name>:18790/api/fleet
```

## Revoke

Logto has no per-application disable; the runbook's levels apply, and this app adds nothing to them:

- **Leaked secret:** `fleet-agent.sh rotate` first (the old secret is refused at once).
- **Pause:** `fleet-agent.sh revoke` takes the role away; the app still gets a token but with no
  scope, which this endpoint answers `403`. A token already issued stays valid until it expires (at
  most an hour).
- **Retire:** `fleet-agent.sh revoke --delete` deletes the app and the stored secret.
- **Switch the machine route off here** without touching Logto: empty `FLEET_AGENT_ISSUER` in
  `/srv/dashboard/.env` and redeploy (every bearer is refused, and the recreated container no longer
  joins `identity-oidc`), or remove the `dashboard-machine` router at the edge. Rollback of the whole
  activation is those two steps: empty the setting, remove the router.

## Tests

`backend/LifekitDashboard.Tests/FleetAgentTests.cs` mints tokens with a locally generated P-384 key
and serves its public half as the JWKS: a valid token reads all three paths; no `Authorization`
header still reads (the signed-in path); a missing scope, another scope, wrong issuer, wrong
audience, expired, signed by another key, HMAC, `alg: none`, garbage and an empty bearer are
refused; issuer unset refuses every bearer; a token reaches nothing outside the three endpoints.
The key source is covered with a fake clock: unreadable keys answer 401 and recover once readable, a
failed read is not retried within 30 seconds, a rotated key is served after the refresh window and not
before, and the last good keys survive a failed re-read after the 10-minute TTL.
No Logto and no real secret is involved.
