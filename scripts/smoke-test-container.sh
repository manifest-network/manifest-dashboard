#!/usr/bin/env bash
set -euo pipefail

image=${1:?Usage: smoke-test-container.sh IMAGE}
container_id=
cleanup() {
  if [[ -n "$container_id" ]]; then
    docker rm --force "$container_id" >/dev/null
  fi
}
trap cleanup EXIT

# No published ports, network access, or writable package cache: runtime imports
# must resolve from the image on both the first start and subsequent restarts.
container_id=$(docker run --detach --network none --read-only \
  --env PORT=3000 --env ORIGIN=http://localhost:3000 "$image")

wait_for_dashboard() {
  for ((attempt = 0; attempt < 30; attempt++)); do
    if [[ $(docker inspect --format '{{.State.Running}}' "$container_id") != true ]]; then
      break
    fi
    if docker exec "$container_id" bun -e '
      const response = await fetch("http://127.0.0.1:3000/", {
        signal: AbortSignal.timeout(2000)
      });
      const html = await response.text();
      if (response.status !== 200 || !/<!doctype html>/i.test(html)) {
        throw new Error(`Expected dashboard HTML, got HTTP ${response.status}`);
      }
    ' >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  docker logs "$container_id"
  echo 'Dashboard did not serve HTML with networking disabled.' >&2
  return 1
}

wait_for_dashboard
docker exec -i "$container_id" bun - < "$(dirname "$0")/check-csp.mjs"
docker restart --time 10 "$container_id" >/dev/null
wait_for_dashboard
docker exec -i "$container_id" bun - < "$(dirname "$0")/check-csp.mjs"
echo 'Dashboard startup and restart passed with networking disabled.'
