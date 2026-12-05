# 项目交付说明

更新于 2026-11-29。最近一次本地完整发布验收对应 `362cd1f`。

## 当前交付范围

项目已实现登录认证、分片上传和对象直传、渐进式 HLS 转码、发布审核、播放弹幕、社交互动和搜索同步。
创作者可以按审核状态管理投稿、编辑并重提被驳回的视频，以及查看互动统计。
登录用户可以在设备间同步最近 100 条可见观看记录，续播或删除单条记录。首页「继续观看」可直接打开最近 4 条待续播视频。
登录后可从视频页加入「稍后再看」，并在导航或个人空间打开账号清单。
可靠性机制包含 Outbox/Inbox、租约隔离、有限重试、故障消息归档与受控重放，以及无引用转码对象清理。
架构入口见 [模块与上传职责](architecture/shared-modules-and-upload.md)，演示入口见
[媒体治理手册](MEDIA_GOVERNANCE_RUNBOOK.md)，讲解材料见 [面试专题](interview/README.md)。

## 验收入口

| 层次 | 执行入口 | 验收边界 |
| --- | --- | --- |
| 后端质量 | `mvn --batch-mode --no-transfer-progress clean verify` | 单元、集成、API E2E 与覆盖率；需要 Docker，默认不启用媒体故障矩阵 |
| 转码故障 | `bash scripts/e2e/transcode-fault-matrix.sh` | Linux/WSL，真实 MySQL、MinIO、FFmpeg；视频模块及依赖，7 种故障场景 |
| 前端质量 | `npm --prefix bilibili-web ci` 后执行 `npm --prefix bilibili-web run quality` | ESLint、Vitest、TypeScript 与生产构建 |
| 模拟网关浏览器 | 在 `bilibili-web` 安装 `npx playwright install --with-deps chromium`，再执行 `npm run test:e2e` | 页面交互、401 刷新、分片恢复、弹幕重连与创作者统计；不证明真实后端链路 |
| 完整发布验证 | 在 Linux/WSL 执行 `scripts/verification/release-validation.sh --run-browser-e2e --run-fault-drill` | 包含需要 FFmpeg 的后端转码故障矩阵、真实 Compose、浏览器、依赖故障演练与写链路 SLO |

完整发布验证会启动服务、产生测试数据并执行清理，须按 [README](../README.md) 准备工具与依赖。
若固定 MinIO 测试镜像无法拉取，在同一 Linux/WSL Shell 中先
`source scripts/e2e/prepare-minio-test-image.sh`，再启动 Maven 或 PowerShell 验证命令。
隔离测试的 Compose 覆盖文件与 Testcontainers 共用该镜像变量。普通 Compose 启动仍使用默认镜像。

## V12 互动计数升级

1. 停止旧版社交服务和负责举报处置的视频服务，确认旧互动写入和定时同步已经停止。备份 MySQL 并记录恢复点。
2. 由新版实例应用 Flyway V12。确认迁移成功后，按视频核对 `video_stats` 与有效的视频点赞、收藏关系和可见评论，确认缺失统计行已补齐且既有播放量、弹幕量保留，再恢复写入。
3. 若只回退应用，保留已对账的 MySQL 数据和 Flyway 历史。停写期间扫描 `video:stats:<视频ID>`，仅删除 `likeCount`、`collectCount`、`commentCount` 三个字段，并清除 `video:stats:social:pending`。保留 `viewCount`、`danmuCount`、`video:stats:pending` 和 `video:stats:danmu:pending`，核对后再启动旧同步器。旧社交增量已由事实表重算，直接重放会重复入账。

需要恢复数据库时，将迁移前备份导入独立实例，先核对业务行、表结构和 Flyway V11。迁移后产生的写入需要另行恢复到指定时点。
跨越 V14 等其他迁移时，按对应章节分别处理。

2026-11-29 在隔离 MySQL 8.4.13 和 Redis 7.4.12 上演练了 V11 升 V12、运行 `4785c4a` 的旧同步器回退，以及备份恢复后再次升级。
对照组未清 Redis 旧增量，点赞、收藏、评论均从 1 重复加到 2。按步骤清理后，旧同步器保留了升级后的新写入，
后续新增点赞只计一次，同时保留了播放、弹幕待同步增量。恢复库和迁移前备份的逻辑数据与表结构一致。
本地证据见 `loadtest/results/v12-rehearsal-20261129/rehearsal.log`。

## V14 播放和弹幕计数升级

先停止所有旧版视频和弹幕服务，应用 Flyway V14 后再启动新版。保留已有 `video_stats` 数据、Redis 播放及弹幕增量
和两组待同步集合。新版会直接接管旧增量，无需重算。旧版同步器已经重复写入的历史计数需要单独核对。

新版先在 Redis 固定增量批次，再把计数和批次回执一并提交到 MySQL。提交后只清理同一批次，期间收到的增量留到下一轮。
播放详情继续叠加尚未固定的增量。固定后的增量在数据库更新并刷新详情缓存后可见，数据库故障期间这部分可能暂时延迟显示。
恢复或备份时，`video_counter_batch_receipt` 必须与 `video_stats` 一致恢复，并保留 Redis 持久化数据。
Redis 回滚至固定批次之前的旧快照时，可能失去用于去重的批次身份。定期观察回执表增长，旧批次仍可能重试时须保留其回执。

如果必须回退旧版，先暂停播放计数生产、播放事件消费和弹幕发送，让新版同步两组待处理增量直至两个集合为空，再停新版。
保留 MySQL 回执，不手动清空仍有增量的 Redis 集合。

## V15 跨设备续播

应用 Flyway V15 后，部署新版视频服务和前端。升级后首次打开播放器或观看历史时，浏览器尝试补录旧记录。
补录只写入账号中从未存在的记录，并保留旧浏览器内的先后顺序。删除版本保存在 MySQL，防止旧设备或再次导入恢复已删除的进度。
同时观看时，先提交的设备更新版本，其余设备重新打开视频后可以继续同步。观看历史在打开或窗口重新获得焦点时刷新。

## V16 稍后再看

应用 Flyway V16 后，部署新版视频服务和前端。清单按最近加入的顺序分页，重复加入保留原位置。下架视频暂时从清单隐藏，恢复公开后重新显示。

## CI 收尾

- Push/PR 的前端质量和模拟网关浏览器测试统一由 [ci.yml](../.github/workflows/ci.yml) 执行，删除重复工作流。
- 定时/手动发布验证等待 backend、frontend、compose 三项门禁成功；其独立运行器也准备 MinIO 测试镜像。
- 保留浏览器 trace、覆盖率、转码故障与发布验证附件。远端运行结果以 GitHub Actions 为准。
- 若仓库分支保护曾将旧 `browser` job 设为必需检查，管理员需将其替换为现有 `Frontend quality`；本次未检查或修改远端保护规则。

## 2026-12-04 本地发布验收

在 WSL 上验证 `8a6518b`，使用 Docker Engine 29.9.1 和隔离的演示 Compose 测试卷。验收脚本已改为 Linux bash；
由于 Windows Steam 占用宿主机 `127.0.0.1:8080`，本次通过 `GATEWAY_HOST_PORT=18080` 启动网关，
Compose、k6 与 Vite 代理均使用同一端口。

| 检查 | 结果 |
| --- | --- |
| 后端完整验证 | 189 项通过，59 份报告，零失败、错误或跳过；包含 7 项真实转码故障用例 |
| 前端质量门禁 | ESLint、28 项 Vitest、TypeScript 类型检查和生产构建通过；播放页 chunk 仍有约 616 kB 提示 |
| CPU 配额归一化自检 | 1 核、4 核与 cpuset 场景通过 |
| 真实 Compose 链路 | 上传、转码、发布、播放、搜索、评论/点赞、弹幕、创作者统计、CDC 对账通过 |
| 依赖故障演练 | RocketMQ、Redis、Elasticsearch 短时停机后 Outbox/Inbox、重建与对账恢复通过 |
| 真实浏览器旅程 | 1 条 Chromium 用例通过，16.7 秒；覆盖驳回、重提、审核、搜索、评论、稍后再看与跨设备续播 |
| 写链路 SLO | 播放 P95 35.30 ms、弹幕 P95 41.46 ms、互动 P95 136.00 ms；HTTP 与业务错误率均为 0 |
| 资源与积压门禁 | 全部容器配额 CPU 与内存峰值低于门槛；RocketMQ 最大积压 8 条 |
| 测试数据清理 | 通过 |

上传单次 244 ms、转码单次 2,087 ms；报告绑定提交 SHA、工具环境和 Compose 展开配置。
本地证据位于 `loadtest/results/release-validation-20261204-091733/`。
该次运行的工作区包含未提交的验收脚本与文档改动（`worktreeClean=false`），应用源码仍为 `8a6518b`；
本地结果不代表远端 GitHub Actions 已执行。

## 2026-11-29 本地发布验收

在 WSL 干净检出中验证 `362cd1f`，复用演示 Compose 测试卷。前端质量和模拟网关浏览器检查在 Windows 运行。

| 检查 | 结果 |
| --- | --- |
| 后端完整验证 | 181 项通过，零失败、错误或跳过。包含 6 项计数重试、3 项观看历史和 7 项真实转码故障用例 |
| 前端质量和模拟浏览器 | 28 项 Vitest 和 8 条 Chromium 用例通过，静态检查和构建通过 |
| 真实 Compose 和浏览器 | 核心业务与创作者统计通过，验证了 RocketMQ、Redis 和 Elasticsearch 短暂停机后的恢复。真实 Chromium 用例覆盖投稿审核、播放、跨设备续播、删除同步和旧进度写入拒绝 |
| 写链路 SLO 和清理 | 默认 2 分钟负载通过。播放、弹幕、互动的 p95 分别为 34.48、42.90、134.00 ms，HTTP 和业务错误率均为 0。资源、MQ 积压门禁及测试数据清理通过 |

浏览器启动探测等待过久时，从同一份 WSL 检出启动 Vite，浏览器随后完成真实网关回归。
本地验收汇总与写链路明细位于 `loadtest/results/release-validation-20261129-104636/`。

## 2026-11-26 本地发布验收

在 WSL 干净检出中复验 `f80433f`，复用了演示 Compose 的测试卷。首轮暴露了统计断言的汇总口径问题。
演示账号保留以往浏览器测试的播放记录，作者每日趋势会汇总这些记录。修正后分别校验本次视频的指标，以及作者全天数据库汇总和 API 趋势的一致性。

| 检查 | 结果 |
| --- | --- |
| 后端完整验证 | 169 项通过，零失败、错误或跳过，含 7 项真实媒体转码故障用例 |
| 前端质量和模拟浏览器 | 14 项 Vitest 和 3 项 Chromium 用例通过，静态检查及构建通过 |
| 真实 Compose 和浏览器 | 核心业务、创作者统计、依赖故障恢复与搜索对账通过。1 条真实 Chromium 用例覆盖驳回、重提、批准、搜索、播放和评论 |
| 写链路 SLO 和清理 | k6、配额资源和 MQ 积压门禁通过，测试数据清理通过 |

本地汇总和写链路明细位于 `loadtest/results/release-validation-20261126-114731/`。
GitHub Actions 运行结果、双 Worker 接管和目标环境容量各有独立的验收范围。
