#!/bin/bash
# Builds a clean copy of the app and puts it live on Cloudflare.
#
#   bash scripts/deploy.sh ../app/.env.live.local
#
# Run it from a clone that has no .env files. The file named here is only used to check that none of its values ended
# up in the build. Settings live on the Worker as secrets.
set -euo pipefail
private=${1:?Name the file with the private values, so the build can be checked for them.}

if ls -a | grep -E '^\.env' | grep -qv '^\.env\.example$'; then
  echo "This folder has .env files. Next.js would build them in. Use a clean clone." >&2
  exit 1
fi

# Cloudflare's bundler cannot follow pnpm's links, so packages go in one flat folder. Only when they have changed.
lock=$(sha256sum pnpm-lock.yaml | cut -c1-64)
if [ "$(cat node_modules/.installed 2>/dev/null)" != "$lock" ]; then
  pnpm install --prefer-offline --config.node-linker=hoisted
  echo "$lock" > node_modules/.installed
fi
# "upload" as the second word sends the build that is already here.
if [ "${2:-}" != "upload" ]; then
  rm -rf .next .open-next
  ./node_modules/.bin/opennextjs-cloudflare build
fi
node scripts/check-build.mjs .open-next "$private"

# The address is never used. OpenNext only wants to see that there is one.
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="postgres://nobody:nothing@localhost:5432/none"
# Cloudflare limits how often one internet address may ask. Asking again too soon only makes that last longer.
for pause in 180 420 0; do
  if ./node_modules/.bin/wrangler deploy; then
    echo "Live."
    exit 0
  fi
  [ "$pause" = 0 ] || { echo "The upload did not go through. Trying again in $((pause / 60)) minutes."; sleep "$pause"; }
done
echo "Not live: the upload failed three times." >&2
exit 1
