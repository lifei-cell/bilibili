package com.gary.bilibili.danmu.task;

import com.gary.bilibili.common.stats.VideoCounter;
import com.gary.bilibili.common.stats.VideoCounterBatchRepository;
import com.gary.bilibili.common.stats.VideoCounterSync;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class DanmuStatsSyncTask {

    private final VideoCounterSync sync;

    public DanmuStatsSyncTask(StringRedisTemplate redis, VideoCounterBatchRepository repository) {
        this.sync = new VideoCounterSync(redis, repository, VideoCounter.DANMU);
    }

    @Scheduled(
            fixedDelayString = "${danmu.stats.sync-interval:60000}",
            initialDelayString = "${danmu.stats.sync-initial-delay:60000}")
    public void syncDanmuCount() {
        sync.synchronize();
    }
}
