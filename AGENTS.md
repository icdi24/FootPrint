# AGENTS.md · 脚印 FootPrint 协作规则

> 给接手这个仓库的 AI 和人看的。动手前先读这一页。
>
> 最后更新：2026-12-22

## 0. 这个项目是什么

「脚印」是一个双人共享的监督打卡与积分系统：定目标、打卡、攒积分、兑换对方写的愿望，全程互相可见、可驳回。四端共用一套后端：手机 Web、桌面工作台、Android App、微信小程序「荔程碑」（`mini-program` 分支，开发中）。

当前状态：手机 Web / 桌面工作台 / Android 三端主链路已对齐，线上运行；微信小程序「荔程碑」在 `mini-program` 分支开发中。具体数字、进度与风险见《脚印项目现状文档》，这里不重复。

## 1. 四条文档主线（最重要）

这个项目的文档不是附属品，是交付物。每次工作结束前，先问自己：这次改动该落到哪里？

| 载体 | 地址 | 写什么 | 什么时候必须改 |
|---|---|---|---|
| 脚印项目现状文档 | https://fcnz9anynte8.feishu.cn/docx/JRPzdWsGEojX12x3ju0c1ZkVnjf | 对外全貌：定位、机制、功能、架构、进展、风险、下一步 | 产品规则或范围变了、架构或数据变了、里程碑变了、风险变了、关键数字变了 |
| 劳务分工台账 | https://fcnz9anynte8.feishu.cn/base/PDs9bcFEfalL9asoabsc7bITnKf | 动态状态：「工作记录」谁做了什么、「待办」接下来做什么 | 每次工作收尾、任务状态变了、完成或新增了任务 |
| 本文件 AGENTS.md | 仓库根目录 | 静态怎么干：环境、命令、部署、踩坑、验收、交接、协作规则 | 命令或环境变了、部署流程变了、踩了新坑、规范调整 |
| 荔程碑下一阶段分工 | 飞书任务清单 `https://applink.feishu.cn/client/todo/task_list?guid=2da92440-f42a-4254-860b-93ed62ee4040` | 谁负责哪个方向、子任务进度、过审状态 | 开工建子任务、子任务完成、任务状态变化、负责人调整 |

一句话分工：**现状文档回答「是什么、到哪了」，AGENTS.md 回答「怎么干」，台账回答「做了什么、接下来做什么」，任务清单回答「谁在做什么、做到哪了」。** 四者不能互相矛盾；拿不准就都改。

## 2. 什么时候改哪里

| 改动类型 | 现状文档 | 台账 | AGENTS.md |
|---|---|---|---|
| 新增或修改功能规则（积分、验收、愿望、可见性） | 必改对应机制小节 | — | 影响验收标准时同步改 |
| 改表结构、接口、AI 工具或白名单 | 必改技术架构与量化数字 | — | 改命令、落点与校验方式 |
| 完成一个任务/里程碑 | 必改时间线与「已经做完的」 | 「工作记录」增/改一条，「待办」改状态 | — |
| 新增/完成/调整待办 | — | 必改「待办」表 | — |
| 修掉一个坑 | 可不改 | — | 必改踩坑清单 |
| 部署方式、环境变量、端口变化 | 改线上状态 | — | 必改本地环境与部署章节 |
| 纯重构、无行为变化 | 不改 | 不改 | 提交信息写清即可 |
| 开工 / 拆解某个方向的工作 | — | — | 必在本人任务下建子任务 |
| 完成一个子任务 | 按影响决定 | 「工作记录」增一条 | 必更新任务（勾完成后需过审） |

## 3. 先更新旧的，再加新的

- 改文档前先读现状，找到对应小节**原地改**，不要在文末追加「补充说明」「更新记录」。
- 每次更新顺手刷新会漂移的东西：提交数、代码行数、表数、接口组数、图标数、「在办」清单、「还没做完的」清单、线上状态。
- 旧内容与代码不一致时，以代码为准，当场改对；不要保留「以前是这么写的」这种历史说法。
- 同一个事实只写一处口径，数字口径统一按现状文档第 11 节。
- 现状文档、台账与 AGENTS.md 互相引用时，章节号要跟着改，别留下指向错误小节的引用。

## 4. 怎么改现状文档与台账

- 用 `lark-cli`，身份用 `--as user`。
- 改现状文档（docx）：先看目录 `lark-cli docs +fetch --doc <token> --scope outline --max-depth 2 --as user`，再取目标小节 `--scope section --start-block-id <标题 id> --detail with-ids`；优先局部改 `block_replace`/`block_insert_after`/`str_replace`，只有整篇重写才用 `overwrite`（会丢评论）。
- 改台账（Base）：用 `lark-cli base`；读 `+table-list`/`+record-list`，写 `+record-batch-create`/`+record-batch-update`；Base token `PDs9bcFEfalL9asoabsc7bITnKf`，两张表「工作记录」`tblktpgaqjnlGmOx`、「待办」`tbl3MaUuTxip4BlP`。
- 改完必须回读校验：docx 看标题层级、表格、代码块、图片；Base 看字段类型与记录值。
- **不写真实 IP、口令、密钥**。仓库是公开仓库，飞书文档也可能被转发。
- 文档 token：现状 `JRPzdWsGEojX12x3ju0c1ZkVnjf`；台账见上。

## 5. 代码侧的文档同步铁律

这几条已经在仓库里执行，别破坏：

- 改表结构 → 同一个提交更新 `数据库设计实现文档.md`，跑 `cd app && npm run check:schema-doc`。
- 改 agent 工具、白名单、提示词、输出 schema、触发点 → 同一个提交更新 `Agent工作流实现文档.md` 并在第 12 节追加一行，跑 `node app/scripts/check-agent-doc.js`。
- 改双端行为 → 更新 `双端差异清单-APK对齐.md`。
- 改产品规则 → 更新 `需求文档.md`。
- 改完 agent 链路，跑 `cd app && npm run check:flow-v2`；改完验收相关，跑对应的冒烟脚本。

## 6. 版本控制

- 每一处有意义的改动都在本地 git 里留痕：一次提交只做一件事，提交信息写清为什么改。
- 提交前先看 `git status` 与 `git diff`，只 `git add` 本次相关文件；不要 `git add -A` 把无关文件带进来。
- **远程仓库不能擅自推送。** 默认只在本地提交；需要 `git push`、开 PR、合并分支、改远程标签或 force push 时，先问用户并得到明确同意。
- 不提交 `.env`、真实 IP、密钥、APK、`data/`、`sites/`；提交前再扫一遍 diff。
- 工作区里如果有别人未提交的改动，不要提交或覆盖，先确认归属。
- 部署、回滚、改线上配置都属于高风险操作，必须用户明确要求。

## 7. 四条不能碰的红线

1. 不新增手工加分入口；积分只能来自打卡、验收与里程碑。
2. 不绕过对方验收与驳回；小目标不能自评通过。
3. 兑换必须先锁分再实扣；撤回窗口只有 2 小时。
4. AI 工具不注册验收、删除目标、改积分、改口令，也读不到对方数据。

任何改动让其中一条不再成立，先停下来讨论，不要直接合并。

## 8. 完成的定义

四层证据齐了才算完成，缺一层就是没做完：

- 代码：`node --check` 过，Android 编译绿。
- 契约：新接口 curl 过，字段与客户端 DTO 对得上。
- 运行：页面能渲染，手机与桌面各过一遍，Android 有真机截图。
- 数据：`SUM(delta)` 等于最后一条 `balance_after`，真实账号没被写坏。

再加一条文档：现状文档 + 台账 + AGENTS.md 该改的已改，会漂移的数字已刷新。

再加一条任务：飞书任务（清单「荔程碑下一阶段分工」及各人自己的任务）已更新到位——子任务勾完、任务状态与负责人与实际一致。

## 8.1 任务怎么开、怎么收（飞书任务为唯一进度源）

分工按四大方向整块认领，每个方向一条飞书任务，**指派人就是负责人**：谁负责就加谁，没人能替别人认领，也不能替别人加人、改分工。

开活时——在**属于自己的那条任务下**建子任务，一人一部分，不建到别人的任务里，也不另开游离任务。

收尾时三件事缺一不可：

1. 同步《脚印项目现状文档》（docx `JRPzdWsGEojX12x3ju0c1ZkVnjf`）。
2. 同步《劳务分工台账》（「工作记录」+「待办」）。
3. 更新飞书任务：子任务勾完、状态与负责人对齐实际。

**任务同步必须经人过审**：谁都不自行把任务标完成、自行关任务。做完先提交「做了什么、证据在哪」，由项目负责人过审通过后才落状态；提前关闭、改负责人同样要先过审。

验收标准要写成可执行判据，不写形容词（正反例）：

| 不可验收 | 可验收 |
|---|---|
| 愿望单做得像 Web | 有「我的 / ta 的」双 tab；ta 的视图不返回余额、不渲染新建与兑换；编辑框底部有删除加二次确认 |
| 打卡体验优化一下 | 点完成弹出面板：15/30/45/60 时长选项、±5 步进、留言、图片、本次预计加 N 分；长按 550 毫秒直接提交 |
| AI 修好了 | 用原话复现：failed 为 None，toolCalls 含 list_big_goals，reply 完整无截断 |

## 9. 当前最重要的三件事

1. **安全收口**：上 HTTPS 或关闭注册，轮换 DeepSeek Key 与数据库口令。
2. **小程序上线**：备案、HTTPS、真机全链路回归后提审发布。
3. **高优 Bug 修复**：游客态积分缓存、PC 私聊、共享记录页滑动等。

在办与待办的完整清单在台账「待办」表，别在这里另抄一份。

## 10. 不要做

- 不物理删除业务数据；一律软删除或冲销。
- 不在客户端算最终积分；预览可以同公式，入账以服务端为准。
- 不给 AI 增加写账、验收、删除的权限。
- 不为了一个功能引入构建链或新依赖；Agent 侧目前零新增依赖。
- 不同时维护两份 Android 源码；只从 `android/` 构建。
- 不把 `.env`、真实 IP、密钥、APK、`data/`、`sites/` 提交进 git。
- 不在文档里写没验证过的「已完成」；AI 说完成只值一个逗号。

## 11. 仓库与协作

### 仓库信息

| 项 | 值 |
|---|---|
| 仓库 | github.com/icdi24/FootPrint（公开仓库） |
| 主分支 | main |
| 协作分支 | agent-icdi、agent-whtmo、hzh、ljh、ui-improvement、mini-program（小程序，已于 12-03 并入 main） |
| 部署分支 | main |
| 提交身份 | 216145758+icdi24@users.noreply.github.com |
| 提交钩子 | 本机 .git/hooks/pre-commit 拦截空邮箱与 @local 邮箱，避免提交不计入贡献（钩子不在仓库里，换机器要重新装） |

仓库是公开的，真实 IP、口令、密钥、数据库连接串一律不进 git；含这些内容的交接文件已经写进 .gitignore。

### 合并流程

1. 从 main 开分支，名字带模块或人名，例如 fix/wish-delete。
2. 小步提交，一个提交只做一件事；提交信息用 type(scope): 中文摘要。
3. 本地自测：node --check、npm run check:schema-doc、相关冒烟脚本。
4. 合并回 main 前先 fetch 并 rebase，避免覆盖别人的提交。
5. 合并后按第 14 节部署与验证。

冲突高发区：public/web/app.js（约 27 万字节的单文件）、public/js/pages/goals.js、public/js/pages/me.js、Android 的 Api.kt。动这几处前先在群里说一声，减少并行冲突。

### 模块与关键文件

| 模块 | 关键文件 | 注意 |
|---|---|---|
| 后端与数据 | app/src/db.js、app/src/routes/、app/src/points.js | 改表必须同步数据库文档 |
| AI 工作流 | app/src/agent/、app/src/ai.js | 改工具、白名单、提示词必须同步 Agent 文档 |
| 手机 Web | public/index.html、public/js/、public/css/app.css | 无构建，改完强刷 |
| 桌面 Web | public/web/ | 单文件 app.js，改动前先搜清楚 |
| Android | android/app/src/main/java/me/footprint/app/ | 只从 android/ 构建，不再维护第二份副本 |
| 微信小程序 | miniprogram/（project.config.json、miniprogram/app.json、utils/api.js、pages/） | 原生小程序无构建；开发勾选「不校验合法域名」直连后端；认证走 Bearer token |
| 部署与文档 | deploy/、sites/、根目录 md | sites/ 与 dsh-sessions/ 不进 git |

## 12. 本地环境

### 依赖

| 依赖 | 版本 | 说明 |
|---|---|---|
| Node.js | ≥ 22.13 | 服务端与全部脚本 |
| PostgreSQL | 17 | 本机安装或 Docker |
| Docker | 可选 | 一条命令起应用 + 数据库 |
| Android Studio | 2026.2.2 | 只做 Android 时需要 |
| Android SDK | API 37 | AGP 9.4.1 + Gradle 9.6.0 + JDK 17 |

### 起服务

先按 [修订 B 离线候选](docs/部署运维/修订B离线候选.md) 准备服务独占的控制目录、至少 32 字符的随机令牌和离线迁移。Compose 将 runtime/control 挂到 /app/control，控制端口仅容器回环可见。旧库即使已有 cutover_schema=1 也可能缺 todos.activity_id，启动会拒绝，不能用改标记或清 HOLD 修复。以下启动命令只适用于已获准 RUNNING 的实例。

方式一，Docker：

```bash
docker compose up -d
# 应用在 http://localhost:3000，数据落在 ./runtime/
```

方式二，本地 PostgreSQL：

```bash
cd app
npm install
npm start
```

应用通过 DATABASE_URL 连库，默认 postgres://postgres:footprint_dev_pw@localhost:5432/footprint。没有 Docker 时可以用 EDB 的 PostgreSQL 17 免安装包，initdb 加 pg_ctl 启动；注意 initdb 不支持中文路径，数据目录要放英文路径。

方式三，小程序：微信开发者工具导入 miniprogram/ 目录；详情 → 本地设置勾选「不校验合法域名」（或 project.config.json 已设 urlCheck=false）；后端地址在 miniprogram/miniprogram/config.js，开发默认 http://SERVER_IP:3201。

### 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| CONTROL_DIR | app/control | 持久化维护状态与进程锁，迁移时显式指定 |
| FOOTPRINT_CONTROL_TOKEN | 必填 | 控制端独立令牌，不进仓库 |
| PORT | 3000 | 监听端口 |
| DATABASE_URL | 本地默认串 | PostgreSQL 连接串 |
| DATA_DIR | app/data | 备份、日志、上传图片 |
| DEEPSEEK_API_KEY | 空，必填 | 部署级 Key，只放服务器 .env |
| DEEPSEEK_MODEL | deepseek-flash | 只能是 deepseek-flash 或 deepseek-v4-pro |
| AI_DAILY_LIMIT | 50 | 日报每日生成上限 |
| SIGNUP_OPEN | 1 | 置 0 立即关闭注册 |
| COOKIE_SECURE | 空 | 纯 HTTP 不能开；上 HTTPS 后设 1 |
| LOCAL_NO_LOGIN | 空 | 仅本地开发用，线上绝不能设 |
| FOOTPRINT_VERBOSE | 空 | 设 1 把关键日志打到控制台 |

### Android

- 用 Android Studio 打开 android/ 目录，不要打开仓库根目录。
- local.properties 里写 sdk.dir 与 backendUrl；backendUrl 末尾必须带斜杠，真机用电脑局域网 IP，不能用 localhost。
- 只打 debug 包：release 包禁止明文 HTTP，而当前云端没有 HTTPS。
- 使用时长在模拟器里恒为 0，核心功能必须真机验。
- android/ 已带 gradle wrapper，可以直接 ./gradlew assembleDebug；只从这一份源码构建。

### 本地常见问题

修订 B 离线候选的入口需要独立持久 `CONTROL_DIR`、`FOOTPRINT_CONTROL_TOKEN`，并先显式迁移；缺失控制文件只响应维护 503。不能先 docker stop 再等待 HOLD，有限 stop 倒计时会强杀。完整命令、遗留实例锁及首次旧服务门禁见 [修订 B 离线候选](docs/部署运维/修订B离线候选.md)；本地合成回归不等于生产放行。

删除日志同身份同代出现不同边界或 clearedAt 时禁止启动、迁移和恢复；保留原日志，由受审恢复方案裁决，不能取首或最大值。`privacy-deletions.lock` 崩溃遗留不可按超时清理；append 后事务回滚也不得直接再次清理生成冲突，须先处理未决意图。关池期间迟到 unknown/任务必须保留 HOLD，不能由 pool.end 成功覆盖。

维护闸拒绝的503请求不能登记为迟到业务任务，否则 QUIESCENT 会被误降为 HOLD。迁移/恢复 CLI 必须读取 CONTROL_DIR，要求明确 MAINTENANCE/QUIESCENT；FOOTPRINT_OFFLINE_MIGRATION 不覆盖 HOLD，不能绕过预检直接调用备份或重放。

| 现象 | 原因 | 处理 |
|---|---|---|
| 3000 端口能开，但接口串到别的服务 | 本机有另一个后端也绑 3000 | 联调改用 34567 等干净端口 |
| initdb 报路径错误 | PostgreSQL 不支持中文路径 | 数据目录放英文路径 |
| Android 上报时长为 0 | 模拟器没有真实使用数据 | 换真机 |
| 页面白屏，控制台报 FP is not defined | 引入了 fp-config.js，但文件没一起发布 | 确认 public/fp-config.js 已部署 |

## 13. 命令速查

| 目的 | 命令 |
|---|---|
| 启动服务 | cd app && npm start |
| Docker 起全套 | docker compose up -d |
| 健康检查 | curl localhost:3000/healthz |
| 学院打卡回归 | 另建全新本地空库，设置 CAMPUS_TEST_DATABASE_URL（127.0.0.1，库名 campus_test_ 加数字），运行 node app/scripts/check-activity-evidence.js。加 --browser 可用外部 Playwright 和本机 Chrome 验证两种 Web 布局 |
| 旧库升级与回读 | 设置 CUTOVER_PG_BIN 指向 PG17 的 bin 目录，运行 node app/scripts/check-release-rehearsal.js。脚本在临时目录新建集群和两个合成库，保留本地日志与备份。 |
| 主线 Web 整合回归 | 另建全新本地空库，设置 INTEGRATION_TEST_DATABASE_URL（127.0.0.1，库名 main_prep_test_ 加数字），运行 node app/scripts/check-main-web-integration.js（可选 `--evidence-dir` 输出 JSON 报告）；覆盖备案七文件、日程六文件、harvest/unschedule 与学院事务/重复打卡 409 |
| 学院审计回归 | 仅限独立本机空库，设置 CAMPUS_TEST_DATABASE_URL（127.0.0.1，库名 campus_test_ 加数字），运行 node app/scripts/check-campus-audit.js。脚本初始化测试数据并注入失败约束，每次使用新库 |
| 库表与文档校验 | cd app && npm run check:schema-doc |
| Agent 文档校验 | node app/scripts/check-agent-doc.js |
| Agent 安全边界 | SECURITY_TEST_DATABASE_URL=... node app/scripts/check-agent-security.js |
| 工作流离线回归 | cd app && npm run check:flow-v2 |
| 验收接口冒烟 | 起测试库与 3001 服务后 node app/scripts/verify-smoke.js http://localhost:3001 |
| 组间隔离回归 | REG_BASE_URL=... REG_ACCOUNTS=... node app/scripts/regression-isolation.js |
| 个人导出边界 | node app/scripts/check-personal-export.js |
| 个人成就历程统计 | 将 `JOURNEY_TEST_DATABASE_URL` 设为已初始化的本机测试库连接串，再运行 `node app/scripts/check-journey.js`（临时表） |
| 演示数据（本地） | node app/scripts/seed-demo.js |
| 演示数据（云端两账号） | 容器内 node scripts/seed-lizi-abai.js |
| 重置口令 | node app/scripts/reset-password.js 栗子 |
| 从 JSON 恢复 | node app/scripts/restore.js data.json |
| 创建管理员 | node app/scripts/create-admin.js 用户名 |
| Android 学院 HTTP 联测 | 与主线 Web 整合回归同样的全新隔离库，额外传 --android。需已缓存 Android 依赖、可用 API 37 SDK、空闲回环端口 34871。用 HANDOFF_BUILD_TOOLS 可为本次联测指定已装版本，例 37.0.0。 |
| Android 交接离线回归 | 在 android 下执行 `./gradlew --offline -PhandoffDebug=true :app:assembleDebug :app:checkHandoff`。独立包名后缀 .handoff，调试服务使用 adb reverse tcp:34871 tcp:34871 到隔离后端。如使用 Build Tools 37，额外传 `"-PhandoffBuildTools=37.0.0"`。核对三个 run…Runner 的实际输出，不能把空的 JUnit 发现当作通过。 |
| 打 APK | cd android && ./gradlew assembleDebug |
| 生成 Sites 静态包 | node sites/build.mjs |
| 本机一键部署 | .\deploy\deploy-local.ps1 -Server 服务器IP |

注意：verify-smoke.js 必须对测试库与测试服务跑，脚本会主动拒绝打真实库；regression-isolation.js 需要真实账号口令，通过环境变量传入，不写进仓库。

## 14. 部署与回滚

### 部署前检查

- [ ] main 已合并，本地自测通过
- [ ] 服务器上的 .env 存在且不会被覆盖
- [ ] 已做数据库备份
- [ ] 端口绑定是 0.0.0.0:3201
- [ ] DeepSeek Key 有效，控制台设了日上限

### 部署步骤

本机一键部署：

```powershell
.\deploy\deploy-local.ps1 -Server 服务器IP -DryRun   # 先预览
.\deploy\deploy-local.ps1 -Server 服务器IP            # 真部署
```

手工部署（服务器连不上 GitHub 时）：

```bash
# 1. 本机打包，只含跟踪文件
git archive --format=tar.gz HEAD -o /tmp/footprint-deploy.tar.gz

# 2. 上传
scp /tmp/footprint-deploy.tar.gz ubuntu@SERVER_IP:/tmp/

# 3. 登录服务器，先备份数据库
ssh ubuntu@SERVER_IP
TS=$(date +%Y%m%d-%H%M%S)
sudo mkdir -p /opt/footprint/backup-before-deploy-$TS
sudo docker exec footprint-db-1 pg_dump -U postgres -Fc footprint > /tmp/cloud-pg.dump
sudo mv /tmp/cloud-pg.dump /opt/footprint/backup-before-deploy-$TS/

# 4. 解压覆盖，不要覆盖 .env 与 runtime/
cd /opt/footprint
sudo tar -xzf /tmp/footprint-deploy.tar.gz -C /opt/footprint
sudo chown ubuntu:ubuntu /opt/footprint
sudo find /opt/footprint -maxdepth 1 -mindepth 1 ! -name runtime -exec chown -R ubuntu:ubuntu {} +

# 5. 修正端口绑定，git archive 会把它改回 127.0.0.1
sed -i 's|"127.0.0.1:3201:3000"|"3201:3000"|' docker-compose.yml

# 6. 重建并验证
sudo docker compose up -d --build
curl http://127.0.0.1:3201/healthz
```

服务器端也可以直接跑 deploy/remote-deploy.sh：带分支名部署 main 或其他分支，带 --tarball 则部署已上传的压缩包。脚本会按固定顺序做前置检查、备份、取代码、覆盖、修端口、重建、健康检查。

### 六个坑

| 坑 | 表现 | 处理 |
|---|---|---|
| 端口绑定被覆盖 | 部署后公网打不开 | 每次部署后把 127.0.0.1:3201 改回 3201 |
| 覆盖 .env 或 runtime | 数据库口令与用户数据丢失 | 解压前确认归档不含这两项 |
| 所有权错乱 | 容器读不到文件 | 解压后 chown 回 ubuntu |
| 无 HTTPS | 口令与会话明文传输 | 长期公开前上 HTTPS，或关闭注册 |
| 公网 22 偶发超时 | SSH 连不上 | 改用 Tailscale 内网地址 |
| APK 不是最新 | 云端安装包与源码不一致 | 重新 assembleDebug 后单独上传到 public/，再重建镜像 |

### 回滚

排程 V2 扩展库禁止直接切回旧可写服务。先入口维护、停全部实例及后台写者、备份升级后数据，再按 [排程回退演练](docs/部署运维/排程回退演练.md) 安装数据库屏障。旧代码在屏障下启动失败是预期；不得绕过屏障开放旧写入。恢复旧快照必须另行批准新增数据处置。

代码回滚到上一个 commit 重新部署；数据库用部署前的 pg_dump 恢复。恢复前先停应用容器，恢复后再起，避免写入竞争。

### Qoder Sites 静态包

```bash
# 同源，自部署行为
node sites/build.mjs

# 同站路径前缀，走边缘函数代理
node sites/build.mjs /functions/v1/app

# 跨源直连后端，需要后端 CORS 与会话 cookie SameSite=None
node sites/build.mjs https://api.example.com
```

边缘函数的上游地址从 Secret FP_UPSTREAM_ORIGIN 读取，不写进代码；sites/ 已在 .gitignore 里，不要提交。展示站是纯静态页，所有数字与公式来自产品代码，不接真实用户数据。

## 15. 踩坑清单

| 现象 | 根因 | 做法 |
|---|---|---|
| 手机小组详情无法打开 | group.js 与 groups.js 在同一页面重复声明全局常量 | 先加载 groups.js，详情页复用 ORG_TYPE_LABEL，运行浏览器回归检查 GroupDetail |
| 打卡漏图或重复提交 | 图片返回前点提交或连续点击 | 两端共用 activity-evidence.js，失败项须重试或移除，服务端按报名记录串行处理 |
| 桌面上传重试缺幂等键 | API 对象末尾同名 upload 覆盖前面的幂等实现 | 保留唯一上传方法并接入学院队列取消信号；用 check-desktop-upload.js 加载完整脚本，模拟入库后丢响应，核对回执、行数与文件数 |
| 重复打卡意外返回 500 | 入口会将未处理异常统一转成 500 | 活动路由在事务回滚后处理业务错误，回归脚本保留入口的 500 兜底，检查重复提交为 409 |
| 冲销表单默认值 0 被拒 | 原审计 ID 必填 | 从 GET /api/campus/admin/audit 取原记录 auditId，填入冲销 refId，不用打卡 ID 或流水 ID |
| 子代理说改完了，一编译 30 条错误 | 把「打算做」当成「已经做」 | 只认编译绿、截图、数据一致三样证据 |
| 明确只改一个文件，仍被改了 Api.kt | 模型自行判断接口不够用 | 把「不许改某文件」写在提示词第一行，提交前 git diff --name-only |
| 触发连续奖励时 App 报打卡失败 | bonuses 按字符串数组解析，后端返回对象数组 | 新接口先 curl 核对 key 列表 |
| 愿望单撤回与标记完成整条链路无效 | 客户端判 applied，后端只写 confirmed | 按状态机真实取值走一遍，不要只 grep 关键词 |
| zoowy 总说这轮没答上来 | 非深度思考 max_tokens 只有 1200，推理与工具调用共用预算 | 调到 8192 或 32768；先看 ai_calls 再猜网络 |
| zoowy 同样回「这轮没答上来」，ai_calls 报 code 11102 | DEEPSEEK_MODEL 写成了网关上不存在的模型名（如曾用 hy4free） | `curl <AI_BASE_URL>/v1/models` 核对可用模型名，改成网关实际提供的模型；本地开发用免费 deepseek-v4.1-flash |
| 自定义积分清除不掉 | kotlinx 显式空值省略，后端理解为没传 | 清除时传空字符串，不传 null |
| 两个 Android 副本 diff 满屏红 | CRLF 与 LF 混用 | 统一行尾，只保留一份源码 |
| 访客打开聊天提示卡顿或遮罩层叠加 | 手机重复检查登录态并等待动画，桌面浮标可穿过遮罩反复打开提示 | 手机复用页面登录态并即时开合。桌面保持单个提示，遮罩层放在浮标上方 |
| 日程慢拖不动、短块纯横拖无效、拖动提示空白 | 逐帧重设吸附基准、把手覆盖块体、body 下丢失局部色值 | 从按下点累计位移、上下把手分列、提示显式兜底。用 15 分钟块水平拖回空手牌，确认仅一次带原 revision 的 unschedule，拉伸不退回。 |
| 快速连拖时后一次无反应 | 前一次写入未结束，旧版本不能再用 | 保存中提示刷新后再操作，手势回归传 --extra-cycles 15 对两种布局各加 30 次拖动。禁止自动重放 |
| 深夜第二张手牌排不进去 | 日末直接回填最后时段，与已有块相撞 | 两端共享 quickSlot，回查空档，无可用位置时不写入 |
| 移除时间块提示与手牌不符 | 段完成和待办完成被混用 | 按来源类型和 ID 在事务内匹配真实手牌，完成整项时只移除日程。运行 check-main-web-integration.js 覆盖审批后撤销不改校园账 |
| 日程正常写入全报 409 | Web 丢弃 revision 或删除不传版本 | 加载保留所见版本，所有写入带版本；旧标签页刷新，不自动重放 |
| 触屏点日程详情瞬关、按钮视口外 | pointerup 同步开层后的兼容 click 命中新遮罩；已关闭弹层的 rAF 又加 show | 遮罩只接受从自身 pointerdown 开始的点击；close 取消入场帧并检查 closed。无重入等待 400ms 后点完成/删除，覆盖滚动及触屏桌面 |
| 手机小组列表能开但详情未定义 | 两个经典脚本重复声明 ORG_TYPE_LABEL | 详情复用列表脚本常量；实测小组入口并检查 pageerror |
| 连续拖动请求翻倍、409 无提示 | 桌面重复挂载未销毁监听；共享引擎误用 window.UI（手机 UI 为词法常量） | 同容器自动销毁旧实例，切页与重绘取消手势/动画；两端传 onError。用 `python app/scripts/check-schedule-gestures.py --output 本地证据目录` 跑无头 Chrome（需本机 Selenium 与 Chrome，可传 --driver）；每手势一个 PATCH，过期版本只提示并刷新，不重放 |
| 收成撤销恢复跨日重叠 / 误拒兄弟段 | 仅按同日查重，未记录兄弟版本 | 在事务锁内按真实日期分钟查重，记录兄弟 id+revision，新增/修改与容量变化拒绝 |
| adb push 路径被改写 | Git Bash 的 MSYS 路径转换 | 命令前加 MSYS_NO_PATHCONV=1 |

演示账号踩坑：一键登录报「演示账号尚未初始化」，看着像数据没了——根因是口令 12345678 公开，有人登入把「栗子」改名成「小陈」，而 demo-login 按 login_name 查不到；做法是 demo-login 改按固定 id（lizi=1 / abai=2）查找，并在 PATCH /api/me 与 POST /api/login 上禁止演示账号改名和口令登录。

## 16. 交接清单

把项目交给另一个人时，按这份清单走，缺一项都会在关键时刻卡住。

- GitHub 仓库写权限：加到 Collaborators，不要共享账号。
- 服务器 SSH：对方自己生成密钥，只把公钥追加到 authorized_keys，不要传私钥。
- 服务器 .env 里的数据库口令与 DeepSeek Key：私密渠道传递，用完即换。
- DeepSeek 控制台的日上限与预算告警：确认已设置。
- 演示账号与演示数据的重置方式：seed-lizi-abai.js。
- 交接结束后：删掉对方的 authorized_keys 行、移除仓库协作者、轮换 Key 与数据库口令。

## 17. 文档地图

| 文档 | 什么时候看 |
|---|---|
| 脚印项目现状文档 | 需要向别人解释项目、判断进度与风险 |
| 劳务分工台账（飞书 Base） | 看谁做了什么、接下来做什么待办 |
| 需求文档.md | 不确定某条规则原本怎么定 |
| 数据库设计实现文档.md | 加表、改字段、写查询 |
| Agent工作流实现文档.md | 动 zoowy 的工具、白名单、提示词、上下文 |
| 双端差异清单-APK对齐.md | 判断某个差异是缺陷还是已知取舍 |
| 待办计划-AI工作流与双端改造.md | 追溯大目标、画像、日报、通知的设计决策 |
| README.md | 第一次上手，找启动命令与配置 |
| 部署交接清单（不进 git） | 需要真实地址、口令、密钥时 |

仓库根目录的 AGENTS.md（本文件）是给接手者的协作规则 + 静态 how-to：哪类改动该更新哪里、怎么改现状文档与台账、完成的定义。分工是：现状文档写「是什么、到哪了」，台账写「做了什么、接下来做什么」，本文件写「怎么干」。
