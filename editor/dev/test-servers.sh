#!/bin/zsh
# Starts the mock GitHub server and the editor Worker with fresh state, for test/e2e.py.
# Stop with Ctrl+C (stops both). Needs editor/.dev.vars (copy dev.vars.example).
set -e
trap 'kill 0' EXIT INT TERM
EDITOR=${0:A:h:h}
SITE=${EDITOR:h}
WORK=${KARDIA_WORK:-$SITE/.mock-work}
STATE=$EDITOR/.wrangler/test-state
export WRANGLER_SEND_METRICS=false
rm -rf $WORK $STATE
cd $EDITOR
node build.mjs --dev
npx wrangler d1 migrations apply kardia-editor --local --persist-to $STATE >/dev/null
node dev/mock-github.mjs --work $WORK --port 8799 &
npx wrangler dev --port 8787 --ip 127.0.0.1 --persist-to $STATE
