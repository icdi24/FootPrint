# 客户端能力对齐工作单

基线：b208544095bae3e708ab28cf9a5bbd09e71300f7。初始实现仅修改 miniprogram 与 android；复核修复同步更新 reports 与小程序测试脚本。不发布、不连接生产数据。

| 网页入口 | 复用接口 | 小程序文件 | Android 文件 |
| --- | --- | --- | --- |
| 首页日程、手牌、果园、双击完成/撤销 | GET /schedule；POST /schedule/blocks；PATCH /schedule/blocks/:id；POST /schedule/harvest/{complete,return,undo} | pages/schedule、utils/schedule | net/ParityModels、ui/ParityScreen |
| 自由委托、大目标待办 | /todos、/biggoals | pages/tasks | ui/ParityScreen，已有 BigGoals |
| 每日修行、阶段悬赏 | /goals、/verifications | 已有 goals、goal-detail、stage | 已有 GoalsScreen |
| 荔行、小组 | /pair、/wish、/groups | pages/lixing、groups；已有 partner、wish | 已有 LixingScreen、GroupsScreen |
| 我的、成就历程 | /me、/stats、/ledger、/me/journey | pages/me、journey | 已有 MeScreen；ui/ParityScreen |
| 站内提醒 | /schedule/reminders | pages/reminders | ui/ParityScreen |

接口前缀均为 /api。日程响应为 camelCase，请求为 snake_case。完成时间块只记录收成，不等于目标打卡/阶段验收，不增加积分；撤销使用完成回执 undoToken。历程响应为 today/days，不存在 summary/trips。提醒属于站内数据，不代表系统推送权限。

## 阶段验证记录（2026-12-19）

- `node miniprogram/tests/regression.js`：PASS（登录/登出、会话恢复、stage goalId 三态、目标状态绑定、占位配置）。
- `node miniprogram/tests/harvest-undo.js`：PASS（果园完成/退回后同会话撤销上一步、保留原完成双击撤销、重复提交/旧回包/跨账号/409/登出切号防护、回执仅内存不持久化；合成数据离线，无网络/库/真实账号）。
- `node --check` 全部 miniprogram 页面与 utils：通过。
- miniprogram/tests/parity-contract.js：已对隔离后端（复核：127.0.0.1:34578 + PostgreSQL 55433/footprint_harvest_v4）实跑通过，PASS 31 项（含退回池 returnedInPool 保留与状态映射扩展探测；日志 reports/parity-contract-run.log）。
- Android :app:compileDebugKotlin / compileDebugUnitTestKotlin / assembleDebug：复核重跑 BUILD SUCCESSFUL（缓存命中 45s，APK 16,294,604 bytes）；单测 ParityRegressionRunner 14 项全过、exit 0（reports/android-parity-unit-test.log）。本仓库路径含中文（脚印），Kotlin daemon 会把 \\u811A 当作路径分隔导致源文件「不存在」；已用 -Pkotlin.compiler.execution.strategy=in-process 规避，复现步骤见 reports/android-parity-unit-test-HOWTO.md（GRADLE_USER_HOME 使用 ASCII 占位路径）。
- 编码事故修复：app.json 在前一轮被写坏（标题变「脚印」、tabBar 文案乱码）；本轮已按 UTF-8 修复，tabBar 为 日程/目标/荔行/我的，全局标题保持「荔程碑」。
