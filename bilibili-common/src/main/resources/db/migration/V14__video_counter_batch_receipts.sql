CREATE TABLE video_counter_batch_receipt (
    batch_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (batch_id)
) ENGINE=InnoDB COMMENT='播放量和弹幕量同步的已提交批次回执';
