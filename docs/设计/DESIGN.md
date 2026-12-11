# Design · 荔程碑

<!-- impeccable:design-record -->

## Visual World

温馨 16-bit 像素风（cozy 16-bit indie game）：羊皮纸地面、草绿与蜂蜜金、像素描边与硬投影，像一台放在深松林桌面上的掌机游戏屏。用户明确指定的方向（卡通风 + 像素风），2026-11-03 落地。

## Mode

Operate（移动端优先的打卡工具；手机 390×844 为主，桌面 1280 居中单列）。

## Typography

- 字体：Fusion Pixel 12px（缝合像素字体，OFL-1.1，自托管于 `public/fonts/`，见 `fonts/OFL.txt`）
  - `FusionPixel`（proportional，正文）与 `FusionPixelMono`（等宽，标题/数字）
  - zh_hans + latin 两个 unicode-range 子集，系统 emoji 字体兜底渲染表情
- 字号只用 12 的整数倍：12（正文/控件）、24（标题/大数）、36（英雄数字），保证像素网格对齐
- 行高 1.9，正文对比 ≥4.5:1

## Palette

| 令牌 | 值 | 用途 |
|---|---|---|
| --bg | #FAF3E3 | 羊皮纸地面（9px 点阵纹理） |
| --bg-2 | #F3E9D2 | 次级面板 |
| --card | #FFFDF6 | 卡片 |
| --ink | #46382B | 正文（深棕） |
| --ink-2 | #6E5C46 | 次级文字 |
| --ink-3 | #8A7A62 | 弱化/装饰 |
| --line / --line-strong | #E9DFC7 / #D8C9A6 | 边框 |
| --outline | #3B2E22 | 像素描边（按钮/面板/激活态） |
| --green / --green-deep | #3F7C37 / #2E6228 | 主色（打卡/激活） |
| --green-soft | #E2EFDA | 主色衬底 |
| --orange / --orange-deep | #E8953C / #8A4E0F | 火焰/连续/今日 |
| --orange-soft | #FBEDD5 | 琥珀衬底 |
| --red / --red-deep | #B44A40 / #93342B | 驳回/危险 |
| --blue | #4E7CB5 | 已完成标签 |
| --gold | #F2B84B | 金币/愿望单余额横幅 |
| 桌面底 | #2E4A2A | 松林深绿桌面背景（≥520px） |

## Materials & Components

- **像素描边 + 硬投影**：卡片 2px 边框 + `0 3px 0` 硬投影；按钮 2px 深棕描边 + `0 4px 0` 下沉投影，按压整体下沉 4px（无圆角，直角世界）
- **像素图标**：自绘 16×16 网格 SVG（`js/icons.js`，`shape-rendering: crispEdges`），整倍数缩放（16/24/32/48px）；统一图标库共 120 枚，手机端与桌面工作台共用唯一来源，规范、清单与 emoji 映射见根目录 `ICONS.md`
- **像素爪印**：CSS box-shadow 4px 网格绘制（登录 logo 88px 绿砖 + 白爪），favicon 同款 16×16 SVG
- **点阵纹理**：页面地面 9px 圆点阵；桌面深绿底 10px 点阵
- **虚线分隔**：列表/表格用 2px dashed 暖棕分隔（代替细实线）
- **状态芯片**：直角 2px 边框小方块（st/徽章/图例）
- **弹层**：3px 深棕描边对话框 + 内高光 bevel，像素横条把手
- **Toast**：深棕直角像素框，按类型着色
- **激活 Tab**：草绿像素滑块（steps(5) 滑动），白图标白字
- **底部 6-Tab 导航**：首页 / 目标 / 愿望单 / 小组 / 我们 / 我的，草绿滑块 `tab-ink` 跟随切换；第一格由「今天」改名为「首页」，承载 Tab 1 像素风紧凑日程表
- **加载态**：三个像素方块 blink（steps(1)）

### Tab 1 · 首页像素风紧凑日程表

- **07:00–24:00 一屏零滚动**：时间轴默认窗口 17h × 32px/h（随首屏余量自适应 30–34px/h），整块日程 544px 高，不需要滚页；刻度每 2 小时一档，末尾强制标出 **24:00** 作为整块下边界
- **只在越界时折叠**：底部 22:00–24:00 夜间折叠条已取消；只有存在 07:00 之前的凌晨块才出现顶部折叠条「▲ 05:00–07:00 共 N 项」
- **380ms Dwell-Zoom 局部放大**：拖拽在时间轴内停留 380ms（期间位移 > 12px 视为路过并重置计时）→ 以指针为中心 ±2h 平滑放大到 112px/h（15′ 刻度 448px），松手回落到紧凑档；块跟随缩放切换 snap 精度，07:00 与 24:00 边界不出现「对齐不了 → 块跳」的死角
- **打牌式手牌与跨区拖拽**：待排入的待办以 `.sch-pool-card` 手牌陈列，Hover 上浮弹出、金边高亮、投影加深（像准备打出）；从手牌拖进时间轴即创建日程块，块本身可拖动改时段、可上下拉伸改时长、可跨日期拖拽，边缘触达自动跟滚；手机端手牌改为底部 sticky 抽屉，不与 tabbar 打架
- **手机日/周视图**：日视图沿用 07:00–24:00 同一套窗口；周视图 7 列（周一–周日）栅格，**左侧竖排时间轴**（`grid-template-columns: 36px 1fr`），纵轴=时间、横轴=星期

### Tab 2 · 像素 RPG 四栏冒险公告板

- **两层架构**：第一层是唯一入口「像素 RPG 总览板」，进入即见；第二层是点区头或「查看全部」后打开的全屏详情子页面，顶部「← 返回总览」
- **四栏分区**：自由委托（金）/ 每日修行（绿）/ 阶段悬赏（橙）/ 长期主线（墨），按 `.qb-col[data-kind]` 用 3px 内嵌顶条着色区分；平板两栏、≥1180px 四栏
- **目标页去重**：总览板与详情层共用同一份数据加载（`_load` 后统一渲染），详情层内刷新只重画当前 pane，不回到总览，避免同一目标在两处重复出现
- **返回键语义**：进入详情时 `pushState`，浏览器返回键回总览而不是退出页面；切换底部 Tab 时重置 pane

## Motion

- 页面进入 0.22s ease-out；卡片 stagger 浮入
- 按压 = 瞬时下沉（60ms linear），像素世界的手感
- 打勾 popIn steps(3) 弹入；Tab 滑块 steps(5)；进度条 steps(10)
- logo 悬浮 2.6s 缓动；`prefers-reduced-motion` 全量降级
- 日程表密度切换：Dwell-Zoom 放大/回落用平滑分段过渡（非 steps），因为它表达的是「视口推近」而不是像素物体位移；手牌 Hover 0.16s `cubic-bezier(.2,.8,.3,1)` 上浮

## Browser Surfaces

- 选区绿色白字；:focus-visible 3px 橙色描边；滚动条绿色方块（scrollbar-color + webkit）
- 输入占位符 #7F6F57（≥4.5:1）

## Verification

- Edge headless（puppeteer-core，390×844 @3x / @1x、1280×900）+ 演示数据（seed-demo）截图：登录、五个 Tab、周/月网格、打卡弹层、格子详情、桌面视图
- 控制台无新错误（登录前 /api/me 401 为既有正常行为）；FusionPixel 4 个字面全部 loaded
- 独立终审（fresh-context reviewer）14 张截图逐张查看 + 源码核对 → disposition=fix，8 条 findings 全部修复并复验：
  1. 图标系统性偏上 → pixPath 增加 bbox 求交平移居中，修复后用 getBBox 数值验证 12 枚图标全部居中
  2. 6 处 12px 文本对比度 <4.5:1 → 实色化（bb-yuan .93、wb-label/yuan #4A3A28、--ink-3 #7D6C56、--blue #35608F、disabled 兑换钮 --ink-2、bonus toast 深字金底）
  3. 网格/卡片可点击项无键盘通道 → goals（格子+目标名）、wish-card、home stage-card 补 role="button" + tabindex + Enter/Space
  4. 风格残留 → 桌面投影改阶梯硬框、cell.todo 光晕改 steps(1) 步进描边、弹层/翻页/浮入改 steps()
  5. 缺失按压态 → seg/type-seg/freq-seg/emoji-pick/avatar-pick/wd-pre 补「下压 2px + 硬影消失」
  6. 输入框焦点环被 outline:none 压掉 → 补 :focus-visible 3px 橙色 outline
  7. us/me/gift 图标误读（气泡/云/瓶子）→ 重绘：us 双人形（头+肩+躯干+脚）、me 加脖子与双臂、gift 双环蝴蝶结
  8. 证据缺口 → 补拍月视图（.month-list 8px 日格）与 FAB/tab 高倍裁剪
- 修正记录：爪印初版读成「比耶」→ 改 4 趾 + 大掌垫；「我的」胸像加脖子
- Tab 1 / Tab 2 落地复验（2026-12 验收通过）：首页 07:00–24:00 一整块在 390×844 与 1280×900 首屏零滚动、末尾 24:00 刻度可见；Dwell-Zoom 停留 380ms 触发、位移 >12px 正确重置；手牌拖入时间轴建块、块跨区拖拽与上下拉伸均生效；手机周视图左侧竖排时间轴 7 列不错位；四栏公告板总览→全屏详情两层切换与浏览器返回键回总览正常
