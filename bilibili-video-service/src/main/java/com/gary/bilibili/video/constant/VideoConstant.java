package com.gary.bilibili.video.constant;

import com.gary.bilibili.common.stats.VideoCounter;

public final class VideoConstant {

    public static final int STATUS_AUDITING = 0;
    public static final int STATUS_PUBLISHED = 1;
    public static final int STATUS_REJECTED = 2;
    public static final int STATUS_OFFLINE = 3;
    public static final int DETAIL_CACHE_TTL_MINUTES = 30;
    public static final String DETAIL_CACHE_KEY_PREFIX = VideoCounter.DETAIL_KEY_PREFIX;
    public static final String STATS_CACHE_KEY_PREFIX = VideoCounter.STATS_KEY_PREFIX;
    public static final String STATS_PENDING_KEY = VideoCounter.VIEWS.pendingKey();
    public static final String VIEW_REQUEST_DEDUP_KEY_PREFIX = "video:view:request:";
    public static final int VIEW_REQUEST_DEDUP_TTL_SECONDS = 7 * 24 * 60 * 60;
    public static final String VIEW_COUNT_FIELD = VideoCounter.VIEWS.redisField();
    public static final String BLOOM_FILTER_KEY = "video:bloom:id";
    public static final String VIEW_TOPIC = "video-view";
    public static final String SORT_DEFAULT = "default";
    public static final String SORT_HOT = "hot";
    public static final String SORT_NEW = "new";

    private VideoConstant() {
    }
}
