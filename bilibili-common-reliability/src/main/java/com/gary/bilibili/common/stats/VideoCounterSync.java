package com.gary.bilibili.common.stats;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;

import java.util.List;
import java.util.Set;
import java.util.UUID;

public class VideoCounterSync {

    private static final Logger log = LoggerFactory.getLogger(VideoCounterSync.class);

    private static final DefaultRedisScript<String> CLAIM = new DefaultRedisScript<>("""
            local batch = redis.call('HGET', KEYS[1], ARGV[2])
            if batch then return batch end
            local delta = redis.call('HGET', KEYS[1], ARGV[1])
            if not delta or tonumber(delta) <= 0 then
                redis.call('SREM', KEYS[2], ARGV[3])
                return nil
            end
            batch = ARGV[4] .. ':' .. delta
            redis.call('HSET', KEYS[1], ARGV[2], batch)
            redis.call('HDEL', KEYS[1], ARGV[1])
            return batch
            """, String.class);

    private static final DefaultRedisScript<Long> ACKNOWLEDGE = new DefaultRedisScript<>("""
            if redis.call('HGET', KEYS[1], ARGV[2]) ~= ARGV[4] then return 0 end
            redis.call('HDEL', KEYS[1], ARGV[2])
            if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then
                redis.call('SREM', KEYS[2], ARGV[3])
            end
            redis.call('DEL', KEYS[3])
            return 1
            """, Long.class);

    private final StringRedisTemplate redis;
    private final VideoCounterBatchRepository repository;
    private final VideoCounter counter;
    private final String batchField;

    public VideoCounterSync(StringRedisTemplate redis, VideoCounterBatchRepository repository, VideoCounter counter) {
        this.redis = redis;
        this.repository = repository;
        this.counter = counter;
        this.batchField = counter.redisField() + "Batch";
    }

    public void synchronize() {
        Set<String> videoIds = redis.opsForSet().members(counter.pendingKey());
        if (videoIds == null) {
            return;
        }
        for (String videoId : videoIds) {
            try {
                synchronizeVideo(videoId);
            } catch (Exception failure) {
                log.error("Video counter sync failed, metric={}, videoId={}", counter, videoId, failure);
            }
        }
    }

    private void synchronizeVideo(String videoId) {
        long id = Long.parseLong(videoId);
        String statsKey = VideoCounter.STATS_KEY_PREFIX + videoId;
        String batch = redis.execute(CLAIM, List.of(statsKey, counter.pendingKey()),
                counter.redisField(), batchField, videoId, UUID.randomUUID().toString());
        if (batch == null) {
            return;
        }
        int separator = batch.indexOf(':');
        repository.apply(batch.substring(0, separator), counter, id,
                Long.parseLong(batch.substring(separator + 1)));
        redis.execute(ACKNOWLEDGE, List.of(statsKey, counter.pendingKey(), VideoCounter.DETAIL_KEY_PREFIX + videoId),
                counter.redisField(), batchField, videoId, batch);
    }
}
