package com.gary.bilibili.common.stats;

public enum VideoCounter {

    VIEWS("video:stats:pending", "viewCount",
            "update video_stats set view_count = view_count + ? where video_id = ?"),
    DANMU("video:stats:danmu:pending", "danmuCount",
            "update video_stats set danmu_count = danmu_count + ? where video_id = ?");

    public static final String STATS_KEY_PREFIX = "video:stats:";
    public static final String DETAIL_KEY_PREFIX = "video:detail:";

    private final String pendingKey;
    private final String redisField;
    private final String incrementSql;

    VideoCounter(String pendingKey, String redisField, String incrementSql) {
        this.pendingKey = pendingKey;
        this.redisField = redisField;
        this.incrementSql = incrementSql;
    }

    public String pendingKey() {
        return pendingKey;
    }

    public String redisField() {
        return redisField;
    }

    String incrementSql() {
        return incrementSql;
    }
}
