package com.gary.bilibili.video.repository;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.video.controller.WatchLaterController;
import com.gary.bilibili.video.exception.GlobalExceptionHandler;
import com.gary.bilibili.video.service.WatchLaterService;
import com.gary.bilibili.video.vo.WatchLaterVO;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.DockerImageName;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mockStatic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
class WatchLaterMySqlIT {
    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"));
    private static final String PATH = "/api/video/watch-later";
    private static final String ACCOUNT = "X-Watch-Later-Account";
    private static WatchLaterService watchLater;
    private static JdbcTemplate jdbc;

    @BeforeAll
    static void migrate() {
        var source = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        jdbc = new JdbcTemplate(source);
        watchLater = new WatchLaterService(new WatchLaterRepository(jdbc));
        jdbc.update("""
                insert into video (id, user_id, title, file_md5, duration, status, deleted)
                values (101, 1, 'first', 'first', 24, 1, 0), (102, 1, 'second', 'second', 30, 1, 0),
                       (103, 1, 'hidden', 'hidden', 30, 0, 0), (104, 1, 'deleted', 'deleted', 30, 1, 1)
                """);
    }

    @Test
    void savesAndRemovesOnlyForTheSignedInAccount() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new WatchLaterController(watchLater))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        try (var login = mockStatic(StpUtil.class)) {
            login.when(StpUtil::getLoginIdAsLong).thenReturn(11L);
            mvc.perform(put(PATH + "/101").header(ACCOUNT, 11))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.data").value(true));
            mvc.perform(put(PATH + "/101").header(ACCOUNT, 11))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.data").value(true));
            mvc.perform(get(PATH).header(ACCOUNT, 11).param("userId", "22"))
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data.items.length()").value(1))
                    .andExpect(jsonPath("$.data.items[0].videoId").value(101))
                    .andExpect(jsonPath("$.data.items[0].duration").value(24));
            mvc.perform(put(PATH + "/103").header(ACCOUNT, 11)).andExpect(status().isNotFound());
            mvc.perform(put(PATH + "/104").header(ACCOUNT, 11)).andExpect(status().isNotFound());

            login.when(StpUtil::getLoginIdAsLong).thenReturn(22L);
            mvc.perform(get(PATH + "/101").header(ACCOUNT, 22)).andExpect(jsonPath("$.data").value(false));
            mvc.perform(delete(PATH + "/101").header(ACCOUNT, 11)).andExpect(status().isForbidden());
            assertThat(watchLater.contains(11, 101)).isTrue();

            login.when(StpUtil::getLoginIdAsLong).thenReturn(11L);
            mvc.perform(delete(PATH + "/101").header(ACCOUNT, 11)).andExpect(status().isOk());
            mvc.perform(delete(PATH + "/101").header(ACCOUNT, 11)).andExpect(status().isOk());
            mvc.perform(get(PATH + "/101").header(ACCOUNT, 11)).andExpect(jsonPath("$.data").value(false));
        }
    }

    @Test
    void retriesKeepOriginalOrderAndDeletingTheCursorRowDoesNotSkipTheNextPage() {
        assertThat(watchLater.add(33, 101)).isTrue();
        assertThat(watchLater.add(33, 102)).isTrue();
        assertThat(watchLater.add(33, 101)).isTrue();

        var first = watchLater.page(33, null, 1);
        assertThat(first.items()).extracting(WatchLaterVO.Entry::videoId).containsExactly(102L);
        watchLater.remove(33, 102);
        var second = watchLater.page(33, Long.valueOf(first.nextCursor()), 1);
        assertThat(second.items()).extracting(WatchLaterVO.Entry::videoId).containsExactly(101L);
        assertThat(second.nextCursor()).isNull();

        jdbc.update("update video set status = 3 where id = 101");
        try {
            assertThat(watchLater.page(33, null, 1).items()).isEmpty();
            assertThat(watchLater.contains(33, 101)).isFalse();
            watchLater.remove(33, 101);
        } finally {
            jdbc.update("update video set status = 1 where id = 101");
        }
        assertThat(watchLater.page(33, null, 1).items()).isEmpty();
    }
}
