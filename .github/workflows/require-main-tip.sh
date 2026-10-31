#!/usr/bin/env bash
# Guard for the production deploy workflow (.github/workflows/deploy.yml).
#
# Deploying anything other than the current tip of main would either ship
# unreviewed code (workflow_dispatch from another branch, GITHUB_REF not
# refs/heads/main) or move production backwards (a queued or re-run job whose
# commit has since been superseded by a newer release). Called before every
# mutation in the deploy job — see docs/ci-cd.md for the reasoning.
#
# Fails closed: if the tip cannot be verified (network error, API failure,
# rate limiting, malformed response), the run aborts rather than deploying.
set -eu -o pipefail

label="${1:-deploy}"
ref="${GITHUB_REF:-}"
sha="${GITHUB_SHA:-}"

if [ "${ref}" != "refs/heads/main" ]; then
  echo "::error::${label}: production deploys only from refs/heads/main (refused ${ref:-<unset>})."
  exit 1
fi

if [ -z "${sha}" ]; then
  echo "::error::${label}: GITHUB_SHA is unset; refusing to continue."
  exit 1
fi

tip="$(
  curl --fail --silent --show-error --location \
    --retry 3 --retry-delay 2 \
    --header "Authorization: Bearer ${GITHUB_TOKEN:-}" \
    --header "Accept: application/vnd.github+json" \
    --header "X-GitHub-Api-Version: 2022-11-28" \
    "https://api.github.com/repos/${GITHUB_REPOSITORY:-}/commits/main" |
    jq --exit-status --raw-output '.sha'
)"

if [ "${tip}" != "${sha}" ]; then
  echo "::error::${label}: main has moved; a newer release must own production."
  echo "::error::${label}:   current tip of origin/main: ${tip}"
  echo "::error::${label}:   this run's commit:           ${sha}"
  echo "::error::${label}: aborting fail-closed; the newer commit runs after this one and deploys instead."
  exit 1
fi

echo "${label}: this run is the current tip of main (${sha}); safe to continue."
