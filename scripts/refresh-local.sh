#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${SITE_BUCKET:?Set SITE_BUCKET}" "${DISTRIBUTION_ID:?Set DISTRIBUTION_ID}"
# Keep the credential in an ignored local file, never a URL or command-line argument.
if [[ ! -f catalogue-builder/.env && -z "${WATCHMODE_API_KEY:-}${STREAMING_AVAILABILITY_API_KEY:-}" ]]; then
  echo 'Configure catalogue-builder/.env with the catalog provider and its API key first.' >&2
  exit 1
fi
lock=.private/refresh.lock
mkdir -p .private
if ! mkdir "$lock" 2>/dev/null; then
  echo 'A refresh is already running; inspect .private/refresh.lock if a previous process was interrupted.' >&2
  exit 1
fi
trap 'rmdir "$lock"' EXIT
# Leave enough time between unattended runs and preserve quota for manual recovery.
node --input-type=module -e 'import fs from "node:fs"; const p=".private/last-refresh.json"; if(fs.existsSync(p) && Date.now()-JSON.parse(fs.readFileSync(p)).at < 13*86400000) process.exit(10)' || {
  code=$?; if [[ "$code" == 10 ]]; then echo 'A successful refresh ran within thirteen days; skipping.'; exit 0; fi; exit "$code";
}
(cd catalogue-builder && node buildCatalogue.js --output ../multiplayer-session-app/public/catalogue.json)
bash scripts/deploy.sh catalogue
node --input-type=module -e 'import fs from "node:fs"; fs.writeFileSync(".private/last-refresh.json",JSON.stringify({at:Date.now()}))'
