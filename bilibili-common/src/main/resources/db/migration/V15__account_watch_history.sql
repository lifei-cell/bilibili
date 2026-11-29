CREATE TABLE user_watch_history (
    user_id BIGINT NOT NULL,
    video_id BIGINT NOT NULL,
    revision CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    position_ms INT NOT NULL,
    duration_ms INT NOT NULL COMMENT '0 表示已删除，保留版本以拒绝迟到的进度写入',
    completed BOOLEAN NOT NULL,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (user_id, video_id),
    KEY idx_watch_history_recent (user_id, updated_at DESC, video_id DESC),
    CONSTRAINT chk_watch_history_position CHECK (position_ms >= 0 AND position_ms <= duration_ms)
) ENGINE=InnoDB COMMENT='账号观看进度与删除版本';
