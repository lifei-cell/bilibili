package com.gary.bilibili.video.repository;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.video.controller.WatchHistoryController;
import com.gary.bilibili.video.dto.WatchHistoryRequests;
import com.gary.bilibili.video.exception.GlobalExceptionHandler;
import com.gary.bilibili.video.service.WatchHistoryService;
import com.gary.bilibili.video.vo.WatchHistoryVO;
import com.jayway.jsonpath.JsonPath;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mockStatic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
class WatchHistoryMySqlIT {

    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"));
    private static final String ACCOUNT = "X-Watch-History-Account";
    private static final String HISTORY = "/api/video/history";
    private static JdbcTemplate jdbc;
    private static WatchHistoryService history;

    @BeforeAll
    static void migrate() {
        var source = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        jdbc = new JdbcTemplate(source);
        history = new WatchHistoryService(new WatchHistoryRepository(jdbc));
        for (long id : List.of(101L, 102L, 103L, 104L, 105L, 106L, 107L)) {
            jdbc.update("insert into video (id, user_id, title, file_md5, status) values (?, 3, ?, 'source', 1)",
                    id, "视频 " + id);
        }
    }

    @BeforeEach
    void reset() {
        jdbc.update("delete from user_watch_history");
        jdbc.update("update video set status = 1, deleted = 0 where id between 101 and 107");
    }

    @Test
    void supportsAccountScopedResumeDeletionAndReopeningThroughHttp() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new WatchHistoryController(history))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        try (var login = mockStatic(StpUtil.class)) {
            login.when(StpUtil::getLoginIdAsLong).thenReturn(11L);
            var result = mvc.perform(put(HISTORY + "/101").header(ACCOUNT, 11)
                            .contentType("application/json").content(updateJson("0", 15_000)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.success").value(true)).andReturn();
            String revision = JsonPath.read(result.getResponse().getContentAsString(), "$.data");
            mvc.perform(get(HISTORY + "/101").header(ACCOUNT, 11))
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data.revision").value(revision))
                    .andExpect(jsonPath("$.data.progress.positionMs").value(15_000));
            mvc.perform(get(HISTORY).header(ACCOUNT, 11).param("userId", "12"))
                    .andExpect(jsonPath("$.data[0].videoId").value(101));
            login.when(StpUtil::getLoginIdAsLong).thenReturn(12L);
            mvc.perform(get(HISTORY).header(ACCOUNT, 12)).andExpect(jsonPath("$.data.length()").value(0));
            mvc.perform(delete(HISTORY + "/101").header(ACCOUNT, 11)).andExpect(status().isForbidden());
            assertThat(history.find(11, 101).revision()).isEqualTo(revision);

            login.when(StpUtil::getLoginIdAsLong).thenReturn(11L);
            mvc.perform(delete(HISTORY + "/101").header(ACCOUNT, 11)).andExpect(jsonPath("$.success").value(true));
            mvc.perform(delete(HISTORY + "/101").header(ACCOUNT, 11)).andExpect(jsonPath("$.success").value(true));
            mvc.perform(put(HISTORY + "/101").header(ACCOUNT, 11)
                            .contentType("application/json").content(updateJson(revision, 25_000)))
                    .andExpect(status().isConflict());
            mvc.perform(get(HISTORY).header(ACCOUNT, 11)).andExpect(jsonPath("$.data.length()").value(0));
            String afterDeletion = history.find(11, 101).revision();
            mvc.perform(put(HISTORY + "/101").header(ACCOUNT, 11)
                            .contentType("application/json").content(updateJson(afterDeletion, 400)))
                    .andExpect(jsonPath("$.success").value(true));
            mvc.perform(put(HISTORY + "/101").header(ACCOUNT, 11).contentType("application/json")
                            .content(updateJson(history.find(11, 101).revision(), 30_001)))
                    .andExpect(jsonPath("$.success").value(false));
            assertThat(history.find(11, 101).progress().positionMs()).isEqualTo(400);
        }
    }

    @Test
    void importsOnlyMissingHistoryAndHidesUnavailableVideos() {
        history.save(11, 101, new WatchHistoryRequests.Update("0", progress(9_000))).orElseThrow();
        history.delete(11, 102);
        var legacy = List.of(legacy(102), legacy(104), legacy(103), legacy(101));
        history.importLegacy(11, legacy);
        history.importLegacy(11, legacy);
        assertThat(history.recent(11, false, 100)).extracting(WatchHistoryVO.Entry::videoId).containsExactly(101L, 104L, 103L);
        assertThat(history.find(11, 101).progress().positionMs()).isEqualTo(9_000);
        assertThat(history.find(11, 102).progress()).isNull();
        String revision = history.find(11, 104).revision();
        jdbc.update("update video set status = 3 where id = 104");
        assertThat(history.recent(11, false, 100)).extracting(WatchHistoryVO.Entry::videoId).containsExactly(101L, 103L);
        assertThat(history.find(11, 104).progress()).isNull();
        assertThat(history.save(11, 104, new WatchHistoryRequests.Update(revision, progress(4_000)))).isEmpty();
    }

    @Test
    void selectsResumableVideosBeforeLimitingAndKeepsFullHistoryAvailable() throws Exception {
        var records = List.of(progress(800), progress(10_000), new WatchHistoryRequests.Progress(30_000, 30_000, true),
                progress(0), progress(30_000), progress(500), progress(700));
        for (int index = 0; index < records.size(); index++) {
            history.save(11, 101 + index, new WatchHistoryRequests.Update("0", records.get(index))).orElseThrow();
        }
        history.save(22, 103, new WatchHistoryRequests.Update("0", progress(5_000))).orElseThrow();
        jdbc.update("update user_watch_history set updated_at = timestampadd(second, video_id, '2026-11-01')");
        jdbc.update("update video set status = 3 where id = 106");
        jdbc.update("update video set deleted = 1 where id = 107");

        var mvc = MockMvcBuilders.standaloneSetup(new WatchHistoryController(history))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        try (var login = mockStatic(StpUtil.class)) {
            login.when(StpUtil::getLoginIdAsLong).thenReturn(11L);
            mvc.perform(get(HISTORY).header(ACCOUNT, 11).param("unfinished", "true").param("limit", "2"))
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data.length()").value(2))
                    .andExpect(jsonPath("$.data[0].videoId").value(102))
                    .andExpect(jsonPath("$.data[1].videoId").value(101))
                    .andExpect(jsonPath("$.data[0].progress.positionMs").value(10_000));
            mvc.perform(get(HISTORY).header(ACCOUNT, 11).param("unfinished", "true").param("limit", "1"))
                    .andExpect(jsonPath("$.data.length()").value(1))
                    .andExpect(jsonPath("$.data[0].videoId").value(102));
            mvc.perform(get(HISTORY).header(ACCOUNT, 11))
                    .andExpect(jsonPath("$.data.length()").value(5))
                    .andExpect(jsonPath("$.data[0].videoId").value(105))
                    .andExpect(jsonPath("$.data[2].progress.completed").value(true));
        }
    }

    @Test
    void onlyOneDeviceCanWriteTheSameRevision() throws Exception {
        String revision = history.save(11, 101, new WatchHistoryRequests.Update("0", progress(10_000))).orElseThrow();
        var start = new CountDownLatch(1);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = pool.submit(() -> {
                assertThat(start.await(5, TimeUnit.SECONDS)).isTrue();
                return history.save(11, 101, new WatchHistoryRequests.Update(revision, progress(2_000)));
            });
            var second = pool.submit(() -> {
                assertThat(start.await(5, TimeUnit.SECONDS)).isTrue();
                return history.save(11, 101, new WatchHistoryRequests.Update(revision, progress(4_000)));
            });
            start.countDown();
            var winner = List.of(first.get(5, TimeUnit.SECONDS), second.get(5, TimeUnit.SECONDS)).stream()
                    .flatMap(java.util.Optional::stream).toList();
            assertThat(winner).containsExactly(history.find(11, 101).revision());
            assertThat(history.find(11, 101).progress().positionMs()).isIn(2_000, 4_000);
        }
    }

    private static String updateJson(String revision, int position) {
        return """
                {"revision":"%s","progress":{"positionMs":%d,"durationMs":30000,"completed":false}}
                """.formatted(revision, position);
    }

    private static WatchHistoryRequests.LegacyEntry legacy(long videoId) {
        return new WatchHistoryRequests.LegacyEntry(videoId, progress(5_000));
    }

    private static WatchHistoryRequests.Progress progress(int positionMs) {
        return new WatchHistoryRequests.Progress(positionMs, 30_000, false);
    }
}
