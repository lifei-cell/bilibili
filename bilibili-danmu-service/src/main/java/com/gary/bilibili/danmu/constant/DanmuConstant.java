package com.gary.bilibili.danmu.constant;

import com.gary.bilibili.common.stats.VideoCounter;

public final class DanmuConstant {

    public static final String PERSIST_TOPIC = "danmu-persist";
    public static final String BROADCAST_CHANNEL = "danmu:broadcast";
    public static final String RATE_LIMIT_KEY_PREFIX = "danmu:";
    public static final String REQUEST_KEY_PREFIX = "danmu:request:";
    public static final String STATS_CACHE_KEY_PREFIX = VideoCounter.STATS_KEY_PREFIX;
    public static final String STATS_PENDING_KEY = VideoCounter.DANMU.pendingKey();
    public static final String DANMU_COUNT_FIELD = VideoCounter.DANMU.redisField();
    public static final int REQUEST_EXPIRE_SECONDS = 60;
    public static final int RATE_LIMIT_COUNT = 20;
    public static final int RATE_LIMIT_WINDOW_SECONDS = 60;

    private DanmuConstant() {
    }
}
