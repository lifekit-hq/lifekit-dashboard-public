#!/usr/bin/env bash
# Scoped dashboard-only deploy (ecosystem decoupling; devclaw spec-005
# template). Pulls the pre-built image from ghcr.io by tag, recreates ONLY the
# `dashboard` compose project, and verifies the app answers on its loopback
# port — failing loud if it doesn't.
#
# Platform contract (guardrail 1, lifekit-stack docs/platform-contract.md):
# lifekit-stack's checker runs twice on this project — the static gate on the
# compose declaration BEFORE `up` (a bad declaration never deploys) and the
# runtime gate on the running container AFTER the readiness wait (a failure
# turns the deploy red). A missing checker script fails the deploy: there is
# deliberately no `|| true` and no existence check that skips.
#
# No build here — CI (.github/workflows/deploy.yml) builds and pushes the
# image; this script pulls and recreates. No other entity's containers are
# ever touched.
#
# Usage:
#   deploy-dashboard.sh [TAG]      # default TAG=latest; pass a SHA to roll back
#
# Env:
#   DASHBOARD_ENV_FILE   compose --env-file (default /srv/dashboard/.env — dashboard-owned)
#   DASHBOARD_REGISTRY   image registry prefix (default ghcr.io/lifekit-hq)
#   PLATFORM_CONTRACT    lifekit-stack checker (default /srv/lifekit-stack/scripts/platform-contract.py)
#   CONTRACT_RETRY_DEADLINE  seconds the runtime check may keep retrying (default 45)
#   CONTRACT_RETRY_SLEEP     seconds between runtime-check attempts (default 5)
#
# Rollback: re-run with a prior SHA tag — images are tagged by commit SHA, so
# no source revert is needed.
set -euo pipefail

TAG="${1:-latest}"
REGISTRY="${DASHBOARD_REGISTRY:-ghcr.io/lifekit-hq}"
ENV_FILE="${DASHBOARD_ENV_FILE:-/srv/dashboard/.env}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${HERE}/docker-compose.dashboard.yml"
PEOPLE_COMPOSE_FILE="${HERE}/docker-compose.people.yml"
IDENTITY_COMPOSE_FILE="${HERE}/docker-compose.identity.yml"
PROJECT="dashboard"
CONTRACT="${PLATFORM_CONTRACT:-/srv/lifekit-stack/scripts/platform-contract.py}"
# Prometheus scrapes every 15s (global scrape_interval in lifekit-stack's
# prometheus.yml), so a freshly restarted container can legitimately be
# unscraped for up to ~15s (+ scrape timeout). 45s = three intervals.
CONTRACT_RETRY_DEADLINE="${CONTRACT_RETRY_DEADLINE:-45}"
CONTRACT_RETRY_SLEEP="${CONTRACT_RETRY_SLEEP:-5}"

say()  { printf '\033[1;36m▸ %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[[ -f "$COMPOSE_FILE" ]] || die "compose file not found: $COMPOSE_FILE"
[[ -f "$ENV_FILE" ]]     || die "env file not found: $ENV_FILE (set DASHBOARD_ENV_FILE)"

export DASHBOARD_IMAGE="${REGISTRY}/lifekit-dashboard:${TAG}"

# Two features are opt-in and each joins an external lifekit-stack network only when its setting
# resolves non-empty, as compose reads it from the env file; with it empty that network is never
# referenced, so a box where the feature is off deploys exactly as before:
#   - the People page (PEOPLE_SERVE_SECRET) joins `lifekit-people`, created when people-serve is started;
#   - the fleet-agent machine token (FLEET_AGENT_ISSUER) joins `identity-oidc`, created by
#     lifekit-stack's deploy.sh, so the app reads Logto's keys (docs/MACHINE-ACCESS.md).
COMPOSE_FILES=(-f "$COMPOSE_FILE")
resolved_env() {
  docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_FILES[@]}" config --format json \
    | python3 -c 'import json, sys; print(json.load(sys.stdin)["services"]["lifekit-dashboard"]["environment"].get(sys.argv[1]) or "")' "$1"
}
PEOPLE_SECRET="$(resolved_env PEOPLE_SERVE_SECRET)"
if [[ -n "$PEOPLE_SECRET" ]]; then
  [[ -f "$PEOPLE_COMPOSE_FILE" ]] || die "compose file not found: $PEOPLE_COMPOSE_FILE"
  docker network inspect lifekit-people >/dev/null 2>&1 \
    || die "PEOPLE_SERVE_SECRET is set but the lifekit-people network does not exist - start people-serve first (lifekit-stack runbook, People serve) or unset the secret."
  COMPOSE_FILES+=(-f "$PEOPLE_COMPOSE_FILE")
fi
FLEET_AGENT_ISSUER_VALUE="$(resolved_env FLEET_AGENT_ISSUER)"
if [[ -n "$FLEET_AGENT_ISSUER_VALUE" ]]; then
  [[ -f "$IDENTITY_COMPOSE_FILE" ]] || die "compose file not found: $IDENTITY_COMPOSE_FILE"
  docker network inspect identity-oidc >/dev/null 2>&1 \
    || die "FLEET_AGENT_ISSUER is set but the identity-oidc network does not exist - deploy lifekit-stack's identity first (scripts/deploy.sh) or empty the setting."
  COMPOSE_FILES+=(-f "$IDENTITY_COMPOSE_FILE")
fi

# Readiness URL derives from the same env the compose fragment substitutes.
# /readyz is anonymous and answers 503 with the reasons until the app can
# serve: see backend/Observability/ReadinessCheck.cs.
PORT="$(grep -m1 -E '^LIFEKIT_DASHBOARD_PORT=' "$ENV_FILE" | cut -d= -f2- || true)"
HEALTH_URL="http://127.0.0.1:${PORT:-18790}/readyz"

say "platform contract (static) on ${COMPOSE_FILES[*]}"
docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_FILES[@]}" config --format json \
  | python3 "$CONTRACT" --static -

say "pulling ${DASHBOARD_IMAGE}"
docker pull "$DASHBOARD_IMAGE"

say "recreating dashboard project (${PROJECT}) @ ${TAG}"
docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_FILES[@]}" up -d

say "waiting for ${HEALTH_URL}"
deadline=$(( SECONDS + 60 ))
until curl -fsS -o /dev/null "$HEALTH_URL" 2>/dev/null; do
  if (( SECONDS >= deadline )); then
    printf '\033[1;31m--- last 40 log lines ---\033[0m\n' >&2
    docker compose -p "$PROJECT" "${COMPOSE_FILES[@]}" logs --tail=40 lifekit-dashboard >&2 || true
    die "dashboard did not answer ${HEALTH_URL} within 60s — deploy FAILED."
  fi
  sleep 3
done

# The checker's `scraped` item needs Prometheus to have scraped the new
# container at least once, which races the restart. Retry the whole runtime
# check until the deadline (a genuine non-scrape failure therefore surfaces
# only after the deadline, with the checker's last output) instead of failing
# seconds after `up`.
say "platform contract (runtime) on project ${PROJECT}"
deadline=$(( SECONDS + CONTRACT_RETRY_DEADLINE ))
attempt=1
until contract_out="$(python3 "$CONTRACT" --project "$PROJECT" 2>&1)"; do
  if (( SECONDS >= deadline )); then
    printf '%s\n' "$contract_out" >&2
    die "platform contract (runtime) still failing after ${CONTRACT_RETRY_DEADLINE}s (${attempt} attempts) — deploy FAILED."
  fi
  say "runtime contract not passing yet (attempt ${attempt}); retrying in ${CONTRACT_RETRY_SLEEP}s"
  attempt=$(( attempt + 1 ))
  sleep "$CONTRACT_RETRY_SLEEP"
done
printf '%s\n' "$contract_out"

say "deployed lifekit-dashboard @ tag=${TAG}"
echo "  No other entity's containers were touched (scoped to project '${PROJECT}')."
