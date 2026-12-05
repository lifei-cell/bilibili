#!/usr/bin/env bash
# Full release validation for Linux/WSL: backend verify, real Compose journey,
# optional browser journey, write-path SLO and test-data cleanup.
#
# Usage:
#   scripts/verification/release-validation.sh [options]
#
# Options:
#   --skip-backend-verify   Skip the Maven clean verify gate.
#   --run-fault-drill       Include RocketMQ/Redis/Elasticsearch outages.
#   --run-browser-e2e       Run the real Playwright browser journey.
#   --keep-running          Leave Compose services running after the run.
#   --allow-dirty           Run with uncommitted changes; the report records it.
#   --admin-token TOKEN     Operations API token.
#   --slo-config-path PATH  Write-path SLO config (default loadtest/write-slo.json).
#   --results-directory DIR Results root (default loadtest/results).
#   --duration VALUE        k6 duration override, e.g. 2m.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../e2e/common.sh
source "$SCRIPT_DIR/../e2e/common.sh"

SKIP_BACKEND_VERIFY=false
RUN_FAULT_DRILL=false
RUN_BROWSER_E2E=false
KEEP_RUNNING=false
ALLOW_DIRTY=false
ADMIN_TOKEN='change-me-in-production'
SLO_CONFIG_PATH="$REPO_ROOT/loadtest/write-slo.json"
RESULTS_DIRECTORY="$REPO_ROOT/loadtest/results"
DURATION=''

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-backend-verify) SKIP_BACKEND_VERIFY=true; shift ;;
        --run-fault-drill) RUN_FAULT_DRILL=true; shift ;;
        --run-browser-e2e) RUN_BROWSER_E2E=true; shift ;;
        --keep-running) KEEP_RUNNING=true; shift ;;
        --allow-dirty) ALLOW_DIRTY=true; shift ;;
        --admin-token) ADMIN_TOKEN="$2"; shift 2 ;;
        --slo-config-path) SLO_CONFIG_PATH="$2"; shift 2 ;;
        --results-directory) RESULTS_DIRECTORY="$2"; shift 2 ;;
        --duration) DURATION="$2"; shift 2 ;;
        -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
        *) echo "Unknown argument: $1" >&2; exit 2 ;;
    esac
done

if [[ ! -f "$SLO_CONFIG_PATH" ]]; then
    echo "Write-path SLO configuration does not exist: $SLO_CONFIG_PATH" >&2
    exit 1
fi

SERVICES=(bilibili-gateway bilibili-user-service bilibili-video-service
    bilibili-danmu-service bilibili-social-service bilibili-search-service bilibili-canal-service)
INFRASTRUCTURE=(mysql redis nacos rocketmq-namesrv rocketmq-broker
    elasticsearch minio canal prometheus rocketmq-exporter)

timestamp=$(date +%Y%m%d-%H%M%S)
RUN_DIRECTORY="$RESULTS_DIRECTORY/release-validation-$timestamp"
mkdir -p "$RUN_DIRECTORY"
CONTEXT_PATH="$RUN_DIRECTORY/e2e-context.json"
E2E_REPORT_PATH="$RUN_DIRECTORY/compose-e2e-slo.json"
WRITE_REPORT_PATH="$RUN_DIRECTORY/write-slo.json"
RELEASE_REPORT_PATH="$RUN_DIRECTORY/release-validation.json"
ENVIRONMENT_REPORT_PATH="$RUN_DIRECTORY/environment.json"
COMPOSE_CONFIG_PATH="$RUN_DIRECTORY/compose-config.yml"
E2E_SCRIPT="$REPO_ROOT/scripts/e2e/reliability-e2e.sh"
BROWSER_SCRIPT="$REPO_ROOT/scripts/e2e/browser-e2e.sh"
WRITE_SLO_SCRIPT="$REPO_ROOT/scripts/loadtest/run-write-slo.sh"
RESOURCE_TEST_SCRIPT="$REPO_ROOT/scripts/loadtest/test-resource-normalization.sh"

declare -A STEPS=(
    [environment]=NOT_RUN
    [resourceNormalization]=NOT_RUN
    [backendVerify]=NOT_RUN
    [composeE2e]=NOT_RUN
    [browserE2e]=NOT_RUN
    [writeSlo]=NOT_RUN
    [cleanup]=NOT_RUN
)
ACTIVE_STEP=''
FAILURE=''
OVERALL_PASSED=false
REVISION=''
BRANCH=''
WORKTREE_CLEAN=false
BACKEND_SUMMARY_JSON='null'

write_release_report() {
    local env_resource="${STEPS[resourceNormalization]}" backend="${STEPS[backendVerify]}"
    local compose_e2e="${STEPS[composeE2e]}" browser="${STEPS[browserE2e]}"
    local write_slo="${STEPS[writeSlo]}" cleanup="${STEPS[cleanup]}"
    jq -n --arg generatedAt "$(utc_timestamp)" --argjson passed "$OVERALL_PASSED" \
        --arg failure "$FAILURE" --arg revision "$REVISION" --arg branch "$BRANCH" \
        --argjson worktreeClean "$WORKTREE_CLEAN" \
        --arg environment "${STEPS[environment]}" --arg resourceNormalization "$env_resource" \
        --arg backendVerify "$backend" --arg composeE2e "$compose_e2e" \
        --arg browserE2e "$browser" --arg writeSlo "$write_slo" --arg cleanup "$cleanup" \
        --argjson backendTestSummary "$BACKEND_SUMMARY_JSON" \
        --arg environmentReport "$(basename "$ENVIRONMENT_REPORT_PATH")" \
        --arg composeConfig "$(basename "$COMPOSE_CONFIG_PATH")" \
        --arg composeE2eReport "$(basename "$E2E_REPORT_PATH")" \
        --arg writeSloReport "$(basename "$WRITE_REPORT_PATH")" \
        '{schemaVersion:2, type:"release-validation", generatedAt:$generatedAt, passed:$passed,
          failure:$failure, revision:$revision, branch:$branch, worktreeClean:$worktreeClean,
          steps:{environment:$environment, resourceNormalization:$resourceNormalization,
                 backendVerify:$backendVerify, composeE2e:$composeE2e, browserE2e:$browserE2e,
                 writeSlo:$writeSlo, cleanup:$cleanup},
          backendTestSummary:$backendTestSummary, environmentReport:$environmentReport,
          composeConfig:$composeConfig, composeE2eReport:$composeE2eReport,
          writeSloReport:$writeSloReport}' > "$RELEASE_REPORT_PATH"
}

on_exit() {
    local status=$?
    set +e
    trap - EXIT
    if [[ $status -ne 0 && -z "$FAILURE" ]]; then
        FAILURE="step ${ACTIVE_STEP:-unknown} failed with exit code $status"
    fi
    if [[ -n "$ACTIVE_STEP" && "${STEPS[$ACTIVE_STEP]:-NOT_RUN}" == NOT_RUN ]]; then
        STEPS[$ACTIVE_STEP]="FAILED: $FAILURE"
    fi

    if [[ -f "$CONTEXT_PATH" ]]; then
        if bash "$E2E_SCRIPT" --cleanup-context-path "$CONTEXT_PATH" --admin-token "$ADMIN_TOKEN"; then
            STEPS[cleanup]=PASSED
        else
            STEPS[cleanup]="FAILED: test-data cleanup"
            if [[ -z "$FAILURE" ]]; then FAILURE='test-data cleanup failed'; fi
            OVERALL_PASSED=false
        fi
    elif [[ "${STEPS[composeE2e]}" == PASSED ]]; then
        STEPS[cleanup]=SKIPPED
    fi

    if [[ "$KEEP_RUNNING" != true ]]; then
        compose stop "${SERVICES[@]}" "${INFRASTRUCTURE[@]}" >/dev/null 2>&1 || \
            echo '[release] service stop needs attention' >&2
    fi
    write_release_report
    echo "[release] report=$RELEASE_REPORT_PATH passed=$OVERALL_PASSED"
    exit "$status"
}
trap on_exit EXIT

ACTIVE_STEP=environment
REVISION=$(git rev-parse HEAD)
BRANCH=$(git branch --show-current || true)
worktree_status=$(git status --porcelain=v1 --untracked-files=all)
if [[ -n "$worktree_status" ]]; then
    WORKTREE_CLEAN=false
    if [[ "$ALLOW_DIRTY" != true ]]; then
        FAILURE="Release validation requires a clean worktree (use --allow-dirty only for non-application changes):"$'\n'"$worktree_status"
        echo "$FAILURE" >&2
        exit 1
    fi
else
    WORKTREE_CLEAN=true
fi

docker_version=$(docker version --format '{{.Client.Version}}|{{.Server.Version}}|{{.Server.Os}}|{{.Server.Arch}}')
IFS='|' read -r docker_client docker_server docker_os docker_arch <<<"$docker_version"

# Prefer a locally available MinIO image so the Compose override and
# Testcontainers do not depend on a slow or unavailable registry pull.
if [[ -z "${MINIO_TEST_IMAGE:-}" ]]; then
    for candidate in \
        'quay.io/minio/minio:RELEASE.2024-12-13T22-19-12Z' \
        'bilibili-test-minio:68b004a48f41'; do
        if docker image inspect "$candidate" >/dev/null 2>&1; then
            export MINIO_TEST_IMAGE="$candidate"
            break
        fi
    done
    if [[ -z "${MINIO_TEST_IMAGE:-}" ]]; then
        # shellcheck disable=SC1091
        source "$REPO_ROOT/scripts/e2e/prepare-minio-test-image.sh" >/dev/null
    fi
fi

compose config > "$COMPOSE_CONFIG_PATH"
maven_version=$(mvn --version 2>&1 | head -n 1)
java_version=$(java -version 2>&1 | head -n 1)

jq -n --arg generatedAt "$(utc_timestamp)" --arg revision "$REVISION" --arg branch "$BRANCH" \
    --argjson worktreeClean "$WORKTREE_CLEAN" \
    --arg os "$(uname -srm)" --arg architecture "$(uname -m)" --argjson processorCount "$(nproc)" \
    --arg bashVersion "$BASH_VERSION" --arg dockerClient "$docker_client" \
    --arg dockerServer "$docker_server" --arg dockerOs "$docker_os" --arg dockerArch "$docker_arch" \
    --arg maven "$maven_version" --arg java "$java_version" \
    --arg gatewayHostPort "${GATEWAY_HOST_PORT:-8080}" \
    --arg composeConfig "$(basename "$COMPOSE_CONFIG_PATH")" \
    '{schemaVersion:1, generatedAt:$generatedAt, revision:$revision, branch:$branch,
      worktreeClean:$worktreeClean, gatewayHostPort:$gatewayHostPort,
      host:{os:$os, architecture:$architecture,
      processorCount:$processorCount, bash:$bashVersion},
      tools:{docker:{clientVersion:$dockerClient, serverVersion:$dockerServer,
      serverOs:$dockerOs, serverArchitecture:$dockerArch}, maven:$maven, java:$java},
      composeConfig:$composeConfig}' > "$ENVIRONMENT_REPORT_PATH"
STEPS[environment]=PASSED
ACTIVE_STEP=''

ACTIVE_STEP=resourceNormalization
echo '[release] CPU quota normalization checks'
bash "$RESOURCE_TEST_SCRIPT"
STEPS[resourceNormalization]=PASSED
ACTIVE_STEP=''

if [[ "$SKIP_BACKEND_VERIFY" == true ]]; then
    STEPS[backendVerify]=SKIPPED
else
    ACTIVE_STEP=backendVerify
    echo '[release] Backend verify'
    mvn -s .mvn/settings.xml --batch-mode --no-transfer-progress clean verify -Dtranscode.fault.matrix=true
    BACKEND_SUMMARY_JSON=$(python3 -I - "$REPO_ROOT" <<'PY'
import glob
import os
import sys
import xml.etree.ElementTree as ET

root = sys.argv[1]
markers = (os.sep + 'target' + os.sep + 'surefire-reports' + os.sep,
           os.sep + 'target' + os.sep + 'failsafe-reports' + os.sep)
reports = tests = failures = errors = skipped = 0
for path in glob.glob(os.path.join(root, '**', 'TEST-*.xml'), recursive=True):
    if not any(marker in path for marker in markers):
        continue
    try:
        suite = ET.parse(path).getroot()
    except ET.ParseError:
        continue
    reports += 1
    tests += int(suite.get('tests', 0))
    failures += int(suite.get('failures', 0))
    errors += int(suite.get('errors', 0))
    skipped += int(suite.get('skipped', 0))
print(f'{{"reports":{reports},"tests":{tests},"failures":{failures},"errors":{errors},"skipped":{skipped}}}')
PY
)
    if [[ $(jq -r '.tests' <<<"$BACKEND_SUMMARY_JSON") -le 0 || \
          $(jq -r '.failures' <<<"$BACKEND_SUMMARY_JSON") -ne 0 || \
          $(jq -r '.errors' <<<"$BACKEND_SUMMARY_JSON") -ne 0 || \
          $(jq -r '.skipped' <<<"$BACKEND_SUMMARY_JSON") -ne 0 ]]; then
        FAILURE="Backend test summary gate failed: $BACKEND_SUMMARY_JSON"
        echo "$FAILURE" >&2
        exit 1
    fi
    STEPS[backendVerify]=PASSED
    ACTIVE_STEP=''
fi

ACTIVE_STEP=composeE2e
echo '[release] Compose write-path E2E'
e2e_args=(--skip-build --keep-running --keep-test-data
    --context-path "$CONTEXT_PATH" --slo-config-path "$SLO_CONFIG_PATH"
    --slo-report-path "$E2E_REPORT_PATH" --admin-token "$ADMIN_TOKEN")
if [[ "$RUN_FAULT_DRILL" == true ]]; then
    e2e_args+=(--run-fault-drill)
fi
bash "$E2E_SCRIPT" "${e2e_args[@]}"
STEPS[composeE2e]=PASSED
ACTIVE_STEP=''

if [[ "$RUN_BROWSER_E2E" == true ]]; then
    ACTIVE_STEP=browserE2e
    echo '[release] Real browser journey'
    bash "$BROWSER_SCRIPT"
    STEPS[browserE2e]=PASSED
    ACTIVE_STEP=''
else
    STEPS[browserE2e]=SKIPPED
fi

ACTIVE_STEP=writeSlo
video_id=$(jq -r '.videoId' "$CONTEXT_PATH")
echo "[release] Write-path load test videoId=$video_id"
slo_args=(--video-id "$video_id" --slo-config-path "$SLO_CONFIG_PATH"
    --results-directory "$RUN_DIRECTORY" --e2e-report-path "$E2E_REPORT_PATH"
    --report-path "$WRITE_REPORT_PATH")
if [[ -n "$DURATION" ]]; then
    slo_args+=(--duration "$DURATION")
fi
bash "$WRITE_SLO_SCRIPT" "${slo_args[@]}"
STEPS[writeSlo]=PASSED
ACTIVE_STEP=''
OVERALL_PASSED=true
