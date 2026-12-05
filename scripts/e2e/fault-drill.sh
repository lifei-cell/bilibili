#!/usr/bin/env bash
# Dependency fault drill used by reliability-e2e.sh. Source this file.

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    echo "This is a library; run scripts/e2e/reliability-e2e.sh --run-fault-drill instead." >&2
    exit 2
fi

run_reliability_fault_drill() {
    local video_id="$1" token="$2" admin_token="$3"

    echo '[fault] RocketMQ short outage -> Outbox catches up'
    compose stop rocketmq-broker >/dev/null
    local before play
    before=$(mysql_scalar "select count(*) from reliable_event_outbox where aggregate_type='video' and aggregate_id='$video_id' and topic='video-view' and status='PUBLISHED'")
    play=$(api_request GET "http://localhost:8082/api/video/$video_id/play")
    assert_eq "$(jq -r '.data.videoId' <<<"$play")" "$video_id" 'Playback must remain available while MQ is down'
    wait_until 20 'pending video-view outbox row' outbox_pending "$video_id"
    compose start rocketmq-broker >/dev/null
    wait_container_healthy bilibili-rocketmq-broker 180
    wait_until 120 'MQ outbox recovery' outbox_published_above "$video_id" "$before"

    echo '[fault] Redis short outage -> broker retry and Inbox recovery'
    compose stop redis >/dev/null
    play=$(api_request GET "http://localhost:8082/api/video/$video_id/play")
    assert_eq "$(jq -r '.data.videoId' <<<"$play")" "$video_id" 'DB playback path must fail open when Redis is down'
    sleep 3
    compose start redis >/dev/null
    wait_container_healthy bilibili-redis 120
    wait_until 180 'Redis consumer recovery' inbox_failures_cleared "$video_id"

    echo '[fault] Elasticsearch short outage -> rebuild and reconciliation'
    compose stop elasticsearch >/dev/null
    api_request PUT "http://localhost:8082/api/video/$video_id" \
        "$(jq -nc --arg title "reliability-e2e-$video_id-recovered" '{title:$title}')" \
        "satoken: $token" >/dev/null
    sleep 3
    compose start elasticsearch >/dev/null
    wait_container_healthy bilibili-elasticsearch 180
    # The container probe uses the same Elasticsearch health indicator inside
    # the service network and avoids host proxy/port-forwarding variance.
    wait_container_healthy bilibili-canal-service 240
    local rebuild report
    rebuild=$(API_TIMEOUT=120 api_request POST 'http://localhost:8086/api/admin/reliability/es/rebuild' '' "X-Admin-Token: $admin_token")
    assert_eq "$(jq -r '.data.verified' <<<"$rebuild")" true 'Elasticsearch rebuild verification failed'
    report=$(api_request GET 'http://localhost:8086/api/admin/reliability/cdc/reconcile' '' "X-Admin-Token: $admin_token")
    assert_eq "$(jq -r '.data.consistent' <<<"$report")" true 'CDC reconciliation must converge after ES recovery'
}

outbox_pending() {
    local video_id="$1"
    [[ $(mysql_scalar "select count(*) from reliable_event_outbox where aggregate_type='video' and aggregate_id='$video_id' and topic='video-view' and status<>'PUBLISHED'") -gt 0 ]]
}

outbox_published_above() {
    local video_id="$1" before="$2"
    [[ $(mysql_scalar "select count(*) from reliable_event_outbox where aggregate_type='video' and aggregate_id='$video_id' and topic='video-view' and status='PUBLISHED'") -gt $before ]]
}

inbox_failures_cleared() {
    local video_id="$1"
    [[ $(mysql_scalar "select count(*) from mq_consumed_message where topic='video-view' and message_key like '${video_id}:%' and status='FAILED'") -eq 0 ]]
}
