#!/bin/bash
export NODE_OPTIONS="--max-old-space-size=2048"
unset DATABASE_URL AUTH_DATABASE_PATH 2>/dev/null
cd /home/z/my-project
while true; do
  node tools/source-control.cjs dev >> dev.log 2>&1
  echo "[keepalive] server exited at $(date), respawning in 3s" >> dev.log
  sleep 3
done
