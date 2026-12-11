# agent.md · 协作与文档规则

> 这份文件是给**接手这个项目的人、以及在这个仓库里动手的 AI Agent** 的协作规则。
> 它不介绍产品是什么（看《脚印项目现状文档》），也不教怎么起服务（看工作文档与 README）。
> 它只回答一件事：**改动发生时，该同步哪份文档、怎么同步、什么算"做完了"。**
>
> 三份"会被人看"的文档分工：
>
> - 仓库 `docs/` —— 细节底账，跟着代码走，进 git（见 `docs/README.md` 索引）。
> - 飞书《脚印项目现状文档》 —— 对外名片：**是什么、到哪了、有什么风险**（评测/老师/接手者看）。
> - 飞书《工作文档 · 脚印 FootPrint》 —— 操作手册：**怎么干、接下来干什么**（动手的人看）。
> - 本文件 `agent.md` —— 协作交规：**改东西时同步哪份文档**。

---

## 0. 仓库与身份

| 项 | 值 |
|-|-|
| 仓库 | `github.com/icdi24/FootPrint`（公开仓库） |
| 主分支 | `main` |
| 提交身份 | `216145758+icdi24@users.noreply.github.com` |
| 提交钩子 | 本机 `.git/hooks/pre-commit` 拦截空邮箱与 `@local` 邮箱（钩子不在仓库里，换机器要重装） |

- 真实 IP、口令、密钥、数据库连接串**一律不进 git**；含这些内容的交接文件已在 `.gitignore` 里。
- 仓库公开，历史里出现过的密钥应按"已泄露"处理并轮换。

---

## 1. 文档同步铁律（最重要）

**改代码 = 改文档，同一个提交完成。** 文档与代码不一致时以代码为准，但必须当场把文档改对。

| 你改了什么 | 必须同步的文档 | 校验（不过就非零退出） |
|-|-|-|
| 数据库表结构（`app/src/db.js` 的 CREATE/ALTER、字段、索引、触发器） | `docs/技术方案/数据库设计实现文档.md` | `cd app && npm run check:schema-doc` |
| agent 工具注册表 / 白名单 / 提示词 / 输出 schema / loop 参数 / 触发点 / 定时任务 / 配置项 | `docs/技术方案/Agent工作流实现文档.md`，并在其 **§12 追加一行变更记录** | `node app/scripts/check-agent-doc.js` |
| Web 与 Android 的双端行为差异 | `docs/技术方案/双端差异清单-APK对齐.md` | （人工核对） |
| 产品规则（积分公式、频率、验收、愿望单、可见性等） | `docs/产品需求/需求文档.md` | （人工核对） |
| 部署步骤 / 端口 / 备份 / 回滚 | `docs/部署运维/` 下的部署计划与运维备忘 | （人工核对） |

> 触发清单与最小动作的完整版见《Agent工作流实现文档.md》§0。

---

## 2. 改完代码还要刷新两份飞书文档

仓库 docs 是细则，飞书上两份是**给人看的快照**。代码改动完成后，顺手把飞书文档里会漂移的部分刷新，别让它停在旧状态：

- **现状文档**会漂移的地方：
  - 量化现状（提交数、代码行数、表数、接口组数、图标数、客户端数）
  - 开发时间线（新增里程碑）
  - 线上运行状态
  - "已经做完的 / 还没做完的"
  - 已知问题与风险
  - 下一步计划
- **工作文档**会漂移的地方：
  - "一页纸现状"表
  - 仓库信息 / 模块关键文件
  - 命令速查（新增脚本或改了命令）
  - 在办与待办（未提交改动、待办清单、明确暂缓）
  - 部署与回滚、踩坑清单

**只在事实真的变了才改**；纯文字修饰不算。改之前先读当前正文，保留原有结构与风格，只动变化的部分。

### 2.1 怎么改飞书文档（工具约定）

飞书文档用 `lark-cli`（已登录本人身份）操作，**永远带 `--as user`**，不要用 bot 身份写：

```bash
# 读整篇（markdown）
lark-cli docs +fetch --doc "<URL 或 docx token>" --as user --doc-format markdown --scope full
# 看大纲定位
lark-cli docs +fetch --doc "<URL>" --as user --doc-format markdown --scope outline
# 局部替换一段文字（最常用，改数字/换句子）
lark-cli docs +update --doc "<URL>" --as user --command str_replace \
  --pattern "86 次提交" --content "88 次提交"
# 换/改一整块（表格、段落，多行内容用 @file），先用 --detail with-ids 取 block-id
lark-cli docs +fetch  --doc "<URL>" --as user --detail with-ids --scope range --start-block-id <id>
lark-cli docs +update --doc "<URL>" --as user --command block_replace \
  --block-id <id> --content @new-block.md --doc-format markdown
```
> 局部优先用 `str_replace`；动整块用 `block_replace`；`overwrite` 会整篇替换、丢弃无关富文本，**慎用**。改完回读核对。

- 两份文档：
  - 现状文档：`https://fcnz9anynte8.feishu.cn/docx/JRPzdWsGEojX12x3ju0c1ZkVnjf`
  - 工作文档：`https://fcnz9anynte8.feishu.cn/docx/OKN0dtjANowZfvxA6cIcUO4qnrU`
- 改前先 `+fetch` 读正文，改后回读一遍核对没把别的段落弄坏。
- 飞书文档含图片附件（现状文档有 3 张），不要误删。

---

## 3. 改动流程（合并前自检）

1. 从 `main` 开分支，名字带模块或人名，如 `fix/wish-delete`。
2. 小步提交，一个提交只做一件事；信息用 `type(scope): 中文摘要`。
3. 本地自测：`node --check` 改动的 JS；跑相关校验脚本（见第 1 节表格）。
4. 合并回 `main` 前先 `fetch` 并 `rebase`，避免覆盖别人的提交。
5. 合并后按工作文档 §8《部署与回滚》部署与验证。
6. 刷新两份飞书文档（见第 2 节）。

冲突高发区（动前先在群里说一声）：`public/web/app.js`、`public/js/pages/goals.js`、`public/js/pages/me.js`、Android 的 `Api.kt`。

---

## 4. 四条产品红线（改任何东西前先对一遍）

1. 不新增手工加分入口；积分只来自打卡、验收与里程碑。
2. 不绕过对方验收与驳回；小目标不能自评通过。
3. 兑换必须先锁分再实扣；撤回窗口只有 2 小时。
4. AI 工具不注册验收、删除目标、改积分、改口令，也读不到对方数据。

任何改动让其中一条不再成立，先停下来讨论，不要直接合并。

---

## 5. 不要做的事

- 不要物理删除业务数据；一律软删除或冲销。
- 不要在客户端算最终积分；入账以服务端为准。
- 不要给 AI 增加写账、验收、删除的权限。
- 不要为一个功能引入构建链或新依赖；服务端目前零新增依赖。
- 不要同时维护两份 Android 源码；只从 `android/` 构建。
- 不要提交 `.env`、真实 IP、密钥、`apk`、`node_modules`、`data/`、`runtime/`、`sites/`、`archive/`。

---

## 6. "做完了"的定义（四层验收，全过才算）

| 层 | 判据 | 怎么验 |
|-|-|-|
| 代码 | 语法与编译通过 | `node --check` 改动的 JS；`cd android && ./gradlew :app:compileDebugKotlin` |
| 契约 | 返回字段与客户端 DTO 对齐 | 新接口先 `curl` 一遍核对 key 列表 |
| 运行 | 页面能渲染、无崩溃 | 手机与桌面各过一遍；Android 装真机包逐栏截图 |
| 数据 | 余额等式成立、真实数据没写坏 | `SUM(delta)` 等于最后一条 `balance_after`；改动前后对比关键账号 |

验收标准要写成**可执行判据**，不写形容词。只认编译绿、截图、数据一致三样证据——"打算做"不等于"已经做"。

---

## 7. 常用校验命令速查

```bash
cd app && npm start                 # 启动服务
cd app && npm run check:schema-doc  # 库表与数据库文档一致性
node app/scripts/check-agent-doc.js # Agent 文档一致性
cd app && npm run check:flow-v2     # 工作流离线回归
node app/scripts/verify-smoke.js http://localhost:3001   # 验收接口冒烟（只打测试库）
```

完整命令表见《工作文档 · 脚印 FootPrint》§4《命令速查》与 README。

---

## 8. 文档地图（去哪找什么）

| 想知道 | 看 |
|-|-|
| 产品规则原本怎么定 | `docs/产品需求/需求文档.md` |
| 表、字段、触发器、迁移 | `docs/技术方案/数据库设计实现文档.md` |
| zoowy 的工具、白名单、提示词、边界 | `docs/技术方案/Agent工作流实现文档.md` |
| 某处 Web/Android 不一致是缺陷还是取舍 | `docs/技术方案/双端差异清单-APK对齐.md` |
| 大目标/画像/日报/通知的早期决策 | `docs/技术方案/待办计划-AI工作流与双端改造.md` |
| 设计系统、图标、产品定位 | `docs/设计/` |
| 部署、运维、备份、回滚 | `docs/部署运维/` + 工作文档 §8 |
| 第一次上手跑起来 | `README.md` |
| 对外讲项目、判断进度与风险 | 飞书《脚印项目现状文档》 |
| 动手前看怎么干、接下来做什么 | 飞书《工作文档 · 脚印 FootPrint》 |
| 改东西该同步哪份文档 | **本文件 agent.md** |
