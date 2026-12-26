# Docker 候选预检和隔离回读

本目录只验证候选。未合入、未获批或没有 Docker 引擎时，最终镜像一律 INCOMPLETE。脚本不发布、不切换维护状态、不启动数据库。要求 Node ≥22.13、Git、tar。以下命令从仓库根目录运行。

## 1. 固定输入

```powershell
$sha = git rev-parse HEAD
# 人工对照待验的完整 SHA 后再继续
$report = node tools/image/prepare.js $sha | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '预检失败' }
$report
node --test tools/image/image.test.js
```

- 每次预检在独立临时目录生成 `context.tar`、解包目录 `context/` 和外置 `manifest.json`。只取提交中的 Dockerfile、.dockerignore、两份 npm 清单、app/src、app/scripts 和 public。工作区改动不会进包。Windows 上显式指定 Git 的 LF 导出并逐一核对原始 blob，防止 JSON 等 text 文件被转成 CRLF。清单按路径记录字节数和 SHA-256，另存归档和全文件清单的 SHA-256。
- PowerShell 和 Git Bash 均可使用默认 PATH。Git Bash 下运行 `node tools/image/prepare.js "$(git rev-parse HEAD)"` 和 `node --test tools/image/image.test.js`。预检、镜像验证和测试共用解包逻辑，在临时目录内用相对路径解包，避免 GNU tar 将 Windows 盘符当作远程主机。
- 预检检查锁文件元数据、依赖来源和完整性字段。要在宿主验证 npm ci，先将归档另解包到全新目录，在副本的 app 中用空白 npm 配置和独立缓存执行 `npm ci --offline --omit=dev --ignore-scripts --no-audit --no-fund --cache <已预热的独立缓存目录>`。冷缓存缺少锁定包时会报 `ENOTCACHED`，离线安装记 INCOMPLETE。不得在构建目录内安装。若新增安装脚本或文件类型，先评审 Dockerfile、.dockerignore 与预检范围。
- 可在该副本的 app 内设置 `$env:CUTOVER_PG_BIN='D:/pg17/bin'`，运行 `node scripts/check-release-rehearsal.js`。它自行创建回环 PG17、合成旧库与测试控制目录。比对 report.json 的 files 与清单中 public/ 下的 15 项，确认集群停机。只保留脱敏报告，禁止打包日志、数据库和备份。

## 2. 本机 Linux 容器候选

只在已获准的本机隔离引擎中使用。Windows 固定 Docker Desktop Linux 命名管道，Linux 固定 /var/run/docker.sock。没有对应引擎就停止，不启动服务或切换远端。构建前分别核对以下条件。

- 默认 node:22-alpine 会漂移。固定平台和已审基础镜像摘要，确认本机构建器已有对应基础镜像，且可复用与基础镜像、平台、两份 npm 清单和 Dockerfile 安装命令匹配的 `RUN npm ci` 构建缓存层。宿主 npm 缓存不会进入精简上下文，当前 Dockerfile 也没有挂载它。即使宿主离线安装通过，构建器冷缓存时仍会重新执行安装，无法在断网环境中下载缺失依赖。缺少基础镜像或匹配层时停止并记 INCOMPLETE。
- `--network=none` 仅限制构建步骤中 RUN 的网络。`--pull=false` 不保证构建器离线解析基础镜像。构建器和守护进程必须都在本机且已隔绝外网，不能为补缓存开放网络。

```powershell
# Windows 示例，$base 为已审的 node:22-alpine@sha256:…，仅使用本机默认构建器
if ($base -notmatch '^node:22-alpine@sha256:[a-f0-9]{64}$') { throw '缺少基础镜像摘要' }
$iid = Join-Path $report.dir 'image.id'
docker --host npipe:////./pipe/dockerDesktopLinuxEngine build --builder default --platform linux/amd64 --pull=false --network=none --build-arg "NODE_IMAGE=$base" --label "org.opencontainers.image.revision=$sha" --iidfile $iid (Join-Path $report.dir 'context')
if ($LASTEXITCODE -ne 0) { throw '构建失败' }
$image = Get-Content $iid
node tools/image/verify.js $sha $image
```

构建前确认 context 未被改动。记录平台、基础镜像摘要、本地镜像 ID 和已有的仓库摘要。镜像 ID 与仓库摘要分开记录。verify 重新从 Git 生成预期清单，核对 revision，按完整镜像 ID 启动无网、只读、自动清理的 Node 探针，校验源码、静态文件、锁定依赖版本与数据目录。容器内容验证不代表镜像层逐字节可重现。候选有意排除 APK，包括历史流程手工放入 public 的安装包，依赖该下载的发布需单独评审。

## 3. 隔离实例验收清单

- [ ] 按[发布回滚流程](../../docs/部署运维/主线Web整合来源与发布回滚流程.md)使用全新 PG17 合成库、私有内部网络和独占的 /app/data、/app/control 持久卷。无业务挂载、无外网、无正式凭据。控制端只在容器回环可见，临时令牌至少 32 字符。启动候选实例时单独加 `--label "footprint.rehearsal=$sha"`，只对该实例传完整容器 ID。
- [ ] 验证缺维护文件 503、缺 todos.activity_id 且迁移标志仍为 1 时拒绝服务。保留 HOLD 副本。正常实例通过控制面 drain 到 QUIESCENT，tasks 和 unknown 为空、pools 为 0 后才停机。重建容器确认控制状态持久化。遇 HOLD 停止，禁止改标记、删锁或强杀。
- [ ] 对独立合成源库做 pg_dump -Fc，校验 SHA-256，在另一隔离库恢复并按流程连续执行两次离线迁移。确认旧账号登录、日程和学院接口 200。
- [ ] 对健康实例运行 `node tools/image/verify.js $sha $image $container`。脚本核对实例镜像、运行状态和演练标签，在容器内只读回环 3000。保存输出目录的 verification.json，核对 healthz、四入口备案链接、双端图片队列引用、15 文件的 200、SHA-256、缓存头、ETag 与条件请求 304。失败时保留脱敏错误，缺实例参数时 HTTP 为 INCOMPLETE。
- [ ] 单独实测日程冲突、收撤、图片丢响应同键重试、审核员读图、重复打卡 409、审核入账与撤销不改校园账。另用回退副本验证屏障拒绝旧启动与旧写者，重升级保留数据。最终排空并清理自建服务。合入获批 main 后锁定其完整 SHA，重新执行全部步骤。
