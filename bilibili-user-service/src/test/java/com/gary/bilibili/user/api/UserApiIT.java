package com.gary.bilibili.user.api;

import com.gary.bilibili.user.BilibiliUserApplication;
import com.gary.bilibili.user.constant.UserRedisConstant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureTestRestTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.mysql.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

@Testcontainers
@ActiveProfiles("test")
@AutoConfigureTestRestTemplate
@SpringBootTest(
        classes = BilibiliUserApplication.class,
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class UserApiIT {

    private static final String PHONE = "13800009999";
    private static final String USERNAME = "api_e2e_user";
    private static final String PASSWORD = "ApiE2e123";

    @Container
    static final MySQLContainer MYSQL = new MySQLContainer(DockerImageName.parse("mysql:8.4"))
            .withDatabaseName("bilibili")
            .withUsername("bilibili")
            .withPassword("bilibili_test");

    @Container
    static final GenericContainer<?> REDIS = new GenericContainer<>(DockerImageName.parse("redis:7.4-alpine"))
            .withExposedPorts(6379);

    @DynamicPropertySource
    static void registerInfrastructure(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
        registry.add("spring.data.redis.password", () -> "");
    }

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private StringRedisTemplate redisTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void shouldMigrateRegisterLoginAndReadCurrentUserThroughHttpApi() {
        Integer migrationCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM flyway_schema_history WHERE success = 1", Integer.class);
        assertThat(migrationCount).isEqualTo(16);

        HttpHeaders operationsHeaders = jsonHeaders();
        operationsHeaders.set("X-Admin-Token", "change-me-in-production");
        ResponseEntity<JsonNode> failedMessages = restTemplate.exchange(
                "/api/admin/mq/failures",
                HttpMethod.GET,
                new HttpEntity<>(operationsHeaders),
                JsonNode.class);
        assertThat(failedMessages.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(failedMessages.getBody()).isNotNull();
        assertThat(failedMessages.getBody().at("/data/total").asLong()).isZero();
        assertThat(failedMessages.getHeaders().getFirst("X-Request-Id")).isNotBlank();
        assertThat(failedMessages.getHeaders().getFirst("X-Trace-Id")).matches("[0-9a-f]{16,32}");

        JsonNode sendCode = post("/api/user/code", Map.of("phone", PHONE));
        assertThat(sendCode.path("success").asBoolean()).isTrue();

        String code = redisTemplate.opsForValue().get(UserRedisConstant.LOGIN_CODE_PREFIX + PHONE);
        assertThat(code).matches("\\d{6}");

        ResponseEntity<JsonNode> registerResponse = postResponse("/api/user/register", Map.of(
                "phone", PHONE,
                "code", code,
                "username", USERNAME,
                "password", PASSWORD,
                "terminal", "api-e2e"));
        JsonNode register = registerResponse.getBody();
        assertThat(register).isNotNull();
        assertThat(register.path("success").asBoolean()).isTrue();
        String token = register.at("/data/token").asText();
        assertThat(token).isNotBlank();
        assertThat(register.at("/data/expiresIn").asLong()).isEqualTo(900);
        assertThat(register.toString()).doesNotContain("bili_refresh");
        String originalRefreshCookie = refreshCookie(registerResponse);
        assertThat(registerResponse.getHeaders().getFirst(HttpHeaders.SET_COOKIE))
                .contains("HttpOnly")
                .contains("SameSite=Strict")
                .contains("Path=/api/user");
        assertThat(registerResponse.getHeaders().get(HttpHeaders.SET_COOKIE))
                .allSatisfy(cookie -> assertThat(cookie).doesNotStartWith("satoken="));

        HttpHeaders authenticatedHeaders = jsonHeaders();
        authenticatedHeaders.set("satoken", token);
        ResponseEntity<JsonNode> currentUserResponse = restTemplate.exchange(
                "/api/user/me",
                HttpMethod.GET,
                new HttpEntity<>(authenticatedHeaders),
                JsonNode.class);
        assertThat(currentUserResponse.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(currentUserResponse.getBody()).isNotNull();
        assertThat(currentUserResponse.getBody().path("success").asBoolean()).isTrue();
        assertThat(currentUserResponse.getBody().at("/data/username").asText()).isEqualTo(USERNAME);

        HttpHeaders refreshHeaders = jsonHeaders();
        refreshHeaders.set(HttpHeaders.COOKIE, originalRefreshCookie);
        ResponseEntity<JsonNode> refreshResponse = restTemplate.exchange(
                "/api/user/refresh",
                HttpMethod.POST,
                new HttpEntity<>(Map.of(), refreshHeaders),
                JsonNode.class);
        assertThat(refreshResponse.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(refreshResponse.getBody()).isNotNull();
        assertThat(refreshResponse.getBody().path("success").asBoolean()).isTrue();
        assertThat(refreshResponse.getBody().at("/data/token").asText()).isNotEqualTo(token);
        String rotatedRefreshCookie = refreshCookie(refreshResponse);
        assertThat(rotatedRefreshCookie).isNotEqualTo(originalRefreshCookie);

        ResponseEntity<JsonNode> replayResponse = restTemplate.exchange(
                "/api/user/refresh",
                HttpMethod.POST,
                new HttpEntity<>(Map.of(), refreshHeaders),
                JsonNode.class);
        assertThat(replayResponse.getStatusCode().value()).isEqualTo(401);
        assertThat(replayResponse.getBody()).isNotNull();
        assertThat(replayResponse.getBody().path("success").asBoolean()).isFalse();

        HttpHeaders rotatedHeaders = jsonHeaders();
        rotatedHeaders.set(HttpHeaders.COOKIE, rotatedRefreshCookie);
        ResponseEntity<JsonNode> logoutResponse = restTemplate.exchange(
                "/api/user/logout",
                HttpMethod.POST,
                new HttpEntity<>(Map.of(), rotatedHeaders),
                JsonNode.class);
        assertThat(logoutResponse.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(logoutResponse.getHeaders().getFirst(HttpHeaders.SET_COOKIE))
                .contains("bili_refresh=")
                .contains("Max-Age=0")
                .contains("HttpOnly");

        JsonNode login = post("/api/user/login", Map.of(
                "username", USERNAME,
                "password", PASSWORD,
                "terminal", "api-e2e"));
        assertThat(login.path("success").asBoolean()).isTrue();
        assertThat(login.at("/data/token").asText()).isNotBlank();

        ResponseEntity<String> metrics = restTemplate.getForEntity("/actuator/prometheus", String.class);
        assertThat(metrics.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(metrics.getBody())
                .contains("bilibili_api_duration_seconds_count")
                .contains("api=\"user_login\"")
                .contains("api=\"user_register\"");
    }

    @Test
    void readsOnlyTheSignedInUsersVisibleRepliesAndReviewResults() {
        String phone = "13800009998";
        post("/api/user/code", Map.of("phone", phone));
        String code = redisTemplate.opsForValue().get(UserRedisConstant.LOGIN_CODE_PREFIX + phone);
        JsonNode register = post("/api/user/register", Map.of(
                "phone", phone, "code", code, "username", "notification_reader",
                "password", PASSWORD, "terminal", "notification-test"));
        long userId = register.at("/data/user/id").asLong();
        assertThat(userId).isPositive();
        HttpHeaders headers = jsonHeaders();
        headers.set("satoken", register.at("/data/token").asText());
        seedNotifications(userId);

        assertThat(getNotifications("?type=reply", jsonHeaders()).getStatusCode().value()).isEqualTo(401);
        assertThat(getNotifications("/unread-count", jsonHeaders()).getStatusCode().value()).isEqualTo(401);
        assertThat(markNotificationRead("reply", 7203, jsonHeaders()).getStatusCode().value()).isEqualTo(401);
        assertThat(markAllNotificationsRead(userId, jsonHeaders()).getStatusCode().value()).isEqualTo(401);
        assertThat(markAllNotificationsRead(7010, headers).getStatusCode().value()).isEqualTo(409);
        assertUnreadCount(headers, 3);
        var firstResponse = getNotifications("?type=reply&size=1", headers);
        assertThat(firstResponse.getHeaders().getCacheControl()).isEqualTo("no-store");
        assertThat(firstResponse.getBody()).isNotNull();
        JsonNode first = firstResponse.getBody().path("data");
        assertThat(first.at("/items/0/id").asLong()).isEqualTo(7203);
        assertThat(first.at("/items/0/actorName").asText()).isEqualTo("回复者");
        assertThat(first.at("/items/0/read").asBoolean(true)).isFalse();
        var next = getNotifications("?type=reply&beforeTime=2026-11-25T10:00:00&beforeId=7203", headers);
        assertThat(next.getBody()).isNotNull();
        assertThat(next.getBody().at("/data/items").size()).isEqualTo(1);
        assertThat(next.getBody().at("/data/items/0/id").asLong()).isEqualTo(7202);

        var reviews = getNotifications("?type=review&userId=7010", headers);
        assertThat(reviews.getBody()).isNotNull();
        assertThat(reviews.getBody().at("/data/items").size()).isEqualTo(1);
        assertThat(reviews.getBody().at("/data/items/0/videoId").asLong()).isEqualTo(7102);
        assertThat(reviews.getBody().at("/data/items/0/reviewStatus").asInt()).isEqualTo(2);

        assertThat(markNotificationRead("reply", 7203, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(markNotificationRead("reply", 7203, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(markNotificationRead("reply", 7204, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(markNotificationRead("review", 7204, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(markNotificationRead("review", 7205, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(markNotificationRead("other", 7203, headers).getBody().path("success").asBoolean()).isFalse();
        assertUnreadCount(headers, 2);
        JsonNode readReplies = getNotifications("?type=reply", headers).getBody().at("/data/items");
        assertThat(readReplies.at("/0/read").asBoolean()).isTrue();
        assertThat(readReplies.at("/1/read").asBoolean(true)).isFalse();
        assertThat(getNotifications("?type=review", headers).getBody().at("/data/items/0/read").asBoolean(true)).isFalse();

        assertThat(markAllNotificationsRead(userId, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(markAllNotificationsRead(userId, headers).getBody().path("success").asBoolean()).isTrue();
        assertThat(jdbcTemplate.queryForList("""
                select concat(notification_type, ':', source_id)
                from user_notification_read where user_id = ? order by notification_type, source_id
                """, String.class, userId)).containsExactly("reply:7202", "reply:7203", "review:7203");
        assertThat(jdbcTemplate.queryForObject("select count(*) from user_notification_read where user_id = 7010",
                Long.class)).isZero();
        assertUnreadCount(headers, 0);
        assertThat(getNotifications("?type=review", headers).getBody().at("/data/items/0/read").asBoolean()).isTrue();
        assertThat(getNotifications("?type=reply&beforeTime=2026-11-25T10:00:00&beforeId=7203", headers)
                .getBody().at("/data/items/0/read").asBoolean()).isTrue();

        jdbcTemplate.update("""
                insert into comment (id, video_id, user_id, parent_id, reply_to_id, content, status)
                values (7211, 7101, 7010, 7201, 0, '后来收到的新回复', 0)
                """);
        assertUnreadCount(headers, 1);

        jdbcTemplate.update("update video set status = 3 where id = 7101");
        var offline = getNotifications("?type=reply", headers);
        assertThat(offline.getBody()).isNotNull();
        assertThat(offline.getBody().at("/data/items").size()).isZero();
        assertUnreadCount(headers, 0);
    }

    private void seedNotifications(long userId) {
        jdbcTemplate.update("""
                insert into sys_user (id, username, nickname, phone, deleted) values
                (7010, 'notification_actor', '回复者', '13800009997', 0),
                (7011, 'deleted_thread_author', '已删除的评论作者', '13800009996', 1)
                """);
        jdbcTemplate.update("""
                insert into video (id, user_id, title, file_md5, status) values
                (7101, 7010, '公开视频', 'public-demo', 1),
                (7102, ?, '本人投稿', 'own-demo', 2),
                (7103, 7010, '他人投稿', 'other-demo', 2)
                """, userId);
        jdbcTemplate.update("""
                insert into comment (id, video_id, user_id, parent_id, reply_to_id, content, status, create_time) values
                (7201, 7101, ?, 0, 0, '原评论', 0, '2026-11-25 09:00:00'),
                (7202, 7101, 7010, 7201, 0, '回复顶层评论', 0, '2026-11-25 10:00:00'),
                (7203, 7101, 7010, 7201, ?, '直接回复', 0, '2026-11-25 10:00:00'),
                (7204, 7101, 7010, 7201, ?, '被屏蔽', 1, '2026-11-25 11:00:00'),
                (7205, 7101, ?, 7201, ?, '回复自己', 0, '2026-11-25 11:00:00'),
                (7206, 7101, 7010, 0, 0, '未参与的线程', 0, '2026-11-25 09:00:00'),
                (7207, 7101, 7010, 7206, ?, '指向未参与用户', 0, '2026-11-25 11:00:00'),
                (7208, 7101, 7011, 0, 0, '不可见的根评论', 0, '2026-11-25 09:00:00'),
                (7209, 7101, ?, 7208, 7011, '曾参与不可见评论', 0, '2026-11-25 10:00:00'),
                (7210, 7101, 7010, 7208, ?, '回复不可见评论中的用户', 0, '2026-11-25 11:00:00')
                """, userId, userId, userId, userId, userId, userId, userId, userId);
        jdbcTemplate.update("""
                insert into content_audit_log
                    (id, target_type, target_id, action, operator_id, previous_status, current_status, remark)
                values (7203, 'VIDEO', 7102, 'REJECT', 7010, 0, 2, '请补充说明'),
                       (7204, 'VIDEO', 7103, 'REJECT', 7010, 0, 2, '只对他人可见'),
                       (7205, 'VIDEO', 7102, 'OFFLINE', 7010, 1, 3, '下架记录')
                """);
    }

    private ResponseEntity<JsonNode> getNotifications(String query, HttpHeaders headers) {
        return restTemplate.exchange("/api/user/notifications" + query, HttpMethod.GET,
                new HttpEntity<>(headers), JsonNode.class);
    }

    private ResponseEntity<JsonNode> markNotificationRead(String type, long id, HttpHeaders headers) {
        return restTemplate.exchange("/api/user/notifications/{type}/{id}/read", HttpMethod.PUT,
                new HttpEntity<>(headers), JsonNode.class, type, id);
    }

    private ResponseEntity<JsonNode> markAllNotificationsRead(long expectedAccount, HttpHeaders headers) {
        HttpHeaders requestHeaders = new HttpHeaders();
        requestHeaders.addAll(headers);
        requestHeaders.set("X-Notification-Account", Long.toString(expectedAccount));
        return restTemplate.exchange("/api/user/notifications/read-all", HttpMethod.PUT,
                new HttpEntity<>(requestHeaders), JsonNode.class);
    }

    private void assertUnreadCount(HttpHeaders headers, long count) {
        var response = getNotifications("/unread-count", headers);
        assertThat(response.getHeaders().getCacheControl()).isEqualTo("no-store");
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().path("data").asLong(-1)).isEqualTo(count);
    }

    private JsonNode post(String path, Map<String, String> body) {
        return postResponse(path, body).getBody();
    }

    private ResponseEntity<JsonNode> postResponse(String path, Map<String, String> body) {
        ResponseEntity<JsonNode> response = restTemplate.exchange(
                path,
                HttpMethod.POST,
                new HttpEntity<>(body, jsonHeaders()),
                JsonNode.class);
        assertThat(response.getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(response.getBody()).isNotNull();
        return response;
    }

    private String refreshCookie(ResponseEntity<?> response) {
        String setCookie = response.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
        assertThat(setCookie).isNotBlank();
        return setCookie.substring(0, setCookie.indexOf(';'));
    }

    private HttpHeaders jsonHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }
}
