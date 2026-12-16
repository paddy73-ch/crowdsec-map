#!/bin/sh
# Starts as root only to prepare the container, then drops to the unprivileged
# "node" user. Set RUN_AS_ROOT=true to keep running as root (old behaviour).
set -e

if [ "$(id -u)" != "0" ]; then
  # Started with an explicit user (compose "user:" / --user): nothing to prepare.
  exec "$@"
fi

if [ "${RUN_AS_ROOT:-false}" = "true" ]; then
  echo "crowdsec-map: RUN_AS_ROOT=true, running as root"
  exec "$@"
fi

# Existing installs have a data volume owned by root: hand it to the app user.
DATA_DIR="${DATA_DIR:-/app/data}"
mkdir -p "$DATA_DIR"
if [ "$(stat -c %u "$DATA_DIR")" != "$(id -u node)" ]; then
  chown -R node:node "$DATA_DIR" 2>/dev/null || echo "crowdsec-map: could not change ownership of $DATA_DIR; fix it on the host (chown -R 1000:1000)" >&2
fi

# Optional Docker socket: give the app user the socket's group.
SOCKET="${DOCKER_SOCKET:-/var/run/docker.sock}"
if [ -S "$SOCKET" ]; then
  GID="$(stat -c %g "$SOCKET")"
  if [ "$GID" != "0" ]; then
    GROUP="$(getent group "$GID" | cut -d: -f1)"
    [ -n "$GROUP" ] || { GROUP=dockersock; addgroup -g "$GID" "$GROUP"; }
    addgroup node "$GROUP" 2>/dev/null || true
  else
    echo "crowdsec-map: $SOCKET belongs to group root (gid 0). Add the app user to it with 'group_add' or run with RUN_AS_ROOT=true." >&2
  fi
fi

exec su-exec node "$@"
