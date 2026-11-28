package com.gary.bilibili.video.task;

import com.gary.bilibili.common.stats.VideoCounter;
import com.gary.bilibili.common.stats.VideoCounterBatchRepository;
import com.gary.bilibili.common.stats.VideoCounterSync;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "video.stats.sync-enabled", havingValue = "true", matchIfMissing = true)
public class VideoStatsSyncTask {

    private final VideoCounterSync sync;

    public VideoStatsSyncTask(StringRedisTemplate redis, VideoCounterBatchRepository repository) {
        this.sync = new VideoCounterSync(redis, repository, VideoCounter.VIEWS);
    }

    @Scheduled(
            fixedDelayString = "${video.stats.sync-interval:60000}",
            initialDelayString = "${video.stats.sync-initial-delay:60000}")
    public void syncViewCount() {
        sync.synchronize();
    }
}
