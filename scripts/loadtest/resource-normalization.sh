#!/usr/bin/env bash
# Docker CPU quota normalization helpers shared by the load-test scripts.
# Source from a script that runs with `set -euo pipefail`.

convert_percentage() {
    local value="$1"
    sed -n 's/.*\([0-9][0-9]*\(\.[0-9][0-9]*\)\?\)%.*/\1/p' <<<"$value" | head -n 1
}

cpuset_core_count() {
    local cpuset="$1" part start end count=0
    local IFS=','
    for part in $cpuset; do
        part="${part// /}"
        if [[ "$part" =~ ^([0-9]+)-([0-9]+)$ ]]; then
            start="${BASH_REMATCH[1]}"
            end="${BASH_REMATCH[2]}"
            if (( end < start )); then
                echo "Invalid cpuset range: $part" >&2
                return 1
            fi
            count=$((count + end - start + 1))
        elif [[ "$part" =~ ^[0-9]+$ ]]; then
            count=$((count + 1))
        else
            echo "Invalid cpuset value: $part" >&2
            return 1
        fi
    done
    if (( count <= 0 )); then
        echo "CPU set does not contain a core: $cpuset" >&2
        return 1
    fi
    printf '%s\n' "$count"
}

get_cpu_quota_cores_from_inspect() {
    local inspection="$1"
    local nano quota period count cpuset value
    nano=$(jq -r '.HostConfig.NanoCpus // 0' <<<"$inspection")
    if awk -v n="$nano" 'BEGIN { exit !(n > 0) }'; then
        awk -v n="$nano" 'BEGIN { printf "%.6f\n", n / 1e9 }'
        return 0
    fi
    quota=$(jq -r '.HostConfig.CpuQuota // 0' <<<"$inspection")
    period=$(jq -r '.HostConfig.CpuPeriod // 0' <<<"$inspection")
    if awk -v q="$quota" -v p="$period" 'BEGIN { exit !(q > 0 && p > 0) }'; then
        awk -v q="$quota" -v p="$period" 'BEGIN { printf "%.6f\n", q / p }'
        return 0
    fi
    count=$(jq -r '.HostConfig.CpuCount // 0' <<<"$inspection")
    if awk -v c="$count" 'BEGIN { exit !(c > 0) }'; then
        awk -v c="$count" 'BEGIN { printf "%d\n", c }'
        return 0
    fi
    cpuset=$(jq -r '.HostConfig.CpusetCpus // ""' <<<"$inspection")
    if [[ -n "$cpuset" ]]; then
        cpuset_core_count "$cpuset"
        return 0
    fi
    echo 'Container has no CPU quota or cpuset; refusing to compare host CPU percentage with quota SLO' >&2
    return 1
}

convert_raw_cpu_to_quota_percent() {
    local raw="$1" quota="$2"
    awk -v raw="$raw" -v q="$quota" 'BEGIN {
        if (q <= 0) { exit 1 }
        if (raw < 0) { exit 2 }
        printf "%.6f\n", raw / q
    }'
}

get_resource_role() {
    case "$1" in
        bilibili-video-service) echo video-service ;;
        bilibili-transcode-worker) echo transcode-worker ;;
        *) echo infrastructure-or-application ;;
    esac
}

get_docker_container_inspection() {
    local container="$1" raw
    if ! raw=$(docker inspect --format '{{json .}}' "$container"); then
        echo "docker inspect failed for container: $container" >&2
        return 1
    fi
    jq -e . >/dev/null 2>&1 <<<"$raw" || {
        echo "docker inspect returned invalid JSON for container: $container" >&2
        return 1
    }
    printf '%s\n' "$raw"
}
