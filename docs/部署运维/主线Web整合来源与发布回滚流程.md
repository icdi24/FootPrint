# 官网与移动 Web 主线整合来源、决策清单与发布回滚流程（2026-12-25）

> 本文档记录以 GitHub API 实测主线 `7f38379e36ed945663000a36a5cc846f5121a792` 为第一父基线、整合已发布官网修复 `99d0506e3a0cb5eb4510c5309369b7c0e604405e` 及必要后端的本地候选提交、来源清单、冲突与含糊决策清单、合成回归证据，以及从固定主线提交构建、回读、回滚和紧急补丁回合的标准流程。
>
> 本候选仅在独立工作区本地临时分支产出，未推送、未修改 `main` 或既有分支、未联系生产服务器、未操作 Docker/模拟器/真机/飞书外部记录。

---

## 1. 基线、Merge-Base 与范围边界

| 项 | 完整 SHA / 标识 | 说明 |
|---|---|---|
| 第一父基线（GitHub API 当前 `main`） | `7f38379e36ed945663000a36a5cc846f5121a792` | `fix(学院活动): 保留事务回滚后的业务状态码并验证重复打卡返回 409`；本机旧 `origin/main` 停在 `e52d3e43714b950c4600da2c3bde6b23fa32b889`，已弃用 |
| 已发布官网目标来源 | `99d0506e3a0cb5eb4510c5309369b7c0e604405e` | `fix(schedule): avoid zoom state during ordinary block saves` |
| 两侧共同祖先（`git merge-base`） | `900ffd74ad3fad6acea5d0d1524862f547f76fa0` | `merge(web): 集成日程首页与荔枝助手图标用于静态发布` |
| 唯一临时本地候选分支 | `prep/main-web-integrate-20261225-task28eb34d4` | 仅建于本独立工作区；原 `main` 与 `icdi24/main-prep-1225` 未改动 |

### 1.1 两侧净差异核对（相对于 `900ffd7`）

- **主线侧（`900ffd7..7f38379`，全部完整保留）**：
  - `0845e994528cbfac7369ebbe0deecd86082b7f73` / `30567f2c9e3396be01d8aa39acaad492d72e31ff`：学院审计查询、审核发分与冲销一致性（`campus.js`、`routes/campus.js`、`routes/activities.js`、`check-campus-audit.js`）。
  - `464a05d852154be81b8b0c22e7f4fb32302ee35b`：桌面端活动打卡支持图片证据。
  - `46b36ea247b2e4fcec9619e990947c94f6b8afc8`：修复手机小组详情重复声明 `ORG_TYPE_LABEL`。
  - `4bf15e0d04214b4b31f58f633e09ed869b5b15e7`：双端共享 `activity-evidence.js/css` 队列防漏图和重复提交；`todos.activity_id` 与官方日程来源/标题保护（`check-activity-evidence.js`）。
  - `7f38379e36ed945663000a36a5cc846f5121a792`：活动路由在事务回滚后保留 400/404/409 业务状态码，重复打卡返回 409。
- **已发布官网侧（`900ffd7..99d0506`，按必要依赖分层合入）**：
  - `57635641ee4f5f0951d94d05d74fa26b19b1548c`（与生产 `790cbb3d4ab2eb4f836b3e5f5b8ce4519a971bac` 的 `app/` 与 `public/` 树逐字节一致）：排程 V2、收成 `harvest`、`unschedule`、乐观锁 `revision`、触屏弹层与拖动生命周期修复、上传幂等与修订 B 维护生命周期运行闭包。
  - `37fd0834ac03563742a3e5f65d78e2235489246d`（对齐 `b88245b`）：公安备案页脚七文件。
  - `12002819fbfd536240690222c5fc86e56b0b5e0d`：日程六文件修复（慢拖、整刻定位、15 分钟短块分列把手与拖回手牌 `unschedule`、双击按段收荔 `harvestSegment` 与同会话凭证撤销 `undoHarvest`、四类手牌 `uid`）。
  - `99d0506e3a0cb5eb4510c5309369b7c0e604405e`：手机 `home.js` 普通时间块保存回调不强行保持 zoom 状态（`onChange: () => this.refresh()`）。

### 1.2 明确排除项（严禁带入）

- 未验收移动端与实验改动：`android/`（含 `ac65e15` 等）、`miniprogram/`（含 `606aa78`、`8718911`、`83f122a` 等）、`icdi24/proto-tab1-tab2`（`fb28c1d`）以及各类部署观测/执行器实验分支（`feat/post-stop-*`、`integrate/cutover-*`、`icdi24/wobbegong` 等），全部 **0 改动、0 引入**。
- 禁止以整树覆盖方式合入 `99d0506`；禁止带入 `.env`、私钥、真实 IP、口令、体验版二维码、APK、`data/`、`sites/`。

---

## 2. 候选提交与来源清单

| 顺序 | 本地候选提交 | 来源 SHA | 变更范围与冲突处理 |
|---|---|---|---|
| 1 | `50f4bd7a074a0fa99b24938405cb8eb589dc0db5` | `57635641ee4f5f0951d94d05d74fa26b19b1548c`、`1dd047b94e06cff13b5bca1430e06c26b9e012d9`、`ee9f2b4788fee7d50db564d69dcf36cf274da8f9`、`1570248ad1333ed92f56e6662e7769ba2d2efb26` | 以 `7f38379` 为第一父基线合入已发布排程/收成/修订 B 后端闭包与兼容测试隔离；保留主线 `todos.activity_id` 迁移与学院审核/打卡/409 路由；桌面 `public/web/api.js` 合并为唯一幂等 `upload(file, kind, signal)` 保留学院取消信号；补修 `POST /api/schedule/blocks/:id/unschedule` 返回体保留官方活动 `activityId` 与原标题；同步《数据库设计实现文档》54 表与 `openRuntimeDb()` 口径 |
| 2 | `cc57fe795fdc260d40765661a99aa8da87462608` | `37fd0834ac03563742a3e5f65d78e2235489246d` | 精确合入公安备案页脚七文件（`public/assets/icons/beian.png`、`public/css/app.css`、`public/index.html`、`public/js/pages/auth.js`、`public/school.html`、`public/web/index.html`、`public/web/styles.css`）；`public/index.html` 与 `public/web/index.html` 同步保留主线 `activity-evidence.css/.js` |
| 3 | `26b48a35fa73cacf06ff5751344e89ced6e41267` | `12002819fbfd536240690222c5fc86e56b0b5e0d`、`99d0506e3a0cb5eb4510c5309369b7c0e604405e` | 合入日程六文件（`public/css/schedule-rpg.css`、`public/js/api.js`、`public/js/pages/home.js`、`public/js/schedule-engine.js`、`public/web/api.js`、`public/web/schedule-panel.js`）及 3 份文档更新；解决 4 处确定性冲突：手机/桌面手牌与详情保留 `activityId` / `is-official` / `📚 ` / `学院活动` / `安排` 标签及「日程完成不计分，请在「学院活动」提交打卡。」提示；`schedule-engine.js` 保留 `学院 · ` 与 `学院活动 · ` 提示前缀且避免 `dataset.tip` 双重转义；《双端差异清单》保留小组详情复用列表常量口径 |
| 4 | 本提交（收口文档与回归脚本） | 本地新增与兼容适配 | 新增 `app/scripts/check-main-web-integration.js` 一键整合回归脚本；适配 `app/scripts/compat-web-calls.js` 对齐 `1200281` 的 `commit(write, notice)` 签名；补齐本文档与 `AGENTS.md` 速查条目 |

---

## 3. 含糊业务决策清单（留待负责人裁决）

以下事项涉及产品规则、上线节奏或运维门禁取舍，本次整合保持保守不越权改动，提交负责人拍板：

1. **常规本地启动与修订 B 控制面门禁的共存方式**：
   - 现状：`5763564` / `99d0506` 后端闭包启用了 `openRuntimeDb()` 与 `CONTROL_DIR/maintenance.json` 门禁（缺失或非 `RUNNING` 时仅返回 503），且已与生产树对齐。
   - 待决策：合入 `main` 后，是否维持「所有直接 `npm start` 都必须先配 `CONTROL_DIR` + 显式跑 `migrate-cutover.js`」，还是为本地开发提供显式受控文档/脚本快捷初始化，避免协作者误判服务启动失败。
2. **整包切主线发布 vs 分阶段发布**：
   - 现状：此前公安备案页脚最小线上发布刻意排除了 `activity-evidence`；合入 `7f38379` 后，主线将同时携带公安备案七文件 + 日程六文件 + 学院图片打卡/审核/审计/409。
   - 待决策：下一轮生产发布是直接从固定主线提交整包构建上线，还是先单独验证学院端再放量。
3. **官方学院活动日程块在「收成整项完成 (`mode: 'whole'`)」中的边界**：
   - 现状：Web 双击块调用 `harvestSegment`（`mode: 'segment'`），只改 `schedule_blocks.done`，绝不碰校园/个人积分，符合「日程完成不计分」红线；但如果调用方直接请求 `POST /api/schedule/harvest/complete` 传 `mode: 'whole'`，会把 `todos.done` 置 1 使官方活动卡离开手牌池，而学生可能尚未在学院活动页提交图片打卡。
   - 待决策：是否在后端对 `todos.activity_id IS NOT NULL` 禁止 `mode: 'whole'`，或在双击收荔 toast 提示中补充「学院活动需另行提交打卡」。
4. **公安备案页脚实体真机复验**：
   - 现状：本机无可用实体手机，当前仅完成本地 HTTP 字节级回读与无头 Chrome 回归；真机视口及官方跳转复验仍待补齐后再关闭对应台账待办。
5. **移动端（Android / 小程序）合入时机**：
   - 现状：本次严格排除 `android/` 与 `miniprogram/` 未验收改动。
   - 待决策：小程序真机全链路回归与 Android 独立验收完成后，按独立 PR/分支基于最新固定 `main` 依次合入。
6. **飞书四条主线同步**：
   - 现状：受本任务禁止外发约束，未改动飞书现状文档、劳务台账与任务清单；待候选过审并确定主线提交 SHA 后统一同步。

---

## 4. 从固定主线提交构建、回读、回滚与紧急补丁回合流程

> 所有操作必须经负责人明确授权后在对应发布环境执行；本文档仅固化标准步骤，不构成自动发布授权。

### 4.1 从固定主线提交构建

1. **锁定唯一 40 位 SHA（禁止按浮动分支名打包）**：
   - 在干净本地仓库执行 `git fetch origin main` 并核对目标提交完整 40 位 SHA（`TARGET_SHA`）与评审通过的候选 SHA 完全一致。
   - 确认 `git diff --name-only <prev_prod_sha>..$TARGET_SHA` 仅包含预期变更，无 `.env`、密钥、APK、`data/`、`sites/`。
2. 按[镜像预检](../../tools/image/README.md)执行 `node tools/image/prepare.js "$TARGET_SHA"`，使用输出目录中的 `context/` 构建。保存 `context.tar` 和外置 `manifest.json`，核对 commit、tarSha256、sourceSha256 及 files 内静态资源的字节数与 SHA-256。另存受审 Compose 配置、控制脚本、基础镜像摘要和构建镜像 ID。离线预览包只供检查。
3. 单独审核运行配置。仓库默认 Compose 含本地构建和自动重启策略，发布时须绑定已验证的镜像 ID，禁用重建、自动重启和故障转移。逐项核实服务标签、端口、全部挂载与写者清单。脚本只抽查部分绑定。
4. 按[受控发布检查](../../deploy/README.md)核实维护入口、排空、停写、备份恢复、离线迁移和启动授权。控制面与磁盘两次读取都要核实。遇 HOLD、未决任务、异常锁或状态不一致时立即停止。两次采样不能证明所有写者持续离线，须另存停写证据。

### 4.2 放流前回读

新实例获准启动后，外部入口仍保持维护。以下各项均通过且负责人确认后才能恢复流量。无合成账号、证据缺失或验证失败时保持维护，记录阻塞原因。

1. 核实实例与镜像身份，确认 `GET /healthz` 返回 200 和 `{"ok":true}`。按[受控发布检查第 4 节](../../deploy/README.md)用专用合成账号登录并执行 `--check-running`，核验匿名日程 401、登录态日程 200、日期、blocks、pool、学院列表及检查前后的控制状态。令牌不得写入命令行和报告。
2. 对照 `manifest.assets` 逐个 GET 本版 15 项资源，包括备案 7 项、日程 6 项和 `/css/activity-evidence.css`、`/js/activity-evidence.js`。每项均须 200，字节数和 SHA-256 与 `manifest.files` 中对应的 `public/` 条目一致。HTML、JS、CSS 须返回 `public, no-cache`，备案图标须返回 `public, max-age=3600`。逐项核对 ETag，用原 ETag 发起条件请求并确认 304。
3. 检查桌面和手机游客页面无脚本错误。桌面、手机、学院和登录四入口均需保留粤ICP备2026202660号与粤公网安备44122302000094号及跳转。两个首页都要加载学院凭证样式和脚本。
4. 在批准的测试范围用隔离合成数据复验日程版本冲突、收荔与撤销、退回任务池、学院凭证图片、审核与积分账本。仅保留脱敏请求状态、账本差额和摘要。

### 4.3 回滚流程

1. **纯静态应急回滚**仅适用于静态资源且旧版仍兼容当前接口的情况。
   - 发布前独立保存目标旧版原件、文件清单、摘要、容器标识和已审批的回滚工具。仓库不提供 `rollback.py`。若采用外部工具，须记录来源、版本和摘要并先在隔离副本验证。缺少可信备份、工具或审批时停止。
   - 维护期间核对目标身份，按已验方案原子恢复并完成引用检查。只对旧版清单中的文件验 200、字节、摘要及 304。若旧版缺少新资源，确认不再有引用后按批准方案处理并检查预期缺失状态。保留旧版入口及登录回读结果。
2. **全量应用 / 含数据库扩展回滚**：
   - 严禁直接把排程 V2 / 修订 B 扩展库切回旧版可写服务。
   - 标准步骤：
     1. 入口切维护 503，调用控制面 `POST /drain` 等待 `QUIESCENT`（切勿直接用有限超时 `docker stop` 强杀正在处理的事务）。
     2. 停全部应用实例与后台写者，对升级后当前库做一次完整备份留存。
     3. 若仅需临时阻断写入并调查，按 [排程回退演练](排程回退演练.md) 安装数据库只读屏障 `rollback-fence.js`（旧代码在屏障下启动失败属预期，严禁绕过屏障放开旧写入）。
     4. 如需恢复至升级前 `pg_dump` 快照，必须先经负责人审批升级后新增业务数据的处置方案，再在应用全停状态下恢复快照、使用获批的旧版固定镜像、配套控制配置与数据库快照。按 4.2 顺序回读，资源集合、摘要、缓存和接口预期均以该旧版本受审清单为准。逐项注明与本版的差异。旧版缺少与其匹配的验证依据时保持维护。

### 4.4 紧急补丁回合流程（Hotfix Backport）

避免再次出现「线上临时热修与主线长期分叉」：

1. **建立有根热修提交**：紧急修复必须从当前线上对应的固定提交 SHA 拉出 `hotfix/<date>-<topic>` 分支，以最小原子提交落盘，严禁只在服务器宿主机/容器内手改无 git 记录的文件。
2. **线上最小发布与回读留痕**：打包该 hotfix 提交的明确文件清单与 SHA-256，记录线上发布前后字节校验、回滚包路径与回读日志。
3. **24 小时内回合主线**：
   - 从最新固定主线拉出临时整合分支，执行 `git cherry-pick -x <hotfix_sha>` 保留完整来源追溯。
   - 若与主线既有能力（如学院活动、日程版本锁、上传幂等）存在冲突，按「保留双方已验收能力」原则解决，含糊业务边界写入决策清单。
   - 重新执行本地合成回环 PG 回归：`check-main-web-integration.js`、`check-activity-evidence.js`、`check-campus-audit.js`、`check-desktop-upload.js`、`check-backend-compat.js`、`check-schedule-gestures.py` 及 `check:schema-doc` / `check-agent-doc.js`。
4. **同步闭环**：过审合入主线后，记录下次整包发布的新固定 SHA，并按流程同步飞书现状文档、台账与任务清单；确认线上已切至含该 hotfix 的新主线版本后归档热修分支。

---

## 5. 本地合成回归验证结果（2026-12-25）

所有数据库回归均使用本机独立临时回环 PostgreSQL 17 集群（`127.0.0.1`，测试结束后已停机并清理临时 `pgdata`），原始日志与 JSON 报告保留于仓库外 `C:/Temp/fp-main-prep-1225-task28eb34d4/`：

| 验证项 | 命令 / 脚本 | 结果 | 关键覆盖 |
|---|---|---|---|
| JS 语法扫描 | `node --check`（56 个变更/新增 JS 文件） | PASS（0 失败） | 后端 + 手机/桌面 Web + 测试脚本全量语法 |
| 库表文档一致 | `cd app && npm run check:schema-doc` | PASS | 54 张表清单与《数据库设计实现文档》一致 |
| Agent 文档一致 | `node app/scripts/check-agent-doc.js` | PASS | 13 工具 + 4 工作流一致 |
| 主线 Web 整合专项 | `node app/scripts/check-main-web-integration.js` | PASS | 备案七文件（含 `beian.png` 1403B/`8dfecad0dfcb` 与 `activity-evidence` 共存）、日程六文件（含 `99d0506` 不保持 zoom 与学院官方卡标识）、`harvest/complete` + `undo`、`unschedule`（普通 15 分钟短块、官方块保留 `activityId` 与标题、`custom` 400）、上传幂等重试/409、学院报名/重复报名 400/重复打卡 409（未泄漏至全局 500）/驳回重交/审核发分与冲销归零 |
| 学院图片打卡与来源保护 | `node app/scripts/check-activity-evidence.js` | PASS | 官方日程卡、重复提交、驳回重交、审核员读图、重复打卡 409 |
| 学院审计与冲销 | `node app/scripts/check-campus-audit.js` | PASS | 角色权限、分页筛选、部分冲销、回滚、账本一致 |
| 桌面上传去重与取消信号 | `node app/scripts/check-desktop-upload.js` | PASS（6/6） | 断线丢响应同键重试单行、会话切换重置、学院队列取消信号、7 行与 7 文件一致 |
| AI 工作流离线回归 | `cd app && npm run check:flow-v2` | PASS（29/29） | 提议/确认/幂等/草案/过期/直写拒绝 |
| Agent 运行时安全边界 | `node app/scripts/check-agent-security.js` | PASS（10/10） | 跨进程锁/配额/取消/超时/清理隔离 |
| 无头 Chrome 日程手势回归 | `python app/scripts/check-schedule-gestures.py` | PASS（30/30） | 桌面与触屏拖动/拉伸/409 提示/重挂载/弹层时序 |
| 修订 B 单元测试 | `node app/scripts/check-cutover-unit.js` | PASS | 冷启动/损坏维护文件/超时 HOLD/三池关闭/未知提交 |
| 修订 B PG 集成 | `node app/scripts/check-cutover-pg.js` | PASS（11/11） | 上传并发幂等、账本串行、全方法维护 503 与排空 |
| 维护闸写保护 | `node app/scripts/check-maintenance-writes.js` | PASS（14/14） | HOLD/非法状态下 CLI 与库零写入、合法迁移恢复 |
| 关池竞态与删除日志冲突 | `node app/scripts/check-cutover-hold-journal.js` | PASS（13/13） | 5 类关池竞态、删除日志双序冲突、PG 恢复与安全回归 |
| 旧端兼容与回退屏障 | `node app/scripts/check-backend-compat.js` | PASS（55/55） | 跨午夜历史数据、双端 Web 调用、54 表 JSON/PG 恢复、回退只读屏障与重升级 |

### 未关闭边界

- 上述验证全部为本地回环合成数据与无头 Chrome 结果，**不替代实体手机真机复验**，亦不构成未经审批的生产放行或推送授权。
