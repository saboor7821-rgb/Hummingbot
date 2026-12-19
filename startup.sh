#!/bin/sh
# Idempotent preview startup. Probe first, start only if down.
if curl -sf -o /dev/null --max-time 1 http://127.0.0.1:8080/; then
  exit 0
fi
cd /workspace
npm run dev >/tmp/slicedesk-dev.log 2>&1 &
exit 0
