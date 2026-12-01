# 荔程碑 · 微信小程序

双人共享监督打卡与积分系统的微信小程序端（复用现有 Express + PostgreSQL 后端）。

- appid：`wxab0c395006a0f578`
- 分支：`mini-program`（不推 main，不 push，见仓库 `AGENTS.md`）
- 后端：`http://106.53.188.31:3201`（开发直连，见 `miniprogram/config.js`）

## 开发

1. 用微信开发者工具「导入项目」，目录选本仓库的 `miniprogram/`（含 `project.config.json`）。
2. 详情 → 本地设置 → 勾选「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」。
3. 确保后端可达：`curl http://106.53.188.31:3201/healthz` 返回 `{"ok":true}`。
4. 编译预览 / 真机调试。

## 认证

小程序没有浏览器 cookie 机制：登录/注册接口返回 `token` 与 `expiresAt`，客户端存本地，
后续请求带 `Authorization: Bearer <token>` 头。后端 `middleware.js` 在 cookie 缺省时回退读 Bearer 头。

## 正式上线清单（届时执行，见仓库《云端运维备忘.md》）

1. 域名 ICP 备案（绑定到 `106.53.188.31` 的 CVM）。
2. 服务器上反代 + HTTPS 证书（Caddy/nginx，443 → 127.0.0.1:3201）。
3. 微信公众平台「开发管理 → 开发设置 → 服务器域名」填 `request 合法域名`（`https://域名`）；如需实时推送再加 `socket 合法域名`。
4. 把 `miniprogram/config.js` 的 `BASE_URL` 改为 `https://域名`，去掉「不校验合法域名」勾选。
5. 提审材料：用户隐私保护指引 + 审核测试账号（演示账号 lizi / abai，一键登录）。

## 目录

```
miniprogram/
├── project.config.json
└── miniprogram/
    ├── app.js / app.json / app.wxss / sitemap.json
    ├── config.js          # 后端地址
    ├── utils/api.js       # wx.request 封装（Bearer 头）
    ├── utils/auth.js      # token 持久化
    ├── utils/points.js    # 积分预览公式（仅展示，入账以服务端为准）
    └── pages/
        ├── login/         # 登录 / 注册
        ├── home/          # 今日待办（M2）
        ├── checkin/       # 打卡（M2）
        ├── goals/         # 目标（M2）
        ├── goal-detail/   # 目标详情（M2）
        ├── stage/         # 阶段目标验收（M3）
        ├── wish/          # 愿望单（M3）
        ├── partner/       # 搭档（M4）
        ├── notices/       # 通知（M4）
        └── me/            # 我的（M4）
```
