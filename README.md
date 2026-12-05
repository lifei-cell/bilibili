# Bilibili Cloud

当前交付状态、验收入口与待验证范围见 [项目交付说明](docs/PROJECT_DELIVERY.md)。

媒体处理与内容治理演示见 [docs/MEDIA_GOVERNANCE_RUNBOOK.md](docs/MEDIA_GOVERNANCE_RUNBOOK.md)。

转码异常退出、挂起、MinIO 部分写入与迟到 Worker 的验证见 [转码故障矩阵](docs/runbooks/transcode-fault-matrix.md)。

面试准备见 [全项目架构、十五个技术专题与故障案例](docs/interview/README.md)。

一个基于 Java 21、Spring Boot 4、Spring Cloud 和 Vue 3 的视频平台示例项目。项目采用微服务架构，覆盖用户登录、分片上传、视频管理、弹幕、社交互动、搜索以及基于 Canal 的数据同步。

> 仓库同时包含后端微服务和 `bilibili-web` 前端。Nginx 当前只负责 API 反向代理，前端开发服务器默认运行在 `5173`，业务接口统一通过 `/api/**` 调用。

## 功能概览

- 手机验证码、注册、登录、退出和用户资料管理
- 视频分片上传、秒传、合并、发布、播放和列表查询
- 通用事务 Outbox、消费 Inbox 幂等与 FFmpeg/MinIO 视频转码
- HTTP 弹幕接口与 Netty WebSocket 弹幕通道（一次性 Ticket 鉴权）
- 数据库驱动的视频分类接口与前端动态分区
- 关注、点赞、评论、收藏和收藏夹管理
- Elasticsearch 视频搜索、搜索建议和热搜
- Redis 缓存、热点统计、短期 Access Token 与 HttpOnly Refresh Cookie
- Gateway Redis 令牌桶限流、连接池/线程池基线和慢 SQL 指标
- RocketMQ 异步持久化与事件处理
- MySQL Binlog + Canal 驱动的缓存和搜索索引同步
- Nacos 服务注册发现与 Spring Cloud Gateway 统一路由

## 系统架构

```mermaid
flowchart LR
    Client["Vue 3 前端 / API 调试工具"] --> Nginx["Nginx :80"]
    Client --> Gateway["Gateway :8080"]
    Nginx --> Gateway

    Gateway --> User["用户服务 :8081"]
    Gateway --> Video["视频服务 :8082"]
    Gateway --> Danmu["弹幕服务 :8083 / WS :8093"]
    Gateway --> Social["社交服务 :8084"]
    Gateway --> Search["搜索服务 :8085"]

    User --> MySQL[(MySQL)]
    Video --> MySQL
    Danmu --> MySQL
    Social --> MySQL

    User --> Redis[(Redis)]
    Video --> Redis
    Danmu --> Redis
    Social --> Redis
    Search --> Redis

    Video --> MinIO[(MinIO)]
    Video --> RocketMQ[(RocketMQ)]
    Danmu --> RocketMQ
    Social --> RocketMQ

    MySQL --> CanalServer["Canal Server"]
    CanalServer --> CanalService["Canal 同步服务 :8086"]
    CanalService --> RocketMQ
    CanalService --> Elasticsearch[(Elasticsearch)]
    Search --> Elasticsearch

    Gateway -.服务发现.-> Nacos[(Nacos)]
```

## 技术栈

| 分类 | 技术与版本 |
| --- | --- |
| Java | Java 21 |
| Web 框架 | Spring Boot 4.0.0 |
| 微服务 | Spring Cloud 2025.1.0、Spring Cloud Alibaba 2025.1.0.0 |
| 网关与注册中心 | Spring Cloud Gateway、Nacos 3.1.1 |
| 持久层 | MyBatis-Plus 3.5.16、MySQL 8.4 |
| 缓存与认证 | Redis 7.4、Sa-Token 1.45.0 |
| 消息队列 | RocketMQ 5.3.1 |
| 搜索 | Elasticsearch 9.2.2 |
| 对象存储 | MinIO |
| 数据同步 | Canal 1.1.8 |
| 反向代理 | Nginx 1.27 |
| 构建与部署 | Maven、Flyway、Testcontainers、GitHub Actions、Docker Compose |
| 可观测与可靠性 | Prometheus、Grafana、Alertmanager、Loki、Tempo、Micrometer Tracing |

## 模块说明

| 模块 | 默认端口 | 职责 |
| --- | ---: | --- |
| `bilibili-common` | - | 无运行时依赖的统一响应、公共异常和消息契约 |
| `bilibili-common-*` | - | 按需引入的观测、Web、可靠性、MQ 发布与存储适配 |
| `bilibili-gateway` | 8080 | API 路由、服务发现和 WebSocket 转发 |
| `bilibili-user-service` | 8081 | 用户、认证、验证码和资料管理 |
| `bilibili-video-service` | 8082 | 视频上传、对象存储、发布、播放和统计 |
| `bilibili-danmu-service` | 8083 / 8093 | 弹幕查询、发送、批量持久化和 WebSocket |
| `bilibili-social-service` | 8084 | 关注、点赞、评论、收藏和收藏夹 |
| `bilibili-search-service` | 8085 | 视频搜索、搜索建议和热搜 |
| `bilibili-canal-service` | 8086 | 订阅 Binlog，维护缓存、布隆过滤器和 ES 索引 |
| `bilibili-web` | 5173 | Vue 3 视频社区前端 |

## 环境要求

- JDK 21
- Maven 3.9+
- Node.js 20+、npm
- Docker Desktop 或 Docker Engine，支持 Compose v2
- 建议为 Docker 分配至少 6 GB 内存
- 首次启动需要能够访问 Maven 仓库和 Docker 镜像仓库

检查本机环境：

```bash
java -version
mvn -version
docker version
docker compose version
```

## 工程质量基线

后端统一以 `verify` 作为提交门禁，包含编译、单元测试、Failsafe 集成测试、Testcontainers API E2E 和 JaCoCo 覆盖率检查：

```bash
mvn --batch-mode --no-transfer-progress verify
```

API E2E 会临时启动 MySQL 8.4 与 Redis 7.4，验证 Flyway 建表、用户注册、令牌鉴权、当前用户查询和账号登录；本机需要 Docker 可用。业务模块 JaCoCo 行覆盖率下限为 20%，DTO、实体、配置和启动类等结构性代码不计入门禁。

前端统一质量门禁包含 ESLint、Vitest 覆盖率、TypeScript 类型检查和生产构建：

```bash
cd bilibili-web
npm ci
npm run quality
```

GitHub Actions 会对 Push 和 Pull Request 并行执行后端、前端与 Compose 配置校验，工作流见 `.github/workflows/ci.yml`。

浏览器回归分为两层：Push/PR 执行 `npm --prefix bilibili-web run test:e2e`（模拟网关，覆盖页面交互与异常恢复）；定时/手动发布验证额外执行真实服务链路，覆盖页面登录、分片上传、转码、发布、审核后 HLS 播放以及评论刷新持久化。后者不拦截 API、媒体或 WebSocket 响应。

在隔离的演示环境运行完整验证：先在 `bilibili-web` 安装依赖并执行 `npx playwright install --with-deps chromium`，再运行 `scripts/verification/release-validation.sh --run-browser-e2e`。已有运行中的演示服务可直接执行 `scripts/e2e/browser-e2e.sh`。脚本使用 FFmpeg 生成带唯一元数据的短视频，避免秒传跳过转码；默认使用种子演示账号，可通过 `E2E_USERNAME` / `E2E_PASSWORD` 和 `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD` 覆盖。仅用于测试环境，测试会发布、审核并删除自己的视频与评论；软删除、上传对象和任务记录仍保留在测试存储中。失败诊断见 `bilibili-web/test-results` 和 CI 附件，trace 可能包含测试凭证，仅使用测试账号。

## 分环境配置

所有服务默认使用 `dev`，并提供以下配置：

| Profile | 用途 | 配置特点 |
| --- | --- | --- |
| `dev` | 本机开发 | 连接宿主机端口，保留本地开发默认值 |
| `docker` | Compose 部署 | 使用容器服务名和内部端口 |
| `prod` | 生产部署 | 数据库、Redis、Nacos、MQ、对象存储等敏感项必须由环境变量注入 |
| `test` | 自动化测试 | 仅测试资源使用，禁用服务发现并由 Testcontainers 注入依赖地址 |

生产环境变量模板见 `.env.prod.example`，不要将真实密钥提交到仓库：

```bash
SPRING_PROFILES_ACTIVE=prod
```

MySQL 表结构由 `bilibili-common/src/main/resources/db/migration` 统一管理。Flyway 在数据库服务启动时自动校验并迁移；对已有非空数据库使用 baseline 版本 `0` 接管。

## 可观测与可靠性基线

- 全服务开放 `/actuator/prometheus`，关键接口额外记录 `bilibili_api_duration_seconds`，统一携带 `application` 标签。
- HTTP 请求透传或生成 `X-Request-Id`，响应返回 `X-Trace-Id`；日志以 ECS JSON 输出 `requestId`、`traceId`，并由 Promtail 建立 TraceId 检索标签。
- Prometheus 告警覆盖服务存活、关键接口错误率与 P95、JVM 堆压力、RocketMQ 消费积压和应用 DLQ。
- RocketMQ 消费执行统一采用有限重试和退避；最终失败写入 `mq_failed_message`，支持按 Topic/状态分页查询并安全重放。
- Gateway 仅对幂等 GET 请求执行 502/503/504 退避重试，统一配置连接与响应超时，避免写接口重复执行。
- Compose 对 Java 服务设置 CPU/内存限额，并通过 `JAVA_TOOL_OPTIONS` 按容器内存比例约束 JVM。

故障消息接口通过 Gateway 暴露，必须携带 `X-Admin-Token`：

```bash
curl -H "X-Admin-Token: change-me-in-production" \
  "http://localhost:8080/api/admin/mq/failures?status=FAILED&page=1&size=20"

curl -X POST -H "X-Admin-Token: change-me-in-production" -H "Content-Type: application/json" \
  -d '{"requestId":"replay-request-000001","expectedReplayCount":0,"reason":"Dependency repaired and verified"}' \
  "http://localhost:8080/api/admin/mq/failures/1/replay"
```

生产环境必须设置高强度 `OPERATIONS_ADMIN_TOKEN`。告警处置、DLQ 重放边界和排障查询见 `docs/runbooks/observability-and-reliability.md`。

消息生命周期默认将已发布 Outbox 在 7 天后归档，将成功 Inbox 在 30 天后压缩为永久去重凭证；失败和处理中记录不清理。Outbox 重试耗尽后进入 `EXHAUSTED`，支持管理员查询及带原因、请求编号、版本校验的事务化重放。归档策略、升级顺序和完整接口见 [消息生命周期运维手册](docs/runbooks/message-lifecycle.md)。

CDC 对账和 Elasticsearch 全量重建同样使用管理员令牌：

```bash
curl -H "X-Admin-Token: change-me-in-production" \
  "http://localhost:8080/api/admin/reliability/cdc/reconcile"
curl -X POST -H "X-Admin-Token: change-me-in-production" \
  "http://localhost:8080/api/admin/reliability/es/rebuild"
```

## 快速启动

以下命令均在项目根目录执行。

### 1. 构建全部服务

```bash
mvn clean package -DskipTests
```

### 2. 启动完整环境

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml up -d --build
```

首次拉取 MySQL、Nacos、RocketMQ、Elasticsearch、MinIO、Canal 等镜像可能需要几分钟。

### 3. 启动前端

另开一个终端执行：

```bash
cd bilibili-web
npm install
npm run dev
```

前端会通过 Vite 将 `/api` 请求和弹幕 WebSocket 代理到 `http://localhost:8080`。

### 4. 初始化 RocketMQ Topic

首次启动或更换 RocketMQ 数据环境后执行：

```bash
docker exec bilibili-rocketmq-broker sh /home/rocketmq/rocketmq-5.3.1/bin/mqadmin updateTopic -n rocketmq-namesrv:9876 -c DefaultCluster -t video-transcode
docker exec bilibili-rocketmq-broker sh /home/rocketmq/rocketmq-5.3.1/bin/mqadmin updateTopic -n rocketmq-namesrv:9876 -c DefaultCluster -t video-view
docker exec bilibili-rocketmq-broker sh /home/rocketmq/rocketmq-5.3.1/bin/mqadmin updateTopic -n rocketmq-namesrv:9876 -c DefaultCluster -t danmu-persist
docker exec bilibili-rocketmq-broker sh /home/rocketmq/rocketmq-5.3.1/bin/mqadmin updateTopic -n rocketmq-namesrv:9876 -c DefaultCluster -t cache-sync
```

Topic 创建后，因 Topic 尚未就绪而重启的服务会在 `restart: unless-stopped` 策略下自动恢复。也可以主动执行：

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml restart bilibili-video-service bilibili-danmu-service bilibili-canal-service
```

### 5. 检查状态

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml ps
```

网关健康检查：

```bash
curl http://localhost:8080/actuator/health
```

正常结果应包含：

```json
{"groups":["liveness","readiness"],"status":"UP"}
```

全新 MySQL 数据卷仍由 `docker/mysql/init/02-schema.sql` 完成容器初始化；服务启动后 Flyway 会登记并校验版本。已有数据卷也由 Flyway 基于版本 `0` 接管，无需手工重复执行基线脚本。

## 访问地址

| 服务 | 地址 | 说明 |
| --- | --- | --- |
| Web 前端 | <http://localhost:5173/> | Vite 开发服务器 |
| Nginx | <http://localhost/> | 根路径仅返回环境运行提示 |
| Prometheus | <http://localhost:9090/> | 指标与告警规则 |
| Alertmanager | <http://localhost:9093/> | 告警聚合与通知路由 |
| Grafana | <http://localhost:3000/> | 指标、日志与 Trace 联查（开发默认 admin/admin） |
| Loki | <http://localhost:3100/ready> | ECS JSON 日志存储 |
| Tempo | <http://localhost:3200/ready> | 分布式 Trace 存储 |
| 统一 API | `http://localhost/api/**` | 推荐的业务接口入口 |
| API 网关 | <http://localhost:8080/> | 本地调试可直接访问 |
| Nacos | <http://localhost:8848/nacos/> | 当前开发配置关闭认证 |
| MinIO API | <http://localhost:9000/> | 对象存储 API |
| MinIO Console | <http://localhost:9001/> | 管理控制台 |
| Elasticsearch | <http://localhost:9200/> | REST API |
| MySQL | `localhost:3307` | 容器内仍使用 `3306` |
| Redis | `localhost:6380` | 容器内仍使用 `6379` |
| RocketMQ NameServer | `localhost:9876` | NameServer |
| Canal Server | `localhost:11111` | Canal TCP 服务 |

MySQL 和 Redis 使用非默认宿主机端口，是为了避开本机已有的 `3306` 和 `6379` 服务。

## API 调试

推荐基地址：

```text
http://localhost/api
```

也可以绕过 Nginx，直接使用：

```text
http://localhost:8080/api
```

### 发送验证码示例

```bash
curl --location 'http://localhost:8080/user/sendCode' \
  --header 'Content-Type: application/json' \
  --data-raw '{
    "phone": "16890413072"
  }'
```

成功响应：

```json
{
  "success": true,
  "errorMsg": null,
  "data": null,
  "total": null
}
```

用户接口同时兼容 `/user/**` 和 `/api/user/**`。其余模块建议统一使用 `/api/**` 前缀。

### 主要接口

| 模块 | 方法与路径 |
| --- | --- |
| 用户 | `POST /api/user/code`、`POST /api/user/sendCode`、`POST /api/user/register`、`POST /api/user/login`、`POST /api/user/logout`、`GET /api/user/me`、`PUT /api/user/profile`、`PUT /api/user/password`、`GET /api/user/profile/{userId}` |
| 分类 | `GET /api/category/list` |
| 上传 | `POST /api/upload/check`、`POST /api/upload/chunk`、`POST /api/upload/merge`、`GET /api/upload/progress/{uploadId}`、`GET /api/upload/transcode/{taskId}` |
| 文件兼容接口 | `POST /api/file/check-md5`、`POST /api/file/chunk-upload`、`POST /api/file/merge-chunks`、`GET /api/file/upload-progress/{md5}` |
| 视频 | `POST /api/video/publish`、`GET /api/video/{videoId}`、`GET /api/video/{videoId}/play`、`GET /api/video/list`、`GET /api/video/user/{userId}`、`PUT /api/video/{videoId}`、`DELETE /api/video/{videoId}` |
| 弹幕 | `GET /api/danmu/list/{videoId}`、`POST /api/danmu/send`、`GET /api/danmu/count/{videoId}` |
| 搜索 | `GET /api/search`、`GET /api/search/video`、`GET /api/search/hot`、`GET /api/search/suggest` |
| 关注 | `POST /api/follow/{userId}`、`DELETE /api/follow/{userId}`、`GET /api/follow/status/{userId}`、`GET /api/follow/following/{userId}`、`GET /api/follow/follower/{userId}` |
| 点赞 | `POST /api/like`、`DELETE /api/like`、`GET /api/like/status` |
| 评论 | `POST /api/comment`、`GET /api/comment/list/{videoId}`、`DELETE /api/comment/{commentId}` |
| 收藏 | `POST /api/collection`、`DELETE /api/collection`、`GET /api/collection/list`、`POST /api/collection/folder`、`PUT /api/collection/folder/{folderId}`、`GET /api/collection/folders` |

登录和注册成功后，响应 `data.token` 为 15 分钟有效的 Access Token；Refresh Token 只通过 `HttpOnly`、`SameSite=Strict` Cookie 下发，并在每次刷新时轮换。浏览器端 Access Token 仅保存在内存，不写入 `localStorage`。需要登录的接口通过请求头携带：

```text
satoken: <token>
```

Access Token 过期后调用 `POST /api/user/refresh`，浏览器自动携带 Refresh Cookie；注销调用 `POST /api/user/logout` 并清除 Cookie。

网关默认按直连客户端 IP 限流；仅当网关不能被公网直连、且上游代理会覆盖 `X-Forwarded-For` 时，才启用 `GATEWAY_RATE_LIMIT_TRUST_FORWARDED_FOR=true`。

详细字段、分页参数和业务约定请参阅 [开发手册](./开发手册.md) 和 [项目后端文档](./项目后端.md)。接口文档中若存在设计稿与当前代码差异，以各模块 Controller 为准。

## WebSocket 弹幕

网关路由为：

```text
ws://localhost:8080/api/danmu/ws/{videoId}?ticket=<one-time-ticket>
```

通过 Nginx 访问时使用：

```text
ws://localhost/api/danmu/ws/{videoId}?ticket=<one-time-ticket>
```

登录用户先通过 `POST /api/danmu/ws-ticket/{videoId}` 获取 30 秒有效的一次性 Ticket；Ticket 使用后立即失效，Access Token 不进入 URL。匿名用户可不带 Ticket 连接，但只能接收弹幕。弹幕服务直连端口为 `8093`。

## 数据与默认账号

开发环境默认配置如下：

| 组件 | 用户名 | 密码/说明 |
| --- | --- | --- |
| MySQL | `root` | `root`，宿主机端口 `3307` |
| MySQL Canal 用户 | `canal` | `canal` |
| Redis | - | `redis123`，宿主机端口 `6380` |
| MinIO | `minioadmin` | `minioadmin` |
| Nacos | - | 开发配置关闭认证 |

这些凭据只适合本地开发，部署到共享环境或生产环境前必须通过环境变量或密钥管理系统替换。

MySQL 首次创建数据卷时会自动执行：

- `docker/mysql/init/01-init.sql`：创建数据库和 Canal 用户
- `docker/mysql/init/02-schema.sql`：创建业务表和初始视频分类
- `docker/mysql/init/03-demo-data.sql`：创建可重复执行的全模块演示数据

业务表包括用户、认证、视频、视频统计、分片、弹幕、评论、关注、点赞、收藏夹和收藏记录。

## 演示数据

演示数据覆盖用户、认证、视频状态、播放统计、上传进度、弹幕、评论与回复、关注、点赞、收藏夹和收藏关系。全新 MySQL 数据卷会自动导入；已有数据卷可手动执行：

```bash
docker cp docker/mysql/init/03-demo-data.sql bilibili-mysql:/tmp/03-demo-data.sql
docker exec bilibili-mysql sh -c "mysql -uroot -proot < /tmp/03-demo-data.sql"
```

导入时建议保持 Canal、RocketMQ 和 Elasticsearch 运行，使视频数据同步进入 `video_index`。如果导入时同步服务尚未启动，可在服务就绪后重新执行该幂等脚本。

所有演示账号的密码均为 `Demo@123`：

| 用户 ID | 用户名 | 手机号 | 用途 |
| ---: | --- | --- | --- |
| 1001 | `demo_alice` | `13800001001` | 主要演示账号，拥有视频、关注和收藏数据 |
| 1002 | `demo_bob` | `13800001002` | Java 与工程内容创作者 |
| 1003 | `demo_carol` | `13800001003` | 音乐创作者与互动用户 |
| 1004 | `demo_dan` | `13800001004` | 运动内容创作者 |
| 1005 | `demo_admin` | `13800001005` | 管理员权限演示 |
| 1006 | `demo_eve` | `13800001006` | 美食内容创作者 |

推荐用于接口调试的固定数据：

| 数据 | ID/值 | 说明 |
| --- | --- | --- |
| 热门视频 | `2001` | 包含弹幕、评论、点赞和统计数据 |
| 其他已发布视频 | `2002`—`2010` | 覆盖分类、作者、热度和发布时间排序 |
| 审核中视频 | `2011` | 不出现在公开列表 |
| 审核拒绝视频 | `2012` | 用于状态演示 |
| 评论及回复 | `3001`—`3019` | 覆盖一级评论与回复树 |
| 收藏夹 | `6001`—`6006` | 覆盖公开、私密和默认收藏夹 |
| 上传中任务 | `demo-upload-in-progress` | 已上传 2/3 个分片 |
| 已发布文件 MD5 | `11111111111111111111111111112001` | 可用于秒传检测 |

登录示例：

```bash
curl --location 'http://localhost/api/user/login' \
  --header 'Content-Type: application/json' \
  --data-raw '{
    "username": "demo_alice",
    "password": "Demo@123",
    "terminal": "web"
  }'
```

脚本仅更新保留 ID 范围内的基准记录，不会清空普通用户数据。通过接口新建的数据也不会在重跑脚本时被删除。

## 常用运维命令

查看全部日志：

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml logs -f
```

查看单个服务日志：

```bash
docker logs -f bilibili-gateway
docker logs -f bilibili-user-service
```

重启网关：

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml restart bilibili-gateway
```

停止并删除容器，保留数据卷：

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml down
```

同时删除数据卷并重新初始化数据库：

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml down -v
```

> `down -v` 会删除 MySQL、Redis、Elasticsearch 和 MinIO 的本地数据，请确认不再需要这些数据后再执行。

## 测试

运行完整后端质量门禁：

```bash
mvn verify
```

仅测试单个模块，并同时构建其依赖模块：

```bash
mvn -pl bilibili-video-service -am test
```

可靠性 Compose 回归覆盖“上传 → 转码 → 发布 → 播放 → 搜索 → 评论/点赞/弹幕”完整链路：

```bash
# 核心链路
./scripts/e2e/reliability-e2e.sh

# 同时执行 RocketMQ、Redis、Elasticsearch 短时故障演练
./scripts/e2e/reliability-e2e.sh --run-fault-drill
```

脚本会生成真实 MP4、验证 Outbox/Inbox 与 CDC 对账、清理业务测试数据并停止本次服务。详细恢复边界见 [可靠性闭环 Runbook](./docs/runbooks/reliability-closure.md)。

发布验证入口会先执行完整 `clean verify`，再准备隔离的临时视频运行 Compose E2E 和写链路压测；报告同时绑定提交 SHA、工具环境和 Compose 展开配置，并记录测试总数、上传/转码单次 SLO、播放/弹幕/互动 P95、RocketMQ 积压曲线及容器 CPU/内存曲线：

```bash
./scripts/verification/release-validation.sh
```

默认 SLO、压测速率和资源/积压门槛位于 [`loadtest/write-slo.json`](./loadtest/write-slo.json)。运行产物写入被 Git 忽略的 `loadtest/results/release-validation-*`；脚本会清理临时视频、互动和媒体对象。若需要保留容器用于排障，追加 `--keep-running`。若宿主机 8080 已被占用，可设置 `GATEWAY_HOST_PORT=18080`；Compose、验收脚本、k6 和 Vite 代理会统一使用该端口。

## 项目结构

```text
.
├── bilibili-common/          # 基础类型与共享 SQL 资源
├── bilibili-common-*/        # 按需引入的观测、Web、可靠性、MQ 和存储组件
├── bilibili-gateway/         # Spring Cloud Gateway
├── bilibili-user-service/    # 用户与认证
├── bilibili-video-service/   # 视频与文件上传
├── bilibili-danmu-service/   # HTTP / WebSocket 弹幕
├── bilibili-social-service/  # 关注、点赞、评论、收藏
├── bilibili-search-service/  # Elasticsearch 搜索
├── bilibili-canal-service/   # Binlog、缓存和索引同步
├── bilibili-web/             # Vue 3 前端
├── docker/
│   ├── canal/                # Canal instance 配置
│   ├── mysql/init/           # 数据库初始化 SQL
│   └── nginx/                # Nginx 配置
├── docker-compose.yml        # 基础设施
├── docker-compose.service.yml# Java 微服务
├── pom.xml                   # Maven 聚合工程
├── 开发手册.md               # 详细接口与技术设计
└── 项目后端.md               # 后端设计文档
```

## 常见问题

### 请求网关返回 404

确认请求路径已被 `bilibili-gateway/src/main/resources/application.yml` 中的路由覆盖。推荐统一使用 `/api/**`。用户接口额外兼容 `/user/**`，例如 `/user/sendCode`。

### 请求网关返回 503

通常表示网关已经匹配路由，但没有可用的服务实例。依次检查：

```bash
docker compose -p bilibili -f docker-compose.yml -f docker-compose.service.yml ps
docker logs bilibili-gateway
docker logs bilibili-user-service
```

同时在 Nacos 控制台确认目标服务已注册且状态健康。

### MySQL 或 Redis 默认端口连接失败

宿主机连接使用 MySQL `3307`、Redis `6380`；容器网络内部仍使用 `mysql:3306` 和 `redis:6379`。

### 数据库表没有重新初始化

初始化 SQL 只会在 MySQL 数据卷第一次创建时执行。需要完全重建时可使用 `down -v`，但该命令会删除全部本地持久化数据。

### 搜索结果为空

确认 Elasticsearch、Canal Server、`bilibili-canal-service` 和 RocketMQ 均正常运行，并检查 `cache-sync` Topic 是否存在。新写入或更新的视频数据会经 Canal 同步到 Elasticsearch。

### 视频转码失败或播放地址无法访问

视频服务镜像会安装 FFmpeg，并从 MinIO 的 `source/` 对象读取源文件，将 HLS 播放列表、分片和封面写入 `play/<任务标识>/attempt-<代次>-<令牌>/`。应用默认只给播放产物前缀配置匿名读权限，不会公开源文件；可通过 `MINIO_PUBLIC_READ_ENABLED=false` 关闭。Compose 默认把 `MINIO_PUBLIC_ENDPOINT` 配置为 `http://localhost:9000`，如果前端不在宿主机访问，请按实际浏览器可访问的 MinIO 地址覆盖该变量。

### Docker 构建时访问 Docker Hub 超时

这是镜像仓库网络问题。确认代理或网络配置后重新执行 Compose 构建；Java 代码可以先通过 Maven 单独构建，不受 Docker Hub 状态影响。

公共模块依赖与上传职责见 [架构说明](docs/architecture/shared-modules-and-upload.md)。
