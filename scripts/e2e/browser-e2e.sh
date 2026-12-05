#!/usr/bin/env bash
# Browser journey against the real Compose stack. Requires the stack from
# reliability-e2e.sh --keep-running and bilibili-web/node_modules +
# Playwright Chromium.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

run_id=$(cat /proc/sys/kernel/random/uuid | tr -d '-')
video_path="${TMPDIR:-/tmp}/browser-e2e-$run_id.mp4"
container_path="/tmp/browser-e2e-$run_id.mp4"

on_exit() {
    local status=$?
    set +e
    trap - EXIT
    rm -f "$video_path"
    docker exec bilibili-video-service rm -f "$container_path" >/dev/null 2>&1
    exit "$status"
}
trap on_exit EXIT

# Unique metadata prevents an earlier run's MD5 from bypassing upload/transcode.
docker exec bilibili-video-service ffmpeg -loglevel error -y \
    -f lavfi -i 'testsrc=size=320x240:rate=24' -f lavfi -i 'sine=frequency=1000' \
    -t 4 -c:v libx264 -pix_fmt yuv420p -c:a aac -metadata "comment=$run_id" "$container_path"
docker cp "bilibili-video-service:$container_path" "$video_path"

(
    cd "$REPO_ROOT/bilibili-web"
    E2E_VIDEO_PATH="$video_path" npm run test:e2e:real
)
