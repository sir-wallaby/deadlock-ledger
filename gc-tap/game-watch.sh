#!/bin/sh
# game-watch.sh — sync Deadlock GC data the moment the game exits.
#
# Polls every POLL_S for the game's exe (a Proton process). On a
# running -> exited transition it starts deadlock-gc-history.service,
# which runs push.sh (fetch from the Steam GC + push to wtaylor-deb).
#
# This is the ONLY scheduler for the sync — there is no timer and no
# idle heartbeat: the sync is triggered exactly once, when the data can
# finally be fetched (the GC refuses handshakes while the game holds
# the session, so any sync attempted during gameplay fails). Fresh
# matches that are still being processed are retried inside the sync
# itself (see fetch_match_meta in main.rs).
#
# Usage:
#   game-watch.sh         run the watchdog loop (used by the systemd unit)
#   game-watch.sh test    print what the game pattern matches right now,
#                         then exit — run this while the game is up to
#                         confirm PATTERN is correct.
set -u

POLL_S=5
# Match the game exe by name rather than a full install path: a Proton
# process's command line may carry the path in POSIX or Windows form, but
# the exe name is always present and specific enough to avoid the Steam
# client. Escaped dot — pgrep -f is ERE.
PATTERN='deadlock\.exe'
SYNC_UNIT='deadlock-gc-history.service'

if [ "${1:-}" = "test" ]; then
  if pgrep -af "$PATTERN"; then
    echo "pattern matches the above — game looks running"
  else
    echo "no match — game not running (or PATTERN is wrong)"
  fi
  exit 0
fi

running=0
while :; do
  if pgrep -f "$PATTERN" >/dev/null 2>&1; then
    running=1
  else
    if [ "$running" -eq 1 ]; then
      echo "$(date '+%Y-%m-%dT%H:%M:%S%z') game exited — triggering sync"
      systemctl --user start --no-block "$SYNC_UNIT" \
        || echo "$(date '+%Y-%m-%dT%H:%M:%S%z') sync start failed"
      running=0
    fi
  fi
  sleep "$POLL_S"
done
