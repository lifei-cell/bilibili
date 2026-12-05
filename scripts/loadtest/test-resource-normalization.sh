#!/usr/bin/env bash
# Self-check for Docker CPU quota normalization used by the write-path SLO gate.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=resource-normalization.sh
source "$SCRIPT_DIR/resource-normalization.sh"

assert_nearly_equal() {
    local actual="$1" expected="$2" description="$3" tolerance="${4:-0.000001}"
    if ! awk -v a="$actual" -v e="$expected" -v t="$tolerance" 'BEGIN { exit !((a - e <= t) && (e - a <= t)) }'; then
        echo "$description expected $expected but got $actual" >&2
        return 1
    fi
}

assert_equal() {
    if [[ "$1" != "$2" ]]; then
        echo "$3 expected $2 but got $1" >&2
        return 1
    fi
}

one_core_inspection='{"HostConfig":{"NanoCpus":1000000000,"CpuQuota":0,"CpuPeriod":0,"CpuCount":0,"CpusetCpus":""}}'
four_core_inspection='{"HostConfig":{"NanoCpus":0,"CpuQuota":400000,"CpuPeriod":100000,"CpuCount":0,"CpusetCpus":""}}'

one_core_quota=$(get_cpu_quota_cores_from_inspect "$one_core_inspection")
four_core_quota=$(get_cpu_quota_cores_from_inspect "$four_core_inspection")
assert_nearly_equal "$one_core_quota" 1 '1-core quota detection'
assert_nearly_equal "$four_core_quota" 4 '4-core quota detection'
assert_nearly_equal "$(cpuset_core_count '0-1,3')" 3 'cpuset quota detection'
assert_equal "$(get_resource_role bilibili-video-service)" video-service 'video service role'
assert_equal "$(get_resource_role bilibili-transcode-worker)" transcode-worker 'transcode Worker role'

one_core_load=$(convert_raw_cpu_to_quota_percent 100 "$one_core_quota")
four_core_load=$(convert_raw_cpu_to_quota_percent 400 "$four_core_quota")
half_four_core_load=$(convert_raw_cpu_to_quota_percent 200 "$four_core_quota")
assert_nearly_equal "$one_core_load" 100 '1-core load normalization'
assert_nearly_equal "$four_core_load" 100 '4-core load normalization'
assert_nearly_equal "$half_four_core_load" 50 'half 4-core load normalization'

echo '[resource-test] 1-core raw=100% quota=1 normalized=100% PASS'
echo '[resource-test] 4-core raw=400% quota=4 normalized=100% PASS'
echo '[resource-test] 4-core raw=200% quota=4 normalized=50% PASS'
