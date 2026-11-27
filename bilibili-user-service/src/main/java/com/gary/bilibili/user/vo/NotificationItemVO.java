package com.gary.bilibili.user.vo;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class NotificationItemVO {
    private Long id;
    private Long videoId;
    private String videoTitle;
    private String actorName;
    private String body;
    private Integer reviewStatus;
    private LocalDateTime createdAt;
    private boolean read;
}
