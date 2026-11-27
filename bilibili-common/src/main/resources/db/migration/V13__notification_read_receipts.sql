CREATE TABLE IF NOT EXISTS user_notification_read (
    user_id BIGINT NOT NULL,
    notification_type VARCHAR(8) NOT NULL COMMENT 'reply 或 review',
    source_id BIGINT NOT NULL COMMENT '评论或审核日志ID',
    PRIMARY KEY (user_id, notification_type, source_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='账号站内消息已读记录';
