package com.gary.bilibili.video.vo;

public final class WatchHistoryVO {

    private WatchHistoryVO() {
    }

    public record Progress(int positionMs, int durationMs, boolean completed) {
    }

    public record State(String revision, Progress progress) {
    }

    public record Entry(long videoId, String title, String coverUrl, String authorName, Progress progress) {
    }
}
