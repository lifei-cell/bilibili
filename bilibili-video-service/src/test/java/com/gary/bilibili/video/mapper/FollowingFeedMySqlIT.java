package com.gary.bilibili.video.mapper;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.video.controller.FollowingFeedController;
import com.gary.bilibili.video.exception.GlobalExceptionHandler;
import com.gary.bilibili.video.service.FollowingFeedService;
import com.gary.bilibili.video.vo.FollowingVideoVO;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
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

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mockStatic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
class FollowingFeedMySqlIT {

    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"))
            .withDatabaseName("bilibili").withUsername("bilibili").withPassword("bilibili_test");

    @Test
    void followsPublicationOrderAndRechecksMembershipAndVisibilityOnEachPage() throws Exception {
        var dataSource = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        Flyway.configure().dataSource(dataSource).load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        seed(jdbc);
        var config = new Configuration(new Environment("following-feed-test", new JdbcTransactionFactory(), dataSource));
        config.setMapUnderscoreToCamelCase(true);
        config.setLocalCacheScope(LocalCacheScope.STATEMENT);
        config.addMapper(FollowingFeedMapper.class);

        try (var session = new SqlSessionFactoryBuilder().build(config).openSession(true);
             var login = mockStatic(StpUtil.class)) {
            var service = new FollowingFeedService(session.getMapper(FollowingFeedMapper.class));
            var mvc = MockMvcBuilders.standaloneSetup(new FollowingFeedController(service))
                    .setControllerAdvice(new GlobalExceptionHandler()).build();
            login.when(StpUtil::getLoginIdAsLong).thenReturn(1L);

            var first = service.list(2, null, null);
            assertThat(first.items()).extracting(FollowingVideoVO::getId).containsExactly(102L, 101L);
            assertThat(first.items().getFirst().getAuthorName()).isEqualTo("作者三");
            assertThat(first.items().getFirst().getViewCount()).isEqualTo(7L);
            assertThat(first.items().getLast().getDanmuCount()).isZero();
            var cursor = first.nextCursor();
            assertThat(cursor.publishedAt()).isEqualTo(LocalDateTime.parse("2026-11-26T10:00:00"));
            assertThat(cursor.videoId()).isEqualTo(101);

            mvc.perform(get("/api/video/following").param("size", "1"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.success").value(true))
                    .andExpect(jsonPath("$.data.items[0].id").value(102))
                    .andExpect(jsonPath("$.data.nextCursor.publishedAt").value("2026-11-26T10:00:00"));
            mvc.perform(get("/api/video/following").param("beforeId", "102"))
                    .andExpect(jsonPath("$.success").value(false));

            video(jdbc, 111, 2, 1, 0, "2026-11-27 12:00:00");
            var second = service.list(2, cursor.publishedAt(), cursor.videoId());
            assertThat(second.items()).extracting(FollowingVideoVO::getId).containsExactly(103L, 104L);
            assertThat(second.nextCursor()).isNull();

            jdbc.update("update follow set status = 0 where follower_id = 1 and followed_id = 2");
            jdbc.update("update video set status = 3 where id = 102");
            assertThat(service.list(20, null, null).items())
                    .extracting(FollowingVideoVO::getId).containsExactly(103L, 104L);

            login.when(StpUtil::getLoginIdAsLong).thenReturn(9L);
            mvc.perform(get("/api/video/following").param("userId", "1")
                            .param("beforeTime", "2026-11-28T00:00:00").param("beforeId", "999"))
                    .andExpect(jsonPath("$.data.items.length()").value(1))
                    .andExpect(jsonPath("$.data.items[0].id").value(207));
        }
    }

    private void seed(JdbcTemplate jdbc) {
        jdbc.update("""
                insert into sys_user (id, username, nickname, phone, status, deleted) values
                (1, 'viewer', '读者', '1', 0, 0), (2, 'author2', '作者二', '2', 0, 0),
                (3, 'author3', '作者三', '3', 0, 0), (4, 'disabled', '封禁', '4', 1, 0),
                (5, 'other', '其他作者', '5', 0, 0), (6, 'deleted', '已删除', '6', 0, 1),
                (9, 'other-viewer', '其他读者', '9', 0, 0)
                """);
        jdbc.update("""
                insert into follow (follower_id, followed_id, status) values
                (1, 2, 1), (1, 3, 1), (1, 4, 1), (1, 5, 0), (1, 6, 1), (9, 5, 1)
                """);
        video(jdbc, 101, 2, 1, 0, "2026-11-20 10:00:00");
        video(jdbc, 102, 3, 1, 0, "2026-11-21 10:00:00");
        video(jdbc, 103, 3, 1, 0, "2026-11-24 10:00:00");
        video(jdbc, 104, 3, 1, 0, "2026-11-19 10:00:00");
        video(jdbc, 201, 2, 0, 0, "2026-11-26 12:00:00");
        video(jdbc, 202, 2, 2, 0, "2026-11-26 12:00:00");
        video(jdbc, 203, 2, 3, 0, "2026-11-26 12:00:00");
        video(jdbc, 204, 2, 1, 1, "2026-11-26 12:00:00");
        video(jdbc, 205, 4, 1, 0, "2026-11-26 12:00:00");
        video(jdbc, 206, 6, 1, 0, "2026-11-26 12:00:00");
        video(jdbc, 207, 5, 1, 0, "2026-11-26 12:00:00");
        jdbc.update("insert into video_stats (video_id, view_count) values (102, 7)");
        jdbc.update("""
                insert into content_audit_log
                    (target_type, target_id, action, operator_id, previous_status, current_status, create_time)
                values ('VIDEO', 101, 'APPROVE', 1, 0, 1, '2026-11-26 10:00:00'),
                       ('VIDEO', 101, 'RESTORE', 1, 3, 1, '2026-11-27 10:00:00'),
                       ('VIDEO', 102, 'APPROVE', 1, 0, 1, '2026-11-26 10:00:00'),
                       ('VIDEO', 104, 'RESTORE', 1, 3, 1, '2026-11-27 10:00:00')
                """);
    }

    private void video(JdbcTemplate jdbc, long id, long author, int status, int deleted, String createdAt) {
        jdbc.update("""
                insert into video (id, user_id, title, file_md5, status, deleted, create_time)
                values (?, ?, ?, ?, ?, ?, ?)
                """, id, author, "视频" + id, "md5-" + id, status, deleted, createdAt);
    }
}
