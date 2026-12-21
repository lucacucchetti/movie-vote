#!/usr/bin/env bash
set -euo pipefail
: "${SITE_BUCKET:?Set SITE_BUCKET}" "${DISTRIBUTION_ID:?Set DISTRIBUTION_ID}"
cd "$(dirname "$0")/.."
if [[ "${1:-app}" == catalogue ]]; then
  file=multiplayer-session-app/public/catalogue.json
  node scripts/check-catalogue.mjs "$file"
  aws s3 cp "$file" "s3://$SITE_BUCKET/catalogue.json" --content-type application/json --cache-control 'max-age=0, must-revalidate'
  aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths /catalogue.json
  exit
fi
root=multiplayer-session-app/dist
node scripts/check-catalogue.mjs "$root/catalogue.json"
aws s3 cp "$root/assets/" "s3://$SITE_BUCKET/assets/" --recursive --cache-control 'public, max-age=31536000, immutable'
aws s3 sync "$root/_events/" "s3://$SITE_BUCKET/_events/" --size-only --content-type text/plain --cache-control no-store
for file in catalogue.json favicon.svg robots.txt; do
  aws s3 cp "$root/$file" "s3://$SITE_BUCKET/$file" --cache-control 'max-age=0, must-revalidate'
done
# Publish the entry point last. Retain older hashed assets for open tabs and rollback.
aws s3 cp "$root/index.html" "s3://$SITE_BUCKET/index.html" --content-type text/html --cache-control 'max-age=0, must-revalidate'
aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths / /index.html /catalogue.json /robots.txt /favicon.svg '/_events/*'
