package com.gary.bilibili.video.vo;

import java.util.List;

public final class WatchLaterVO {
    private WatchLaterVO() {
    }

    public record Entry(long videoId, String title, String coverUrl, String authorName, int duration) {
    }

    public record Page(List<Entry> items, String nextCursor) {
    }
}
