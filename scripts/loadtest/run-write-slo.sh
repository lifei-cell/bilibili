#!/usr/bin/env bash
# Write-path SLO and resource curve report driven by k6 in Docker.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../e2e/common.sh
source "$SCRIPT_DIR/../e2e/common.sh"
# shellcheck source=resource-normalization.sh
source "$SCRIPT_DIR/resource-normalization.sh"

VIDEO_ID=''
BASE_URL="http://host.docker.internal:${GATEWAY_HOST_PORT:-8080}/api"
SLO_CONFIG_PATH="$REPO_ROOT/loadtest/write-slo.json"
RESULTS_DIRECTORY="$REPO_ROOT/loadtest/results"
E2E_REPORT_PATH=''
REPORT_PATH=''
DURATION=''
PLAYBACK_RATE=''
DANMU_RATE=''
INTERACTION_RATE=''
SAMPLE_INTERVAL_SECONDS=''
REQUIRE_MQ_METRICS=true

while [[ $# -gt 0 ]]; do
    case "$1" in
        --video-id) VIDEO_ID="$2"; shift 2 ;;
        --base-url) BASE_URL="$2"; shift 2 ;;
        --slo-config-path) SLO_CONFIG_PATH="$2"; shift 2 ;;
        --results-directory) RESULTS_DIRECTORY="$2"; shift 2 ;;
        --e2e-report-path) E2E_REPORT_PATH="$2"; shift 2 ;;
        --report-path) REPORT_PATH="$2"; shift 2 ;;
        --duration) DURATION="$2"; shift 2 ;;
        --playback-rate) PLAYBACK_RATE="$2"; shift 2 ;;
        --danmu-rate) DANMU_RATE="$2"; shift 2 ;;
        --interaction-rate) INTERACTION_RATE="$2"; shift 2 ;;
        --sample-interval) SAMPLE_INTERVAL_SECONDS="$2"; shift 2 ;;
        --no-require-mq-metrics) REQUIRE_MQ_METRICS=false; shift ;;
        -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
        *) echo "Unknown argument: $1" >&2; exit 2 ;;
    esac
done

if [[ -z "$VIDEO_ID" ]]; then
    echo '--video-id is required' >&2
    exit 2
fi
if [[ ! -f "$SLO_CONFIG_PATH" ]]; then
    echo "Write-path SLO configuration does not exist: $SLO_CONFIG_PATH" >&2
    exit 1
fi
SLO_CONFIG_JSON=$(cat "$SLO_CONFIG_PATH")
DURATION="${DURATION:-$(jq -r '.workload.duration' <<<"$SLO_CONFIG_JSON")}"
PLAYBACK_RATE="${PLAYBACK_RATE:-$(jq -r '.workload.playbackRate' <<<"$SLO_CONFIG_JSON")}"
DANMU_RATE="${DANMU_RATE:-$(jq -r '.workload.danmuRate' <<<"$SLO_CONFIG_JSON")}"
INTERACTION_RATE="${INTERACTION_RATE:-$(jq -r '.workload.interactionRate' <<<"$SLO_CONFIG_JSON")}"
SAMPLE_INTERVAL_SECONDS="${SAMPLE_INTERVAL_SECONDS:-$(jq -r '.workload.sampleIntervalSeconds' <<<"$SLO_CONFIG_JSON")}"
mkdir -p "$RESULTS_DIRECTORY"

FIXED_CONTAINERS=(bilibili-gateway bilibili-video-service bilibili-danmu-service
    bilibili-social-service bilibili-rocketmq-broker bilibili-mysql bilibili-redis)

get_resource_targets() {
    declare -A seen=()
    local containers=() container inspection service role quota
    for container in "${FIXED_CONTAINERS[@]}"; do
        containers+=("$container")
        seen["$container"]=1
    done
    while IFS= read -r container; do
        [[ -z "$container" || -n "${seen[$container]:-}" ]] && continue
        containers+=("$container")
        seen["$container"]=1
    done < <(docker ps --filter 'label=com.docker.compose.service=bilibili-transcode-worker' --format '{{.Names}}')

    local lines=()
    for container in "${containers[@]}"; do
        inspection=$(get_docker_container_inspection "$container")
        service=$(jq -r '.Config.Labels["com.docker.compose.service"] // ""' <<<"$inspection")
        role=$(get_resource_role "$service")
        quota=$(get_cpu_quota_cores_from_inspect "$inspection")
        lines+=("$(jq -nc --arg container "$container" --arg service "${service:-$container}" \
            --arg role "$role" --argjson quota "$quota" \
            '{container:$container, service:$service, role:$role, cpuQuotaCores:$quota}')")
    done
    printf '%s\n' "${lines[@]}" | jq -s '.'
}

get_container_resources() {
    local targets_json="$1" containers stats_json stamp
    mapfile -t containers < <(jq -r '.[].container' <<<"$targets_json")
    stats_json=$(docker stats --no-stream --format '{{json .}}' "${containers[@]}" | jq -s '.')
    jq -n --argjson targets "$targets_json" --argjson rows "$stats_json" '
        ($rows | map({key:.Name, value:.}) | from_entries) as $by_name |
        [ $targets[] as $t |
            ($by_name[$t.container]) as $r |
            if $r == null then
                error("docker stats did not return container: \($t.container)")
            else
                (($r.CPUPerc // "") | capture("(?<v>[0-9]+(\\.[0-9]+)?)%").v | tonumber) as $raw |
                (($r.MemPerc // "0%") | capture("(?<v>[0-9]+(\\.[0-9]+)?)%").v | tonumber) as $mem |
                {container:$t.container, service:$t.service, role:$t.role,
                 cpuRawPercent:$raw, cpuQuotaCores:$t.cpuQuotaCores,
                 cpuQuotaPercent: (($raw / $t.cpuQuotaCores * 1000000 | round) / 1000000),
                 cpuPercent: (($raw / $t.cpuQuotaCores * 1000000 | round) / 1000000),
                 memoryPercent:$mem, memoryUsage:($r.MemUsage // ""),
                 netIo:($r.NetIO // ""), blockIo:($r.BlockIO // ""), pids:($r.PIDs // "")}
            end ]'
}

get_rocketmq_backlog() {
    local raw
    if ! raw=$(curl_no_proxy --connect-timeout 3 --max-time 5 -fsS \
        'http://localhost:9090/api/v1/query?query=rocketmq_group_diff' 2>/dev/null); then
        echo '[]'
        return 0
    fi
    jq -c '[.data.result[]? | {
        topic:(.metric.topic // ""),
        group:(.metric.group // .metric.consumerGroup // ""),
        broker:(.metric.brokerName // .metric.instance // null),
        messages:(.value[1] | tonumber)}]' <<<"$raw" 2>/dev/null || echo '[]'
}

for container in "${FIXED_CONTAINERS[@]}"; do
    wait_container_healthy "$container" 30
done
RESOURCE_TARGETS=$(get_resource_targets)
if [[ $(jq '[.[] | select(.role == "video-service")] | length' <<<"$RESOURCE_TARGETS") -ne 1 ]]; then
    echo 'Expected exactly one bilibili-video-service resource target' >&2
    exit 1
fi
target_summary=$(jq -r 'map("\(.role)=\(.container):\(.cpuQuotaCores)cpu") | join(", ")' <<<"$RESOURCE_TARGETS")
echo "[loadtest] resource targets: $target_summary"

# Prometheus owns the canonical RocketMQ lag metric. The application stack is
# prepared by the Compose E2E phase.
compose up --detach prometheus rocketmq-exporter >/dev/null
wait_container_healthy bilibili-prometheus 60
sleep 20

run_id="write-slo-$(date +%Y%m%d-%H%M%S)"
summary_name="$run_id-k6.json"
summary_path="$RESULTS_DIRECTORY/$summary_name"
output_path="$RESULTS_DIRECTORY/$run_id-k6.out.log"
error_path="$RESULTS_DIRECTORY/$run_id-k6.err.log"
if [[ -z "$REPORT_PATH" ]]; then
    REPORT_PATH="$RESULTS_DIRECTORY/$run_id-report.json"
fi
markdown_path="${REPORT_PATH%.json}.md"
container_summary_path="/results/$summary_name"

SAMPLES='[]'
add_performance_sample() {
    local resources mq stamp
    resources=$(get_container_resources "$RESOURCE_TARGETS") || return 1
    mq=$(get_rocketmq_backlog)
    stamp=$(utc_timestamp)
    SAMPLES=$(jq --arg at "$stamp" --argjson resources "$resources" --argjson mq "$mq" \
        '. + [{at:$at, resources:$resources, mqBacklog:$mq}]' <<<"$SAMPLES")
}

k6_command=(docker run --rm --user "$(id -u):$(id -g)" --add-host=host.docker.internal:host-gateway
    -e "BASE_URL=$BASE_URL"
    -e "VIDEO_ID=$VIDEO_ID"
    -e "DURATION=$DURATION"
    -e "PLAYBACK_RATE=$PLAYBACK_RATE"
    -e "DANMU_RATE=$DANMU_RATE"
    -e "INTERACTION_RATE=$INTERACTION_RATE"
    -e "RUN_ID=$run_id"
    -e "PLAYBACK_P95_MS=$(jq -r '.slo.playback.p95Ms' <<<"$SLO_CONFIG_JSON")"
    -e "DANMU_P95_MS=$(jq -r '.slo.danmu.p95Ms' <<<"$SLO_CONFIG_JSON")"
    -e "INTERACTION_P95_MS=$(jq -r '.slo.interaction.p95Ms' <<<"$SLO_CONFIG_JSON")"
    -e "PLAYBACK_MAX_ERROR_RATE=$(jq -r '.slo.playback.maxErrorRate' <<<"$SLO_CONFIG_JSON")"
    -e "DANMU_MAX_ERROR_RATE=$(jq -r '.slo.danmu.maxErrorRate' <<<"$SLO_CONFIG_JSON")"
    -e "INTERACTION_MAX_ERROR_RATE=$(jq -r '.slo.interaction.maxErrorRate' <<<"$SLO_CONFIG_JSON")"
    -v "$REPO_ROOT/loadtest:/scripts"
    -v "$RESULTS_DIRECTORY:/results"
    grafana/k6 run "--summary-export=$container_summary_path" /scripts/write-baseline.js)

add_performance_sample
"${k6_command[@]}" >"$output_path" 2>"$error_path" &
k6_pid=$!
trap 'kill "$k6_pid" 2>/dev/null || true' EXIT
while kill -0 "$k6_pid" 2>/dev/null; do
    sleep "$SAMPLE_INTERVAL_SECONDS"
    kill -0 "$k6_pid" 2>/dev/null || break
    add_performance_sample
done
set +e
wait "$k6_pid"
k6_exit=$?
set -e
add_performance_sample

if [[ ! -f "$summary_path" ]]; then
    echo "k6 did not produce its summary export: $summary_path" >&2
    exit 1
fi

metric_p95() {
    jq -r --arg m "$1" '(.metrics[$m].values["p(95)"] // .metrics[$m]["p(95)"] // empty)' "$summary_path"
}
metric_rate() {
    jq -r --arg m "$1" '(.metrics[$m].values.rate // .metrics[$m].values.value // .metrics[$m].rate // .metrics[$m].value // empty)' "$summary_path"
}

p95_playback=$(metric_p95 write_slo_playback_latency)
rate_playback=$(metric_rate write_slo_playback_failure)
p95_danmu=$(metric_p95 write_slo_danmu_latency)
rate_danmu=$(metric_rate write_slo_danmu_failure)
p95_interaction=$(metric_p95 write_slo_interaction_latency)
rate_interaction=$(metric_rate write_slo_interaction_failure)

slo_results=$(jq -n --argjson cfg "$SLO_CONFIG_JSON" \
    --argjson p95p "$(json_number_or_null "$p95_playback")" \
    --argjson ratep "$(json_number_or_null "$rate_playback")" \
    --argjson p95d "$(json_number_or_null "$p95_danmu")" \
    --argjson rated "$(json_number_or_null "$rate_danmu")" \
    --argjson p95i "$(json_number_or_null "$p95_interaction")" \
    --argjson ratei "$(json_number_or_null "$rate_interaction")" \
    '[
        {path:"upload", metric:"single Compose E2E duration (ms)", actual:null, limit:$cfg.slo.upload.maxDurationMs, passed:null},
        {path:"transcode", metric:"single Compose E2E duration (ms)", actual:null, limit:$cfg.slo.transcode.maxDurationMs, passed:null},
        {path:"playback", metric:"k6 p95 (ms)", actual:$p95p, limit:$cfg.slo.playback.p95Ms, passed:false},
        {path:"playback", metric:"k6 business error rate", actual:$ratep, limit:$cfg.slo.playback.maxErrorRate, passed:false},
        {path:"danmu", metric:"k6 p95 (ms)", actual:$p95d, limit:$cfg.slo.danmu.p95Ms, passed:false},
        {path:"danmu", metric:"k6 business error rate", actual:$rated, limit:$cfg.slo.danmu.maxErrorRate, passed:false},
        {path:"interaction", metric:"k6 p95 (ms)", actual:$p95i, limit:$cfg.slo.interaction.p95Ms, passed:false},
        {path:"interaction", metric:"k6 business error rate", actual:$ratei, limit:$cfg.slo.interaction.maxErrorRate, passed:false}
    ]')

if [[ -n "$E2E_REPORT_PATH" && -f "$E2E_REPORT_PATH" ]]; then
    for path in upload transcode; do
        actual=$(jq -r --arg p "$path" '.stages[$p].durationMs // empty' "$E2E_REPORT_PATH")
        passed=$(jq -r --arg p "$path" '.stages[$p].passed // false' "$E2E_REPORT_PATH")
        slo_results=$(jq --arg p "$path" --argjson a "$(json_number_or_null "$actual")" --argjson ps "$passed" \
            'map(if .path == $p and (.metric | startswith("single Compose")) then .actual = $a | .passed = $ps else . end)' \
            <<<"$slo_results")
    done
fi
slo_results=$(jq 'map(if (.metric | startswith("k6 ")) then .passed = (.actual != null and .actual <= .limit) else . end)' \
    <<<"$slo_results")

resource_peaks=$(jq '[.[].resources[]] | group_by(.container) | map(
    . as $group | $group[0] as $first | {
        container:$first.container, service:$first.service, role:$first.role,
        cpuQuotaCores:$first.cpuQuotaCores,
        maxCpuRawPercent:([$group[].cpuRawPercent] | max),
        maxCpuQuotaPercent:([$group[].cpuQuotaPercent] | max),
        maxCpuPercent:([$group[].cpuQuotaPercent] | max),
        maxMemoryPercent:([$group[].memoryPercent] | max)
    })' <<<"$SAMPLES")
resource_peaks=$(jq --argjson cfg "$SLO_CONFIG_JSON" 'map(
    . as $peak |
    ($cfg.slo.resources.containerLimits[$peak.container] // {}) as $override |
    . + {
        maxCpuLimit: ($override.maxCpuQuotaPercent // $override.maxCpuPercent // $cfg.slo.resources.maxCpuQuotaPercent // $cfg.slo.resources.maxCpuPercent),
        maxCpuQuotaLimit: ($override.maxCpuQuotaPercent // $override.maxCpuPercent // $cfg.slo.resources.maxCpuQuotaPercent // $cfg.slo.resources.maxCpuPercent),
        maxMemoryLimit: ($override.maxMemoryPercent // $cfg.slo.resources.maxMemoryPercent)
    })' <<<"$resource_peaks")
resource_role_peaks=$(jq '[.[].resources[]] | group_by(.role) | map({
    role:.[0].role,
    containers:([.[].container] | unique),
    maxCpuRawPercent:([.[].cpuRawPercent] | max),
    maxCpuQuotaPercent:([.[].cpuQuotaPercent] | max),
    maxMemoryPercent:([.[].memoryPercent] | max)
})' <<<"$SAMPLES")
mq_backlog_peaks=$(jq '[.[].mqBacklog[]] | group_by([.topic, .group]) | map({
    topic:.[0].topic, group:.[0].group, maxMessages:([.[].messages] | max)
})' <<<"$SAMPLES")

resource_breaches=$(jq '[.[] | select((.maxCpuQuotaPercent > .maxCpuQuotaLimit) or (.maxMemoryPercent > .maxMemoryLimit))]' <<<"$resource_peaks")
max_mq_messages=$(jq -r '.slo.mqBacklog.maxMessages' <<<"$SLO_CONFIG_JSON")
backlog_breaches=$(jq --argjson max "$max_mq_messages" '[.[] | select(.maxMessages > $max)]' <<<"$mq_backlog_peaks")
mq_metric_observed=$(jq 'length > 0' <<<"$mq_backlog_peaks")
http_error_rate=$(metric_rate http_req_failed)

k6_exit_passed=false
[[ $k6_exit -eq 0 ]] && k6_exit_passed=true
k6_passed=false
if [[ "$k6_exit_passed" == true && -n "$http_error_rate" ]] && \
    awk -v rate="$http_error_rate" 'BEGIN { exit !(rate <= 0.005) }'; then
    k6_passed=true
fi
all_stage_slos_passed=$(jq 'all(.[]; .passed == true)' <<<"$slo_results")
passed=false
if [[ "$k6_passed" == true && "$all_stage_slos_passed" == true ]] && \
    [[ $(jq 'length' <<<"$resource_breaches") -eq 0 ]] && \
    [[ $(jq 'length' <<<"$backlog_breaches") -eq 0 ]] && \
    [[ "$REQUIRE_MQ_METRICS" != true || "$mq_metric_observed" == true ]]; then
    passed=true
fi

jq -n --arg generatedAt "$(utc_timestamp)" --argjson passed "$passed" \
    --argjson videoId "$VIDEO_ID" --arg duration "$DURATION" \
    --argjson playbackRate "$PLAYBACK_RATE" --argjson danmuRate "$DANMU_RATE" \
    --argjson interactionRate "$INTERACTION_RATE" --argjson sampleInterval "$SAMPLE_INTERVAL_SECONDS" \
    --argjson k6Passed "$k6_passed" --argjson k6ExitCode "$k6_exit" \
    --arg summaryPath "$summary_path" --arg outputPath "$output_path" --arg errorPath "$error_path" \
    --argjson httpErrorRate "$(json_number_or_null "$http_error_rate")" \
    --argjson businessErrorRate "$(json_number_or_null "$(metric_rate write_slo_business_failure)")" \
    --arg e2eReportPath "$E2E_REPORT_PATH" --argjson sloResults "$slo_results" \
    --argjson resourceTargets "$RESOURCE_TARGETS" --argjson resourcePeaks "$resource_peaks" \
    --argjson resourceRolePeaks "$resource_role_peaks" --argjson resourceBreaches "$resource_breaches" \
    --argjson mqBacklogPeaks "$mq_backlog_peaks" --argjson mqBacklogBreaches "$backlog_breaches" \
    --argjson mqMetricObserved "$mq_metric_observed" --argjson samples "$SAMPLES" \
    '{schemaVersion:2, type:"write-path-slo", generatedAt:$generatedAt, passed:$passed, videoId:$videoId,
      workload:{duration:$duration, playbackRate:$playbackRate, danmuRate:$danmuRate,
                interactionRate:$interactionRate, sampleIntervalSeconds:$sampleInterval},
      k6:{passed:$k6Passed, exitCode:$k6ExitCode, summaryPath:$summaryPath, outputPath:$outputPath,
          errorPath:$errorPath, httpErrorRate:$httpErrorRate, businessErrorRate:$businessErrorRate},
      e2eReportPath:$e2eReportPath, sloResults:$sloResults, resourceTargets:$resourceTargets,
      resourcePeaks:$resourcePeaks, resourceRolePeaks:$resourceRolePeaks,
      resourceBreaches:$resourceBreaches, mqBacklogPeaks:$mqBacklogPeaks,
      mqBacklogBreaches:$mqBacklogBreaches, mqMetricObserved:$mqMetricObserved, samples:$samples}' \
    > "$REPORT_PATH"

{
    echo '# 写链路 SLO 与资源曲线报告'
    echo
    echo "- 生成时间：$(jq -r '.generatedAt' "$REPORT_PATH")"
    echo "- 临时视频：$VIDEO_ID"
    echo "- k6 结果：$k6_passed"
    echo "- 总体结果：$passed"
    echo
    echo '## SLO 结果'
    echo
    echo '| 链路 | 指标 | 实际 | 门槛 | 结果 |'
    echo '| --- | --- | ---: | ---: | --- |'
    jq -r '.sloResults[] | "| \(.path) | \(.metric) | \(.actual // "-") | \(.limit) | \(.passed) |"' "$REPORT_PATH"
    echo
    echo '## 资源峰值'
    echo
    echo '| 角色 | 容器 | 原始 CPU 峰值 | 配额 CPU 峰值/门槛 | 内存峰值/门槛 |'
    echo '| --- | --- | ---: | ---: | ---: |'
    jq -r '.resourcePeaks[] | "| \(.role) | \(.container) (\(.cpuQuotaCores) CPU) | \(.maxCpuRawPercent)% | \(.maxCpuQuotaPercent)% / \(.maxCpuLimit)% | \(.maxMemoryPercent)% / \(.maxMemoryLimit)% |"' "$REPORT_PATH"
    echo
    echo '### 角色汇总'
    echo
    echo '| 角色 | 容器 | 原始 CPU 峰值 | 配额 CPU 峰值 | 内存峰值 |'
    echo '| --- | --- | ---: | ---: | ---: |'
    jq -r '.resourceRolePeaks[] | "| \(.role) | \(.containers | join(", ")) | \(.maxCpuRawPercent)% | \(.maxCpuQuotaPercent)% | \(.maxMemoryPercent)% |"' "$REPORT_PATH"
    echo
    echo '## RocketMQ 积压峰值'
    echo
    echo '| Topic | Consumer group | 峰值积压 |'
    echo '| --- | --- | ---: |'
    jq -r '.mqBacklogPeaks[] | "| \(.topic) | \(.group) | \(.maxMessages) |"' "$REPORT_PATH"
    echo
    echo '完整时序曲线、k6 汇总与 Compose E2E 分阶段结果位于同目录 JSON 文件。'
} > "$markdown_path"

echo "[loadtest] report=$markdown_path passed=$passed mqMetricObserved=$mq_metric_observed"

if [[ "$passed" != true ]]; then
    echo "Write-path SLO validation failed. See $markdown_path" >&2
    exit 1
fi
