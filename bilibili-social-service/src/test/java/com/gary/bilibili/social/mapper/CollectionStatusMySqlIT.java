package com.gary.bilibili.social.mapper;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.analytics.CreatorAnalyticsDirtyPublisher;
import com.gary.bilibili.common.social.VideoInteractionStats;
import com.gary.bilibili.social.controller.CollectionController;
import com.gary.bilibili.social.exception.GlobalExceptionHandler;
import com.gary.bilibili.social.service.impl.CollectionServiceImpl;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.utility.DockerImageName;

import static org.hamcrest.Matchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
class CollectionStatusMySqlIT {
    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"))
            .withDatabaseName("bilibili").withUsername("bilibili").withPassword("bilibili_test");

    @Test
    void returnsOnlyVisibleMembershipsAndRejectsWritesAfterAnAccountChange() throws Exception {
        var dataSource = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        Flyway.configure().dataSource(dataSource).load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        jdbc.update("insert into video (id, user_id, title, file_md5, status) values (101, 11, '公开视频', 'fixture', 1)");
        jdbc.update("""
                insert into collection_folder (id, user_id, name, deleted) values
                (7, 1, '我的收藏', 0), (8, 2, '其他账号', 0), (9, 1, '已删除', 1), (10, 1, '已取消', 0)
                """);
        jdbc.update("""
                insert into collection (user_id, video_id, folder_id, status) values
                (1, 101, 0, 1), (1, 101, 7, 1), (2, 101, 8, 1),
                (1, 101, 8, 1), (1, 101, 9, 1), (1, 101, 10, 0)
                """);
        var configuration = new Configuration(new Environment("collections", new JdbcTransactionFactory(), dataSource));
        configuration.setLocalCacheScope(LocalCacheScope.STATEMENT);
        configuration.addMapper(CollectionMapper.class);

        try (var session = new SqlSessionFactoryBuilder().build(configuration).openSession(true);
             var login = mockStatic(StpUtil.class)) {
            var service = new CollectionServiceImpl(session.getMapper(CollectionMapper.class),
                    mock(CollectionFolderMapper.class), mock(VideoInteractionStats.class),
                    mock(CreatorAnalyticsDirtyPublisher.class));
            var mvc = MockMvcBuilders.standaloneSetup(new CollectionController(service))
                    .setControllerAdvice(new GlobalExceptionHandler()).build();
            login.when(StpUtil::getLoginIdAsLong).thenReturn(1L);

            mvc.perform(delete("/api/collection")
                            .header("X-Collection-Account", 2)
                            .contentType(MediaType.APPLICATION_JSON).content("""
                                    {"videoId":101,"folderId":0}
                                    """))
                    .andExpect(jsonPath("$.success").value(false))
                    .andExpect(jsonPath("$.errorMsg").value("登录账号已变化"));
            mvc.perform(get("/api/collection/status/101").param("userId", "2"))
                    .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data", contains(0, 7)));

            login.when(StpUtil::getLoginIdAsLong).thenReturn(2L);
            mvc.perform(get("/api/collection/status/101")).andExpect(jsonPath("$.data", contains(8)));

            jdbc.update("update video set status = 3 where id = 101");
            mvc.perform(get("/api/collection/status/101")).andExpect(jsonPath("$.data").isEmpty());
        }
    }
}
