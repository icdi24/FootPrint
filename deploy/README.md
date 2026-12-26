# 受控发布检查

自动发布已停用。旧的分支名、`--tarball`、`--no-build`、不带 `-DryRun` 的调用都会失败。检查脚本不切流量、不排空、不停容器、不写控制文件、不迁移、不恢复快照。退出 0 仅表示本项通过。全程需要负责人批准、固定版本、受信执行环境及独立维护入口。任何证据缺失或检查失败都停止推进。切入维护后保持 503，禁止自动故障转移。

## 1. 离线准备

在干净的、已审批的 main 提交上运行 `.\deploy\deploy-local.ps1 -DryRun -TargetSha $ApprovedSha`。须自行核对审批记录和 main 来源。省略 TargetSha 仅预览当前 HEAD。旧参数 Server 不产生网络访问。临时目录里只打包该提交的 Dockerfile、docker-compose.yml、app 和 public。预览检查可疑路径，仍须人工审查内容、归档清单及权限。严禁把运行目录作为构建上下文。

按[发布回读流程第 4 节](../docs/部署运维/主线Web整合来源与发布回滚流程.md)使用[镜像预检工具](../tools/image/README.md)建立独立的 context 目录和 manifest，记录完整提交、归档摘要、15 个资源的大小和 SHA-256。预览包只供审查，不能用于镜像构建。在独立空目录复核摘要并构建，记录不可变镜像 ID 和构建来源。检查脚本从同一受审提交单独取出，保留整个 deploy 目录。禁止原地覆盖 .env、runtime、pgdata，禁止自动改属主或开放端口。

## 2. 入口维护与排空

1. 核对本地 Docker 引擎、Compose 项目、数据库标识、全部实例及外部写者。检查独占、权限受限且持久的 runtime/control 与 runtime/data 分别绑定 /app/control 和 /app/data。拒绝软链、目录嵌套和共享控制目录。环境中的 FOOTPRINT_CONTROL_TOKEN 须独立随机、至少 32 字符。禁止打印环境、控制令牌、会话或完整 inspect。控制面只监听容器回环 3002。
2. 外部固定维护路由，核验所有方法及探针均 503、no-store、Retry-After。禁止自动重启，隔离外部写者。按[修订 B](../docs/部署运维/修订B离线候选.md)在各实例内部用控制令牌 Bearer 鉴权，先读 GET /status 并核对状态、锁及 epoch。对获准排空的 RUNNING 实例调用一次 POST /drain，预期 202。轮询同一 epoch 的 GET /status。超时、断联、未知提交、HOLD 或状态不一致立即停下保留证据。不支持控制面的旧进程必须另行评审首次停写方案。
3. QUIESCENT 后逐实例执行 `bash deploy/remote-deploy.sh --check-drained "$CID" "$IMAGE_ID"`。CID 用完整 64 位小写容器 ID，IMAGE_ID 用对应的 sha256: 加 64 位镜像 ID。默认宿主目录 /opt/footprint，其他绝对路径显式传 APP_DIR。检查本机默认 Unix socket、镜像、绑定、令牌、锁、持久状态、tasks 和 unknown 为空、pools 为零、业务 503，并再查一次状态。人工比对排空前后的 epoch。该结果只覆盖被查进程。
4. 不得先用有限超时的 docker stop。信号只触发排空，进程不会自行退出。核清迟到任务后按受审停机方案停止各实例及后台写者，复核退出、不会重启、控制状态、数据库连接与文件写入隔离。遗留 instance.lock、privacy-deletions.lock、删除日志冲突、未决回执或 HOLD 交由负责人裁决，禁止按时间删锁、手改状态或强制重开。

## 3. 备份、恢复演练与离线迁移

1. 在受限新目录保存当前完整 PG17 `pg_dump -Fc`、角色权限、JSON、上传文件、删除日志、回执、控制状态和旧版本标识。确认备份命令成功并独立保存摘要。不得猜测数据库或跳过备份。用 PG17 客户端执行 `bash deploy/remote-deploy.sh --check-backup "$DUMP" "$EXPECTED_SHA256"`，核对受保护的原始摘要、目录和全文解码。
2. 必须另在隔离空库用 `pg_restore --exit-on-error` 实际恢复，复核表、序列及 is_called、角色、账本余额、回执和隐私不变量。在隔离副本验证旧库缺 todos.activity_id 时拒绝启动，保留该副本 HOLD。在另一副本验证迁移两次、旧合成账号登录及回退屏障。任何失败禁止进入下一步。
3. 复核所有写者离线、原库及挂载身份、无未决锁与 HOLD、持久状态明确为 MAINTENANCE 或 QUIESCENT。经审批用固定候选镜像的一次性进程，显式注入 DATABASE_URL、CONTROL_DIR、DATA_DIR 及仅本次的 FOOTPRINT_OFFLINE_MIGRATION=1，运行 `node /app/scripts/migrate-cutover.js`。要求退出 0、migration complete、迁移结果及控制状态复核通过。禁止修改迁移标记代替迁移。

## 4. 维护入口后的回读

仅在负责人审定恢复演练、唯一实例、锁与屏障处置后，由负责人授权 RUNNING，启动固定新镜像，保持外部维护。用专用合成账号走 POST /api/login，确认 200 且返回有效 token。将该短期 token 原文经受保护的标准输入送入 `bash deploy/remote-deploy.sh --check-running "$CID" "$IMAGE_ID"`，不要放入参数、历史或证据。检查健康 JSON、匿名日程 401、登录态日程 200 及日期、blocks、pool、学院列表和前后控制状态。检查器无法判断账号归属或证明 token 来源，须单独核验登录证据。

完成 15 个静态文件哈希、304、备案四入口、两端页面、学院图片与审核、冲突撤销及账本回读。仅保留脱敏状态和摘要。负责人逐项审核后才能放流。

## 5. 回退

按[排程回退演练](../docs/部署运维/排程回退演练.md)保持入口维护，重复排空、停写、保全升级后数据并验证可恢复。确认无 HOLD 等未决事项后，显式注入 DATABASE_URL，经批准运行 `node /app/scripts/rollback-fence.js enable`。验证旧 DML 返回 55000、后台写入被拒、旧进程无法启动。触发器不能覆盖 DDL、序列、管理员和文件写入，仍须独立隔离。禁止旧版可写服务接扩展库。解除屏障需另审修复版本、备份和旧写者退出证据。恢复旧快照还需单独批准增量数据处置方案。

## 本地复测

在 Windows 仓库根目录用 Git Bash 执行 `bash deploy/tests/check-deploy.sh`。需要 Node 22.13+、Windows PowerShell 5.1 和系统 tar.exe。模拟 Docker、HTTP、pg_restore，另用临时 Git 仓库实际打包。测试不连接服务器。

可选 PG17 实测在 PowerShell 设置 CUTOVER_PG_BIN 为本地 PG17 bin 的绝对路径，执行 `node deploy/tests/check-backup-pg.js`。Git Bash 默认安装于 C:/Program Files/Git，可设置 GIT_BASH_EXE。测试在系统临时目录新建回环集群、生成合成备份、拒绝重新计算摘要的截断包、空库恢复和核对聚合，最后停库并保留证据。这些测试不覆盖实际 Docker、生产权限或放流。
