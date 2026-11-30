CREATE TABLE user_watch_later (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    video_id BIGINT NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_watch_later_user_video (user_id, video_id),
    KEY idx_watch_later_page (user_id, id DESC)
) ENGINE=InnoDB COMMENT='账号稍后再看清单';
