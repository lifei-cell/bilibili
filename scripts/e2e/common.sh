#!/usr/bin/env bash
# Shared helpers for the Linux acceptance scripts. Source from a script that
# already runs with `set -euo pipefail`.

COMMON_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$COMMON_DIR/../.." && pwd)"
cd "$REPO_ROOT"

COMPOSE_FILES=(-f docker-compose.yml -f docker-compose.service.yml -f docker-compose.e2e.yml)
GATEWAY_URL="${GATEWAY_URL:-http://localhost:${GATEWAY_HOST_PORT:-8080}}"
if [[ -z "${MINIO_CLIENT_IMAGE:-}" ]]; then
    MINIO_CLIENT_IMAGE='quay.io/minio/mc@sha256:a7fe349ef4bd8521fb8497f55c6042871b2ae640607cf99d9bede5e9bdf11727'
    if ! docker image inspect "$MINIO_CLIENT_IMAGE" >/dev/null 2>&1 \
            && docker image inspect 'bilibili-release/minio-client:cleanup' >/dev/null 2>&1; then
        MINIO_CLIENT_IMAGE='bilibili-release/minio-client:cleanup'
    fi
fi
NULL_DEVICE=/dev/null

compose() {
    docker compose "${COMPOSE_FILES[@]}" "$@"
}

# Keep all local probes off any host proxy, matching the PowerShell helper.
curl_no_proxy() {
    NO_PROXY='*' no_proxy='*' curl "$@"
}

api_request() {
    local method="$1" uri="$2" body="${3:-}"
    if [[ "$uri" == http://localhost:8080/* ]]; then
        uri="$GATEWAY_URL/${uri#http://localhost:8080/}"
    fi
    if (( $# < 3 )); then shift "$#"; else shift 3; fi
    local timeout="${API_TIMEOUT:-30}"
    local args=(--connect-timeout 5 --max-time "$timeout" -fsS -X "$method" -H 'Accept: application/json')
    local header
    for header in "$@"; do
        args+=(--header "$header")
    done
    if [[ -n "$body" ]]; then
        args+=(--header 'Content-Type:application/json;charset=utf-8' --data-raw "$body")
    fi
    args+=("$uri")

    local output
    if ! output=$(curl_no_proxy "${args[@]}"); then
        echo "API request failed: $method $uri" >&2
        return 1
    fi
    if ! jq -e . >/dev/null 2>&1 <<<"$output"; then
        echo "API returned invalid JSON: $method $uri" >&2
        return 1
    fi
    if [[ $(jq -r 'has("success") and (.success == false)' <<<"$output") == true ]]; then
        local message
        message=$(jq -r '.errorMsg // .message // "unknown"' <<<"$output")
        echo "API business failure: $uri - $message" >&2
        return 1
    fi
    printf '%s\n' "$output"
}

wait_until() {
    local timeout="$1" description="$2"
    shift 2
    local deadline=$((SECONDS + timeout))
    while ((SECONDS < deadline)); do
        if "$@" >/dev/null 2>&1; then
            return 0
        fi
        sleep "${WAIT_INTERVAL:-2}"
    done
    echo "Timed out waiting for $description" >&2
    return 1
}

container_healthy() {
    local status
    status=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$1" 2>/dev/null) || return 1
    [[ "$status" == healthy || "$status" == running ]]
}

wait_container_healthy() {
    local container="$1" timeout="${2:-180}"
    wait_until "$timeout" "$container healthy" container_healthy "$container"
}

mysql_scalar() {
    local sql="$1" output
    if ! output=$(docker exec -e MYSQL_PWD=root bilibili-mysql mysql -N -B -uroot bilibili -e "$sql"); then
        echo "MySQL query failed: $sql" >&2
        return 1
    fi
    tail -n 1 <<<"$output" | tr -d '\r'
}

assert_eq() {
    if [[ "$1" != "$2" ]]; then
        echo "$3 (expected '$2', got '$1')" >&2
        return 1
    fi
}

assert_nonempty() {
    if [[ -z "$1" ]]; then
        echo "$2" >&2
        return 1
    fi
}

assert_true() {
    if [[ "$1" != true ]]; then
        echo "$2" >&2
        return 1
    fi
}

now_ms() {
    date +%s%3N
}

utc_timestamp() {
    date -u +%Y-%m-%dT%H:%M:%S.%3NZ
}

json_number_or_null() {
    if [[ -n "$1" ]]; then
        printf '%s' "$1"
    else
        printf 'null'
    fi
}
