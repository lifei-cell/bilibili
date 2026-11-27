package com.gary.bilibili.video.vo;

import java.time.LocalDateTime;
import java.util.List;

public record FollowingFeedVO(List<FollowingVideoVO> items, Cursor nextCursor) {

    public record Cursor(LocalDateTime publishedAt, long videoId) {
    }
}
