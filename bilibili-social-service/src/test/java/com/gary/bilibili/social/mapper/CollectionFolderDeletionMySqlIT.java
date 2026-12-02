package com.gary.bilibili.social.mapper;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.analytics.CreatorAnalyticsDirtyPublisher;
import com.gary.bilibili.common.social.VideoInteractionStats;
import com.gary.bilibili.social.controller.CollectionController;
import com.gary.bilibili.social.exception.GlobalExceptionHandler;
import com.gary.bilibili.social.service.impl.CollectionServiceImpl;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.DockerImageName;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

@Testcontainers
class CollectionFolderDeletionMySqlIT {
    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"))
            .withDatabaseName("bilibili").withUsername("bilibili").withPassword("bilibili_test");

    @Test
    void deletesOnlyOwnedFolderMembershipsWithoutDoubleCountingRetries() throws Exception {
        var dataSource = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        Flyway.configure().dataSource(dataSource).load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        jdbc.update("insert into video (id, user_id, title, file_md5, status) values (101, 11, '视频甲', 'a', 1), (102, 11, '视频乙', 'b', 1)");
        jdbc.update("insert into video_stats (video_id, collect_count) values (101, 3), (102, 2)");
        jdbc.update("insert into collection_folder (id, user_id, name, video_count) values (7, 1, '待删除', 2), (8, 1, '保留', 1), (9, 2, '其他账号', 1)");
        jdbc.update("""
                insert into collection (user_id, video_id, folder_id, status, create_time) values
                (1, 101, 0, 1, '2026-09-20 10:00:00'), (1, 101, 7, 1, '2026-09-21 10:00:00'),
                (1, 101, 8, 1, '2026-09-22 10:00:00'), (1, 102, 7, 1, '2026-09-23 10:00:00'),
                (2, 102, 9, 1, '2026-09-24 10:00:00')
                """);
        var configuration = new Configuration(new Environment("collections", new JdbcTransactionFactory(), dataSource));
        configuration.addMapper(CollectionMapper.class);
        configuration.addMapper(CollectionFolderMapper.class);
        var session = new SqlSessionFactoryBuilder().build(configuration).openSession(true);
        var stats = mock(VideoInteractionStats.class);
        var analytics = mock(CreatorAnalyticsDirtyPublisher.class);
        var transactionManager = new org.springframework.jdbc.datasource.DataSourceTransactionManager(dataSource);
        var service = new CollectionServiceImpl(session.getMapper(CollectionMapper.class),
                session.getMapper(CollectionFolderMapper.class), stats, analytics) {
            @Override
            public void deleteFolder(Long folderId) {
                new org.springframework.transaction.support.TransactionTemplate(transactionManager)
                        .executeWithoutResult(ignored -> super.deleteFolder(folderId));
            }
        };
        var mvc = MockMvcBuilders.standaloneSetup(new CollectionController(service))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        try (session; var login = mockStatic(StpUtil.class)) {
            login.when(StpUtil::getLoginIdAsLong).thenReturn(1L);
            mvc.perform(delete("/api/collection/folder/7").header("X-Collection-Account", 2))
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorMsg").value("登录账号已变化"));
            mvc.perform(delete("/api/collection/folder/9"))
                    .andExpect(jsonPath("$.errorMsg").value("收藏夹不存在或无权访问"));
            assertThat(jdbc.queryForObject("select deleted from collection_folder where id = 9", Integer.class)).isZero();

            mvc.perform(delete("/api/collection/folder/7").header("X-Collection-Account", 1))
                    .andExpect(jsonPath("$.success").value(true));
            mvc.perform(delete("/api/collection/folder/7").header("X-Collection-Account", 1))
                    .andExpect(jsonPath("$.success").value(true));
            mvc.perform(get("/api/collection/status/101"))
                    .andExpect(jsonPath("$.data", contains(0, 8)));

            assertThat(jdbc.queryForObject("select deleted from collection_folder where id = 7", Integer.class)).isOne();
            assertThat(jdbc.queryForObject("select video_count from collection_folder where id = 7", Integer.class)).isZero();
            assertThat(jdbc.queryForObject("select count(*) from collection where folder_id = 7 and status = 1", Integer.class)).isZero();
            assertThat(jdbc.queryForObject("select count(*) from collection where folder_id in (0, 8, 9) and status = 1", Integer.class)).isEqualTo(3);
            assertThat(jdbc.queryForObject("select count(*) from collection where folder_id = 7 and status = 0", Integer.class)).isEqualTo(2);
        }
        verify(stats).changeCollections(101, -1);
        verify(stats).changeCollections(102, -1);
        verify(analytics).publish(101, java.time.LocalDate.of(2026, 9, 21));
        verify(analytics).publish(102, java.time.LocalDate.of(2026, 9, 23));
    }
}
