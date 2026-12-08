#!/bin/sh
# Runs the built image the way the chart runs it (read-only root, no capabilities, non-root, Valkey as
# the store, fake providers) and runs the black-box tests against it. Then stops it with SIGTERM and
# checks that it shut down cleanly.
#
#   scripts/image-test.sh [image]        (default hubbub-push-relay:dev)
set -eu
IMAGE="${1:-hubbub-push-relay:dev}"
VALKEY="${VALKEY_IMAGE:-valkey/valkey:9.2.1-alpine@sha256:89a978dab433c98ba6dfcd06cb94a8adb57ccc465306d35e4e03bd3ce5083b66}"
cd "$(dirname "$0")/.."
id="relay-image-test-$$"
secrets="$(mktemp -d)"
cleanup() {
  docker rm -f -v "$id-relay" "$id-valkey" > /dev/null 2>&1 || true
  docker network rm "$id" > /dev/null 2>&1 || true
  rm -rf "$secrets"
}
trap cleanup EXIT

printf 'image-test-password\n' > "$secrets/redis-password"
chmod 0644 "$secrets/redis-password"
# mktemp -d makes the folder 0700: the image's non-root user (65532) couldn't even look inside it on Linux.
# Docker Desktop on a Mac ignores this, which is why only CI noticed.
chmod 0755 "$secrets"
docker network create "$id" > /dev/null
docker run -d --name "$id-valkey" --network "$id" "$VALKEY" valkey-server --requirepass image-test-password > /dev/null
docker run -d --name "$id-relay" --network "$id" \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -p 127.0.0.1::8080 -p 127.0.0.1::9090 \
  -v "$secrets:/secrets:ro" \
  -e STORE=redis -e REDIS_URL="redis://$id-valkey:6379/0" -e REDIS_PASSWORD_FILE=/secrets/redis-password \
  -e APNS_MODE=fake -e FCM_MODE=fake -e SHUTDOWN_DELAY_SECONDS=1 \
  "$IMAGE" > /dev/null

port="$(docker port "$id-relay" 8080/tcp | head -1 | sed 's/.*://')"
admin="$(docker port "$id-relay" 9090/tcp | head -1 | sed 's/.*://')"
tries=0
until curl -fsS "http://127.0.0.1:$admin/readyz" > /dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -gt 60 ]; then
    docker logs "$id-relay"
    echo "the relay did not get ready" >&2
    exit 1
  fi
  sleep 1
done

RELAY_URL="http://127.0.0.1:$port" RELAY_ADMIN_URL="http://127.0.0.1:$admin" node --test test/blackbox.test.ts

user="$(docker inspect -f '{{.Config.User}}' "$id-relay")"
[ "$user" = "65532:65532" ] || { echo "the image runs as '$user', not 65532" >&2; exit 1; }
docker stop -t 30 "$id-relay" > /dev/null
code="$(docker inspect -f '{{.State.ExitCode}}' "$id-relay")"
docker logs "$id-relay" 2>&1 | tail -2
[ "$code" = 0 ] || { echo "the relay exited with $code on SIGTERM" >&2; exit 1; }
echo "image OK"
