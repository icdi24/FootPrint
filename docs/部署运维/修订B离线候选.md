# 修订 B 离线候选

本候选基于 52a92aa；生产保持 STOP。测试只使用合成数据。本文件不授权部署、恢复旧快照、停止旧服务或修改 Docker。

## 控制与启动

`CONTROL_DIR` 必须是独立、受限的持久目录，不能放在之后只读封锁的 DATA_DIR 内。`maintenance.json` 缺失、损坏或非 RUNNING 均只启动 503，不开数据库、不建表、不跑调度和 journal。RUNNING 还要求以 wx 创建 instance.lock；遗留锁阻止重启写入，绝不按超时自动清理。

控制服务仅绑定 loopback 的 `CONTROL_PORT`（默认 3002），要求环境变量 `FOOTPRINT_CONTROL_TOKEN` 至少 32 字符。GET /status 返回任务/未知提交；POST /drain 立即返回 202，控制器继续查询状态。业务端继续监听并对新请求返回 503，包括既有 keep-alive 后续请求。SIGTERM/SIGINT 只发起 drain，不退出。不要先运行有有限超时的 docker stop。

只有所有任务归结、未知提交为空、所有实际连接池 end 完成才发布 QUIESCENT。`DRAIN_TIMEOUT_MS` 默认 90000，超时保持 DRAIN_TIMEOUT_HOLD；任务稍后完成也不自动回开或迁移。控制器重启不能绕过持久维护文件。未知提交需人工核对原操作回执，不可根据截止时间改为失败。

关池等待期间出现 unknown、迟到任务、关闭失败或达到期限均保留 HOLD；发布 QUIESCENT 前重新检查 state、epoch、任务、unknown 和期限。即使迟到任务已完成或关池稍后成功，也不自动清除 HOLD。

只有通过维护闸的请求才登记业务 handler；Express 初始化和被闸拒绝的 503 请求不登记迟到任务。正常 QUIESCENT 后 GET/POST/PUT/DELETE/OPTIONS 维护请求保持原状态、持久控制文件和空 unknown；真正迟到任务/unknown 仍保持 HOLD。

启动、所有 openDb 迁移、JSON 恢复、重放和 clearHistory 追加共用删除日志预检与 `DATA_DIR/privacy-deletions.lock` 排他锁。全量校验按 userCreatedAt/userId/sessionId/generation 区分身份，同键 throughMessageId 或 clearedAt 不同直接拒绝；精确重复只应用一次。冲突在 DDL、备份替换与重放前拒绝，保留原日志并保持 HOLD；不自动取第一条或最大边界。锁内使用同一不可变预检条目，并在迁移 DDL/提交、备份落盘和重放前后复核日志字节。所有本项目读写入口遵守此锁；不能替代对外部写者及宿主文件权限的隔离。

日志 append 成功但 DB 回滚后，再次清理不得追加同代不同意图或返回成功：保持未决日志，先由受审恢复流程重放原意图，之后才能按新代次清理。进程崩溃遗留日志锁不可按年龄清理，须证明原持有者退出并检查未决意图；日志冲突必须人工裁决，测试通过不构成恢复写权限授权。

显式迁移：设置 DATABASE_URL 和 FOOTPRINT_OFFLINE_MIGRATION=1 后执行 `node app/scripts/migrate-cutover.js`。必须事先隔离其他写者并备份；普通启动校验版本标记和 todos.activity_id 可读性。运行授权文件只可由负责人在离线恢复验证、唯一实例与屏障解除审定后写入 `{ "version": 1, "state": "RUNNING" }`；遗留 instance.lock 只能在证明原进程已退出后处理。没有自动 resume 接口。

迁移 CLI 与恢复 CLI 还必须有明确可读的 CONTROL_DIR 控制状态，且为 MAINTENANCE 或 QUIESCENT；缺失、损坏、RUNNING、DRAINING、HOLD 均拒绝。共享 write-guard 同时对 openDb、备份、恢复、删除日志重放及清理实施内存/持久 HOLD 否决，不能仅通过 FOOTPRINT_OFFLINE_MIGRATION 绕过。没有配置控制面的既有嵌入调用仍兼容，但如存在默认 app/control/maintenance.json 则读取检查；该兼容范围不代表生产入口获准。HOLD 解决需单独受审，不能为跑迁移擅自改状态文件。

## 业务与客户端

人工通过、驳回及自动验收在同一事务条件领取 pending；积分写入按用户串行，正向验收来源受唯一约束。冲销追加负向记录不清除原来源，历史重复阻止迁移，即使其余额已冲平也不会放行。

上传 Idempotency-Key 为 16–128 位字母数字、下划线或横线；服务端按用户隔离。键绑定 kind/ext/内容散列/大小，同键异内容 409，同键同内容返回原 id。文件先持久化后提交行；崩溃可能留下未引用文件，必须保留供恢复核查。两端 Web 对同一个 File 对象、同一个 kind 的失败重试复用键；成功后新操作另发键，登录状态变化清空并中断请求。页面重载或重新选取 File 不保留操作键，这部分重试保证未覆盖。桌面仅新增 API.upload 能力，未凭空新增附件 UI。

Android `net/Api.kt` 的 `uploadEvidence` 仍经 `sendRaw` 无键上传：兼容旧端，但响应丢失后重试可能新增记录，不能宣称 Android 端到端幂等。小程序当前未发现 `/uploads` 或 `uploadFile` 调用，没有上传链路验收证据。

## 演练与未关闭门禁

`node app/scripts/check-cutover-unit.js` 检查真实短超时、冷启动状态、三池关闭、脱离响应的 Promise 与未知提交。

`node app/scripts/check-maintenance-writes.js` 用 CUTOVER_TEST_OUTPUT/CUTOVER_PG_BIN 创建专用回环 PG（默认 55781），验证 CLI HOLD/不合法状态零 DDL/文件、库入口零调用、合法迁移恢复和备份等待中出现 HOLD 时不替换原备份。check-cutover-pg 另断言维护五方法后状态、unknown、业务表及控制文件均不变。

`node app/scripts/check-cutover-hold-journal.js` 使用与 PG 回归相同的 CUTOVER_TEST_OUTPUT / CUTOVER_PG_BIN 参数，默认专用回环 PG 55761：确定性关池竞态、两类冲突双顺序、启动/迁移/恢复/重放无业务副作用、跨进程锁、预检后变更拒绝、实际 PG 正常恢复、DELETE 触发器回滚后再次清理拒绝和代次递增对照，并运行正式 Agent security 回归。只允许新建合成证据目录；无 Docker 操作。

Windows PG17 合成回归：设置 CUTOVER_TEST_OUTPUT 为不存在的英文目录、CUTOVER_PG_BIN 为既有 PG17 bin，运行 `node app/scripts/check-cutover-pg.js`。默认独占 loopback 55691/34691/34692；失败后保留证据，不删除集群，业务未排空时不强杀。Linux 专管会话应复用代码执行长时间 HOLD、HTTP/2/代理/IPv6、实际文件只读屏障、权限及备份恢复验证；本会话不操作 Docker。

2026-12-21 补测绑定干净候选 `68c65d6f6cce5d74d607612354540f0fc89fa7d6`，Windows Node 22.23.4、独立 PG17 回环合成库。真实 HTTP 五组通过：同键首次加 10 次并发重试只留一行；同键异内容 409 且无新增行；跨用户同键独立且非搭档读取文件 403；新键同内容新增；两次旧端无键上传均成功且 id 不同。最终五行对应文件逐个核验大小及散列；控制状态 QUIESCENT、tasks/unknown 为空、pools 为零后停止专用集群。脚本及原始结果保存在 `C:/Temp/fp-cutover-impl-run1/upload-http-five/`，结果记录受测 SHA、脚本散列及复用证据散列；原 `flow-v2-check.js.log` 为 29 PASS / 0 FAIL，本次未重复运行。此补测不包含真实客户端 UI、断线丢响应、断电恢复或 Linux 屏障，不提升生产放行结论。

首次引入旧服务的风险独立保留：旧进程不认识新维护文件、控制端口、任务登记和上传键，不能用新候选 drain 结果倒推旧进程安全。静默等待、瞬时零连接、账本总和相等不能证明旧请求和派生任务无丢失。

目前没有通用普通写 API 幂等、校园账全路径串行或历史重复自动修复承诺。DB 权限/序列/DDL 防绕过、所有文件源路径及已开 FD 屏障、完整转储/角色/序列 is_called/恢复后隐私不变量仍须专项实测；现有 rollback-fence.js 触发器不等于完整权限屏障。不能把本候选的 QUIESCENT 当作外部写者已经停止。
