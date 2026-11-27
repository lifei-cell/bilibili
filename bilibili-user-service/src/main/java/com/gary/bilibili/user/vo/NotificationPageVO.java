package com.gary.bilibili.user.vo;

import java.time.LocalDateTime;
import java.util.List;

public record NotificationPageVO(List<NotificationItemVO> items, Cursor nextCursor) {

    public record Cursor(LocalDateTime createdAt, long id) {
    }
}
