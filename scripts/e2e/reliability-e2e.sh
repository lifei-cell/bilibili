#!/usr/bin/env bash
# Real Compose reliability E2E: upload, transcode, publish, playback, search,
# interactions, danmu, creator analytics and optional dependency fault drill.
#
# Usage:
#   scripts/e2e/reliability-e2e.sh [options]
#
# Options:
#   --skip-build            Do not run `mvn -DskipTests package` first.
#   --run-fault-drill       Stop/start RocketMQ, Redis and Elasticsearch.
#   --keep-running          Leave Compose services running after the journey.
#   --keep-test-data        Keep the created video and write context JSON.
#   --context-path PATH     Context JSON path used with --keep-test-data.
#   --cleanup-context-path PATH
#                           Clean up test data from a previous context and exit.
#   --slo-config-path PATH  Write-path SLO config (default loadtest/write-slo.json).
#   --slo-report-path PATH  Compose E2E stage report JSON.
#   --admin-token TOKEN     Operations API token.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"
# shellcheck source=fault-drill.sh
source "$SCRIPT_DIR/fault-drill.sh"

SKIP_BUILD=false
RUN_FAULT_DRILL=false
KEEP_RUNNING=false
KEEP_TEST_DATA=false
CONTEXT_PATH=''
CLEANUP_CONTEXT_PATH=''
SLO_CONFIG_PATH="$REPO_ROOT/loadtest/write-slo.json"
SLO_REPORT_PATH=''
ADMIN_TOKEN='change-me-in-production'

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-build) SKIP_BUILD=true; shift ;;
        --run-fault-drill) RUN_FAULT_DRILL=true; shift ;;
        --keep-running) KEEP_RUNNING=true; shift ;;
        --keep-test-data) KEEP_TEST_DATA=true; shift ;;
        --context-path) CONTEXT_PATH="$2"; shift 2 ;;
        --cleanup-context-path) CLEANUP_CONTEXT_PATH="$2"; shift 2 ;;
        --slo-config-path) SLO_CONFIG_PATH="$2"; shift 2 ;;
        --slo-report-path) SLO_REPORT_PATH="$2"; shift 2 ;;
        --admin-token) ADMIN_TOKEN="$2"; shift 2 ;;
        -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
        *) echo "Unknown argument: $1" >&2; exit 2 ;;
    esac
done

if [[ ! -f "$SLO_CONFIG_PATH" ]]; then
    echo "Write-path SLO configuration does not exist: $SLO_CONFIG_PATH" >&2
    exit 1
fi
SLO_CONFIG_JSON=$(cat "$SLO_CONFIG_PATH")
UPLOAD_MAX_MS=$(jq -r '.slo.upload.maxDurationMs' <<<"$SLO_CONFIG_JSON")
TRANSCODE_MAX_MS=$(jq -r '.slo.transcode.maxDurationMs' <<<"$SLO_CONFIG_JSON")

remove_e2e_test_data() {
    local video_id="$1" danmu_id="$2" file_md5="$3" upload_id="$4" creator_user_id="$5"
    local cleanup_sql
    cleanup_sql="delete from mq_consumed_message where topic='video-view' and message_key like '${video_id}:%'; delete from mq_consumed_message where topic='danmu-persist' and message_key='$danmu_id'; delete i from mq_consumed_message i join reliable_event_outbox o on i.topic=o.topic and i.message_key=o.event_id where o.aggregate_id='$video_id'; delete from reliable_event_outbox where aggregate_id='$video_id' or (aggregate_type='danmu' and aggregate_id='$danmu_id'); delete from content_report where target_type='VIDEO' and target_id=$video_id; delete from content_audit_log where target_type='VIDEO' and target_id=$video_id; delete from content_risk_event where target_type='VIDEO' and target_id=$video_id; delete from creator_analytics_dirty_day where creator_id=$creator_user_id; delete from creator_video_daily_stats where video_id=$video_id; delete from video_view_event where video_id=$video_id; delete from danmu where video_id=$video_id; delete from comment where video_id=$video_id; delete from user_like where target_type=1 and target_id=$video_id; delete from collection where video_id=$video_id; delete from video_stats where video_id=$video_id; delete from video where id=$video_id; delete from video_transcode_task where file_md5='$file_md5'; delete from file_chunk where file_md5='$file_md5'; delete from direct_upload_session where upload_id='$upload_id';"
    docker exec -e MYSQL_PWD=root bilibili-mysql mysql -uroot bilibili -e "$cleanup_sql" >/dev/null

    docker run --rm --network bilibili-net --entrypoint sh "$MINIO_CLIENT_IMAGE" -c \
        "mc alias set local http://minio:9000 minioadmin minioadmin >/dev/null; mc rm --force local/videos/source/direct/$creator_user_id/$upload_id.mp4 local/videos/source/$file_md5.mp4 local/tmp/$upload_id/0 >/dev/null 2>&1 || true; mc rm --recursive --force local/videos/play/$file_md5 >/dev/null 2>&1 || true" >/dev/null

    API_TIMEOUT=120 api_request POST 'http://localhost:8086/api/admin/reliability/es/rebuild' '' \
        "X-Admin-Token: $ADMIN_TOKEN" >/dev/null
    # Business cleanup itself emits CDC delete events. Let Canal consume them,
    # then remove only audit rows whose payload points at this video.
    sleep 3
    local cdc_scope
    cdc_scope="(json_unquote(json_extract(payload, '\$.table'))='video' and json_unquote(json_extract(payload, '\$.data.id'))='$video_id') or (json_unquote(json_extract(payload, '\$.table'))='video_stats' and json_unquote(json_extract(payload, '\$.data.video_id'))='$video_id') or (json_unquote(json_extract(payload, '\$.table'))='user_like' and json_unquote(json_extract(payload, '\$.data.target_id'))='$video_id')"
    local audit_cleanup_sql
    audit_cleanup_sql="delete i from mq_consumed_message i join reliable_event_outbox o on i.topic=o.topic and i.message_key=o.event_id where $cdc_scope; delete from reliable_event_outbox where $cdc_scope;"
    docker exec -e MYSQL_PWD=root bilibili-mysql mysql -uroot bilibili -e "$audit_cleanup_sql" >/dev/null
}

if [[ -n "$CLEANUP_CONTEXT_PATH" ]]; then
    if [[ ! -f "$CLEANUP_CONTEXT_PATH" ]]; then
        echo "E2E context does not exist: $CLEANUP_CONTEXT_PATH" >&2
        exit 1
    fi
    video_id=$(jq -r '.videoId' "$CLEANUP_CONTEXT_PATH")
    danmu_id=$(jq -r '.danmuId' "$CLEANUP_CONTEXT_PATH")
    file_md5=$(jq -r '.fileMd5' "$CLEANUP_CONTEXT_PATH")
    upload_id=$(jq -r '.uploadId' "$CLEANUP_CONTEXT_PATH")
    creator_user_id=$(jq -r '.creatorUserId' "$CLEANUP_CONTEXT_PATH")
    remove_e2e_test_data "$video_id" "$danmu_id" "$file_md5" "$upload_id" "$creator_user_id"
    rm -f "$CLEANUP_CONTEXT_PATH"
    echo "[e2e] CLEANUP PASS videoId=$video_id"
    exit 0
fi

if [[ "$KEEP_TEST_DATA" == true && -z "$CONTEXT_PATH" ]]; then
    echo '--keep-test-data requires --context-path so temporary test data can be cleaned safely' >&2
    exit 2
fi

SERVICES=(bilibili-gateway bilibili-user-service bilibili-video-service
    bilibili-danmu-service bilibili-social-service bilibili-search-service bilibili-canal-service)
INFRASTRUCTURE=(mysql redis nacos rocketmq-namesrv rocketmq-broker elasticsearch minio canal)

TEMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/bilibili-reliability-e2e-XXXXXX")
VIDEO_ID=0
DANMU_ID=0
FILE_MD5=''
UPLOAD_ID=''
CREATOR_USER_ID=0
STARTED=false
RUN_SUCCEEDED=false
RUN_ERROR=''
STAGES='{}'
TRANSCODE_JSON=''

record_stage() {
    local name="$1" started_at="$2" duration max passed
    duration=$(( $(now_ms) - started_at ))
    case "$name" in
        upload) max="$UPLOAD_MAX_MS" ;;
        transcode) max="$TRANSCODE_MAX_MS" ;;
        *) max='' ;;
    esac
    if [[ -n "$max" ]]; then
        passed=false
        if (( duration <= max )); then passed=true; fi
        STAGES=$(jq --arg n "$name" --argjson d "$duration" --argjson m "$max" --argjson p "$passed" \
            '. + {($n): {durationMs: $d, maxDurationMs: $m, passed: $p}}' <<<"$STAGES")
        if [[ "$passed" != true ]]; then
            echo "SLO breach: $name took ${duration}ms, limit is ${max}ms" >&2
            return 1
        fi
    else
        STAGES=$(jq --arg n "$name" --argjson d "$duration" \
            '. + {($n): {durationMs: $d, evaluation: "k6", passed: true}}' <<<"$STAGES")
    fi
}

write_e2e_test_context() {
    if [[ "$KEEP_TEST_DATA" != true ]]; then return; fi
    mkdir -p "$(dirname "$CONTEXT_PATH")"
    jq -n --argjson videoId "$VIDEO_ID" --argjson danmuId "$DANMU_ID" \
        --arg fileMd5 "$FILE_MD5" --arg uploadId "$UPLOAD_ID" \
        --argjson creatorUserId "$CREATOR_USER_ID" \
        '{videoId:$videoId, danmuId:$danmuId, fileMd5:$fileMd5, uploadId:$uploadId, creatorUserId:$creatorUserId}' \
        > "$CONTEXT_PATH"
}

write_e2e_slo_report() {
    if [[ -z "$SLO_REPORT_PATH" ]]; then return; fi
    mkdir -p "$(dirname "$SLO_REPORT_PATH")"
    jq -n --arg generatedAt "$(utc_timestamp)" --argjson passed "$RUN_SUCCEEDED" \
        --arg error "$RUN_ERROR" --argjson stages "$STAGES" \
        '{schemaVersion:1, type:"compose-e2e-write-slo", generatedAt:$generatedAt, passed:$passed, error:$error, stages:$stages}' \
        > "$SLO_REPORT_PATH"
}

on_exit() {
    local status=$?
    set +e
    trap - EXIT
    if [[ $status -ne 0 && -z "$RUN_ERROR" ]]; then
        RUN_ERROR="E2E failed with exit code $status"
    fi
    if [[ "$STARTED" == true && -n "$UPLOAD_ID" && "$KEEP_TEST_DATA" != true ]]; then
        if ! remove_e2e_test_data "$VIDEO_ID" "$DANMU_ID" "$FILE_MD5" "$UPLOAD_ID" "$CREATOR_USER_ID"; then
            echo 'E2E data cleanup needs attention' >&2
        fi
    fi
    rm -rf "$TEMP_DIR"
    if [[ "$KEEP_RUNNING" != true ]]; then
        compose stop "${SERVICES[@]}" "${INFRASTRUCTURE[@]}" >/dev/null 2>&1
    fi
    write_e2e_slo_report
    exit "$status"
}
trap on_exit EXIT

export OPERATIONS_ADMIN_TOKEN="$ADMIN_TOKEN"

if [[ "$SKIP_BUILD" != true ]]; then
    mvn -s .mvn/settings.xml -DskipTests package
fi

echo '[e2e] Starting infrastructure'
compose up --detach "${INFRASTRUCTURE[@]}"
wait_container_healthy bilibili-mysql
wait_container_healthy bilibili-redis
wait_container_healthy bilibili-rocketmq-broker
wait_container_healthy bilibili-elasticsearch

for topic in video-transcode video-view danmu-persist creator-analytics-dirty cache-sync; do
    docker exec bilibili-rocketmq-broker sh /home/rocketmq/rocketmq-5.3.1/bin/mqadmin updateTopic \
        -n rocketmq-namesrv:9876 -c DefaultCluster -t "$topic" >/dev/null
done

echo '[e2e] Building and starting application services'
compose up --detach --build "${SERVICES[@]}"
for container in "${SERVICES[@]}"; do
    wait_container_healthy "$container" 240
done
STARTED=true

gateway_converged() {
    curl_no_proxy --connect-timeout 3 --max-time 5 -fsS -o "$NULL_DEVICE" \
        "$GATEWAY_URL/api/video/list?page=1&size=1&sort=hot"
}
wait_until 90 'Gateway route convergence' gateway_converged

login=$(api_request POST 'http://localhost:8080/api/user/login' \
    '{"username":"demo_alice","password":"Demo@123","terminal":"e2e"}')
TOKEN=$(jq -r '.data.token' <<<"$login")
CREATOR_USER_ID=$(jq -r '.data.user.id' <<<"$login")
assert_nonempty "$TOKEN" 'Login did not return an access token'
admin_login=$(api_request POST 'http://localhost:8080/api/user/login' \
    '{"username":"demo_admin","password":"Demo@123","terminal":"e2e-admin"}')
CONTENT_ADMIN_TOKEN=$(jq -r '.data.token' <<<"$admin_login")

echo '[e2e] Upload -> transcode'
container_video='/tmp/reliability-e2e.mp4'
docker exec bilibili-video-service sh -c \
    "ffmpeg -loglevel error -y -f lavfi -i testsrc=size=320x240:rate=24 -f lavfi -i sine=frequency=1000 -t 2 -c:v libx264 -pix_fmt yuv420p -c:a aac $container_video"
video_path="$TEMP_DIR/reliability-e2e.mp4"
docker cp "bilibili-video-service:$container_video" "$video_path"
FILE_MD5=$(md5sum "$video_path" | awk '{print $1}')
file_size=$(stat -c %s "$video_path")

upload_started=$(now_ms)
direct=$(api_request POST 'http://localhost:8080/api/upload/direct/init' \
    "$(jq -nc --arg fileMd5 "$FILE_MD5" --arg fileName 'reliability-e2e.mp4' \
        --argjson fileSize "$file_size" --arg contentType 'video/mp4' \
        '{fileMd5:$fileMd5, fileName:$fileName, fileSize:$fileSize, contentType:$contentType}')" \
    "satoken: $TOKEN")
UPLOAD_ID=$(jq -r '.data.uploadId' <<<"$direct")
upload_url=$(jq -r '.data.uploadUrl' <<<"$direct")
assert_nonempty "$UPLOAD_ID" 'Direct upload did not create a session'
write_e2e_test_context
curl_no_proxy --connect-timeout 5 --max-time 60 -fsS -X PUT -H 'Content-Type: video/mp4' \
    --upload-file "$video_path" "$upload_url" >/dev/null
merge=$(api_request POST 'http://localhost:8080/api/upload/direct/complete' \
    "$(jq -nc --arg uploadId "$UPLOAD_ID" '{uploadId:$uploadId}')" "satoken: $TOKEN")
record_stage upload "$upload_started"

transcode_done() {
    TRANSCODE_JSON=$(api_request GET "http://localhost:8080/api/upload/transcode/$UPLOAD_ID" '' "satoken: $TOKEN") || return 1
    [[ $(jq -r '.data.status' <<<"$TRANSCODE_JSON") == completed ]]
}
transcode_started=$(now_ms)
wait_until 180 'video transcode completion' transcode_done
master_url=$(jq -r '.data.outputUrl' <<<"$TRANSCODE_JSON")
transcode_cover=$(jq -r '.data.coverUrl' <<<"$TRANSCODE_JSON")
[[ "$master_url" == */master.m3u8 ]] || { echo 'Transcode did not produce an HLS master playlist' >&2; exit 1; }
[[ "$transcode_cover" == */cover.jpg ]] || { echo 'Transcode did not produce an automatic cover' >&2; exit 1; }
record_stage transcode "$transcode_started"

echo '[e2e] Publish -> play -> search -> interaction'
title="reliability-e2e-$(date +%s%3N)"
published=$(api_request POST 'http://localhost:8080/api/video/publish' \
    "$(jq -nc --arg title "$title" --arg sourceUrl "$(jq -r '.data.sourceUrl' <<<"$merge")" \
        --arg fileMd5 "$FILE_MD5" --argjson fileSize "$file_size" \
        '{title:$title, description:"Compose reliability E2E", coverUrl:"", sourceUrl:$sourceUrl, fileMd5:$fileMd5, fileSize:$fileSize, duration:2, resolution:"360P", categoryId:8, tags:["reliability","e2e"]}')" \
    "satoken: $TOKEN")
VIDEO_ID=$(jq -r '.data.videoId' <<<"$published")
api_request POST "http://localhost:8080/api/admin/content/videos/$VIDEO_ID/audit" \
    '{"action":"APPROVE","remark":"Compose E2E human review"}' "satoken: $CONTENT_ADMIN_TOKEN" >/dev/null
write_e2e_test_context

playback_started=$(now_ms)
play=$(api_request GET "http://localhost:8080/api/video/$VIDEO_ID/play")
assert_eq "$(jq -r '.data.videoId' <<<"$play")" "$VIDEO_ID" 'Published video is not playable'
[[ $(jq '.data.qualities | length' <<<"$play") -ge 1 ]] || { echo 'HLS quality list is empty' >&2; exit 1; }
[[ "$(jq -r '.data.qualities[0].url' <<<"$play")" == */index.m3u8 ]] || { echo 'Playback did not return an HLS rendition' >&2; exit 1; }
master_content=$(curl_no_proxy --connect-timeout 5 --max-time 20 -fsS "$master_url")
[[ "$master_content" == *'#EXT-X-STREAM-INF'* ]] || { echo 'HLS master playlist is invalid' >&2; exit 1; }
record_stage playback "$playback_started"

rebuild=$(API_TIMEOUT=120 api_request POST 'http://localhost:8080/api/admin/reliability/es/rebuild' '' "X-Admin-Token: $ADMIN_TOKEN")
assert_eq "$(jq -r '.data.verified' <<<"$rebuild")" true 'Initial Elasticsearch rebuild did not verify'
search=$(api_request GET "http://localhost:8080/api/search?keyword=$title&page=1&size=10")
[[ $(jq --argjson id "$VIDEO_ID" '[.data[] | select(.id == $id)] | length' <<<"$search") -eq 1 ]] || {
    echo 'Published video is not searchable' >&2
    exit 1
}

interaction_started=$(now_ms)
comment=$(api_request POST 'http://localhost:8080/api/comment' \
    "$(jq -nc --argjson videoId "$VIDEO_ID" '{videoId:$videoId, content:"reliability e2e comment", parentId:0, replyToId:0}')" \
    "satoken: $TOKEN")
[[ $(jq -r '.data.commentId' <<<"$comment") -gt 0 ]] || { echo 'Comment interaction failed' >&2; exit 1; }
like=$(api_request POST 'http://localhost:8080/api/like' \
    "$(jq -nc --argjson targetId "$VIDEO_ID" '{targetType:1, targetId:$targetId}')" "satoken: $TOKEN")
assert_eq "$(jq -r '.data.liked' <<<"$like")" true 'Like interaction failed'
record_stage interaction "$interaction_started"
api_request POST 'http://localhost:8080/api/like' \
    "$(jq -nc --argjson targetId "$VIDEO_ID" '{targetType:1, targetId:$targetId}')" "satoken: $TOKEN" >/dev/null
counts=$(mysql_scalar "select concat_ws(',', like_count, comment_count) from video_stats where video_id=$VIDEO_ID")
assert_eq "$counts" '1,1' 'Committed like and comment counts must agree after a duplicate like'

danmu_started=$(now_ms)
danmu=$(api_request POST 'http://localhost:8080/api/danmu/send' \
    "$(jq -nc --argjson videoId "$VIDEO_ID" --arg requestId "$(cat /proc/sys/kernel/random/uuid | tr -d '-')" \
        '{videoId:$videoId, content:"reliability e2e danmu", color:"#FFFFFF", position:0, fontSize:16, videoTime:1, requestId:$requestId}')" \
    "satoken: $TOKEN")
assert_eq "$(jq -r '.data.accepted' <<<"$danmu")" true 'Danmu interaction failed'
DANMU_ID=$(jq -r '.data.danmuId' <<<"$danmu")
write_e2e_test_context
danmu_persisted() {
    [[ $(mysql_scalar "select count(*) from danmu where id=$DANMU_ID") -eq 1 ]]
}
wait_until 120 'danmu Inbox persistence' danmu_persisted
record_stage danmu "$danmu_started"

echo '[e2e] Creator analytics -> permission isolation -> late-data rebuild'
view_event_persisted() {
    [[ $(mysql_scalar "select count(*) from video_view_event where video_id=$VIDEO_ID") -eq 1 ]]
}
wait_until 120 'view event fact persistence' view_event_persisted
today=$(date +%F)
creator_analytics=$(api_request POST \
    "http://localhost:8080/api/creator/analytics/rebuild?startDate=$today&endDate=$today&limit=50" '' \
    "satoken: $TOKEN")
owned=$(jq --argjson id "$VIDEO_ID" '[.data.topVideos[] | select(.videoId == $id)]' <<<"$creator_analytics")
[[ $(jq 'length' <<<"$owned") -eq 1 ]] || { echo 'Creator analytics Top videos did not include the owned video' >&2; exit 1; }
assert_eq "$(jq -r '.[0].viewCount' <<<"$owned")" 1 'Creator analytics missed the playback event'
assert_eq "$(jq -r '.[0].likeCount' <<<"$owned")" 1 'Creator analytics missed the like'
assert_eq "$(jq -r '.[0].commentCount' <<<"$owned")" 1 'Creator analytics missed the comment'
assert_eq "$(jq -r '.[0].danmuCount' <<<"$owned")" 1 'Creator analytics missed the danmu'
other_creator_analytics=$(api_request GET \
    "http://localhost:8080/api/creator/analytics?startDate=$today&endDate=$today" '' \
    "satoken: $CONTENT_ADMIN_TOKEN")
[[ $(jq --argjson id "$VIDEO_ID" '[.data.topVideos[] | select(.videoId == $id)] | length' <<<"$other_creator_analytics") -eq 0 ]] || {
    echo 'Creator analytics leaked another creator video' >&2
    exit 1
}

late_comment=$(api_request POST 'http://localhost:8080/api/comment' \
    "$(jq -nc --argjson videoId "$VIDEO_ID" '{videoId:$videoId, content:"creator analytics dirty event", parentId:0, replyToId:0}')" \
    "satoken: $TOKEN")
[[ $(jq -r '.data.commentId' <<<"$late_comment") -gt 0 ]] || { echo 'Post-aggregation comment failed' >&2; exit 1; }
social_comment_rebuilt() {
    [[ $(mysql_scalar "select coalesce(sum(comment_count), 0) from creator_video_daily_stats where creator_id=$CREATOR_USER_ID and video_id=$VIDEO_ID and stat_date='$today'") -eq 2 ]]
}
wait_until 120 'social event creator analytics rebuild' social_comment_rebuilt

late_day=$(date -d yesterday +%F)
late_request_id="late-$(cat /proc/sys/kernel/random/uuid | tr -d '-')"
late_sql="insert into video_view_event (request_id, video_id, creator_id, occurred_at) values ('$late_request_id', $VIDEO_ID, $CREATOR_USER_ID, '${late_day} 23:59:00'); insert into creator_analytics_dirty_day (creator_id, stat_date, dirty_version, status) values ($CREATOR_USER_ID, '$late_day', 1, 'PENDING') on duplicate key update dirty_version=dirty_version+1, status='PENDING', claim_token=null, locked_until=null;"
docker exec -e MYSQL_PWD=root bilibili-mysql mysql -uroot bilibili -e "$late_sql" >/dev/null
late_view_rebuilt() {
    [[ $(mysql_scalar "select coalesce(sum(view_count), 0) from creator_video_daily_stats where creator_id=$CREATOR_USER_ID and video_id=$VIDEO_ID and stat_date='$late_day'") -eq 1 ]]
}
wait_until 120 'late creator analytics rebuild' late_view_rebuilt
expected_late_views=$(mysql_scalar "select coalesce(sum(view_count), 0) from creator_video_daily_stats where creator_id=$CREATOR_USER_ID and stat_date='$late_day'")
late_analytics=$(api_request GET \
    "http://localhost:8080/api/creator/analytics?startDate=$late_day&endDate=$today" '' "satoken: $TOKEN")
late_trend_views=$(jq -r --arg day "$late_day" '[.data.trend[] | select(.date == $day)] | if length == 1 then .[0].viewCount else empty end' <<<"$late_analytics")
assert_eq "$late_trend_views" "$expected_late_views" \
    "Creator analytics view trend for $late_day did not match the rebuilt author total of $expected_late_views"

report=$(api_request GET 'http://localhost:8080/api/admin/reliability/cdc/reconcile' '' "X-Admin-Token: $ADMIN_TOKEN")
assert_eq "$(jq -r '.data.consistent' <<<"$report")" true 'CDC reconciliation failed after the core journey'

if [[ "$RUN_FAULT_DRILL" == true ]]; then
    run_reliability_fault_drill "$VIDEO_ID" "$TOKEN" "$ADMIN_TOKEN"
fi

RUN_SUCCEEDED=true
echo "[e2e] PASS videoId=$VIDEO_ID uploadId=$UPLOAD_ID faultDrill=$RUN_FAULT_DRILL"
