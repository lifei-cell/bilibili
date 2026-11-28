package com.gary.bilibili.video.reliability;

import com.gary.bilibili.common.stats.VideoCounter;
import com.gary.bilibili.common.stats.VideoCounterBatchRepository;
import com.gary.bilibili.common.stats.VideoCounterSync;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@Testcontainers
class VideoCounterSyncMySqlIT {

    private static final long VIDEO_ID = 42L;
    private static final String VIDEO_ID_VALUE = Long.toString(VIDEO_ID);
    private static final String STATS_KEY = VideoCounter.STATS_KEY_PREFIX + VIDEO_ID;
    private static final String DETAIL_KEY = VideoCounter.DETAIL_KEY_PREFIX + VIDEO_ID;

    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"));

    @Container
    static final GenericContainer<?> REDIS = new GenericContainer<>(DockerImageName.parse("redis:7.4-alpine"))
            .withExposedPorts(6379);

    private JdbcTemplate jdbc;
    private DataSourceTransactionManager transactions;
    private LettuceConnectionFactory redisConnection;
    private StringRedisTemplate redis;

    @BeforeEach
    void prepare() {
        var source = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        jdbc = new JdbcTemplate(source);
        transactions = new DataSourceTransactionManager(source);
        jdbc.update("delete from video_counter_batch_receipt");
        jdbc.update("delete from video_stats where video_id = ?", VIDEO_ID);

        redisConnection = new LettuceConnectionFactory(REDIS.getHost(), REDIS.getMappedPort(6379));
        redisConnection.afterPropertiesSet();
        redis = new StringRedisTemplate(redisConnection);
        redis.delete(List.of(STATS_KEY, DETAIL_KEY, VideoCounter.VIEWS.pendingKey(), VideoCounter.DANMU.pendingKey()));
    }

    @AfterEach
    void closeRedis() {
        if (redisConnection != null) {
            redisConnection.destroy();
        }
    }

    @ParameterizedTest
    @EnumSource(VideoCounter.class)
    void retriesACommittedBatchAndKeepsIncomingDeltasSeparate(VideoCounter counter) {
        seedHistoricalCounts();
        queue(counter, 3);
        redis.opsForValue().set(DETAIL_KEY, "cached detail");

        loseAcknowledgement(counter);
        assertThat(count(counter)).isEqualTo(103);
        assertThat(receipts()).isEqualTo(1);
        assertThat(activeBatch(counter)).isNotNull();
        assertThat(redis.opsForHash().get(STATS_KEY, counter.redisField())).isNull();

        queue(counter, 2);
        var sync = new VideoCounterSync(redis, new VideoCounterBatchRepository(jdbc, transactions), counter);
        sync.synchronize();
        assertThat(count(counter)).isEqualTo(103);
        assertThat(activeBatch(counter)).isNull();
        assertThat(redis.hasKey(DETAIL_KEY)).isFalse();
        assertThat(redis.opsForSet().isMember(counter.pendingKey(), VIDEO_ID_VALUE)).isTrue();

        sync.synchronize();
        assertThat(count(counter)).isEqualTo(105);
        assertThat(receipts()).isEqualTo(2);
        assertThat(redis.opsForSet().isMember(counter.pendingKey(), VIDEO_ID_VALUE)).isFalse();
        assertThat(count(counter == VideoCounter.VIEWS ? VideoCounter.DANMU : VideoCounter.VIEWS)).isEqualTo(100);
    }

    @ParameterizedTest
    @EnumSource(VideoCounter.class)
    void failedUpdateRollsBackReceiptAndKeepsTheBatchForRetry(VideoCounter counter) {
        queue(counter, 3);
        var sync = new VideoCounterSync(redis, new VideoCounterBatchRepository(jdbc, transactions), counter);

        sync.synchronize();
        assertThat(receipts()).isZero();
        assertThat(activeBatch(counter)).isNotNull();

        seedHistoricalCounts();
        sync.synchronize();
        assertThat(count(counter)).isEqualTo(103);
        assertThat(receipts()).isEqualTo(1);
        assertThat(activeBatch(counter)).isNull();
    }

    @ParameterizedTest
    @EnumSource(VideoCounter.class)
    void lateWorkerCannotApplyAnOldBatchAgainOrAcknowledgeItsSuccessor(VideoCounter counter) throws Exception {
        seedHistoricalCounts();
        queue(counter, 3);
        var claimed = new CountDownLatch(1);
        var finish = new CountDownLatch(1);
        var delayedRepository = new VideoCounterBatchRepository(jdbc, transactions) {
            @Override
            public void apply(String batchId, VideoCounter metric, long videoId, long delta) {
                claimed.countDown();
                try {
                    assertThat(finish.await(20, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException failure) {
                    Thread.currentThread().interrupt();
                    throw new AssertionError(failure);
                }
                super.apply(batchId, metric, videoId, delta);
            }
        };
        var sync = new VideoCounterSync(redis, new VideoCounterBatchRepository(jdbc, transactions), counter);
        var lateWorker = CompletableFuture.runAsync(() -> new VideoCounterSync(redis, delayedRepository, counter)
                .synchronize());

        String successor;
        try {
            assertThat(claimed.await(10, TimeUnit.SECONDS)).isTrue();
            sync.synchronize();
            queue(counter, 4);
            loseAcknowledgement(counter);
            successor = activeBatch(counter);
            assertThat(successor).isNotNull();
        } finally {
            finish.countDown();
            lateWorker.get(10, TimeUnit.SECONDS);
        }

        assertThat(count(counter)).isEqualTo(107);
        assertThat(receipts()).isEqualTo(2);
        assertThat(activeBatch(counter)).isEqualTo(successor);
        sync.synchronize();
        assertThat(count(counter)).isEqualTo(107);
        assertThat(activeBatch(counter)).isNull();
    }

    private void loseAcknowledgement(VideoCounter counter) {
        var failingRepository = new VideoCounterBatchRepository(jdbc, transactions) {
            @Override
            public void apply(String batchId, VideoCounter metric, long videoId, long delta) {
                super.apply(batchId, metric, videoId, delta);
                throw new IllegalStateException("Injected failure after MySQL commit and before Redis acknowledgement");
            }
        };
        new VideoCounterSync(redis, failingRepository, counter).synchronize();
    }

    private void seedHistoricalCounts() {
        jdbc.update("insert into video_stats (video_id, view_count, danmu_count) values (?, 100, 100)", VIDEO_ID);
    }

    private void queue(VideoCounter counter, long delta) {
        redis.opsForHash().increment(STATS_KEY, counter.redisField(), delta);
        redis.opsForSet().add(counter.pendingKey(), VIDEO_ID_VALUE);
    }

    private String activeBatch(VideoCounter counter) {
        return redis.<String, String>opsForHash().get(STATS_KEY, counter.redisField() + "Batch");
    }

    private long count(VideoCounter counter) {
        return jdbc.queryForObject("select view_count, danmu_count from video_stats where video_id = ?",
                (row, index) -> row.getLong(counter == VideoCounter.VIEWS ? "view_count" : "danmu_count"), VIDEO_ID);
    }

    private int receipts() {
        return jdbc.queryForObject("select count(*) from video_counter_batch_receipt", Integer.class);
    }
}
