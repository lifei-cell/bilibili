package com.gary.bilibili.common.stats;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Repository
@ConditionalOnProperty(name = "spring.datasource.url")
public class VideoCounterBatchRepository {

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;

    public VideoCounterBatchRepository(JdbcTemplate jdbc, PlatformTransactionManager manager) {
        this.jdbc = jdbc;
        this.transactions = new TransactionTemplate(manager);
        this.transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public void apply(String batchId, VideoCounter counter, long videoId, long delta) {
        transactions.executeWithoutResult(status -> {
            try {
                jdbc.update("insert into video_counter_batch_receipt (batch_id) values (?)", batchId);
            } catch (DuplicateKeyException duplicate) {
                // The existing receipt and its counter update committed together.
                return;
            }
            if (jdbc.update(counter.incrementSql(), delta, videoId) != 1) {
                throw new IllegalStateException("Missing video stats for video " + videoId);
            }
        });
    }
}
