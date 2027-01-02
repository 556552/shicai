# 生产部署接手手册

本文是本项目生产部署的统一入口，面向首次接手的维护人员和自动化 Agent。执行发布前必须完整阅读本文；深入排障、首次建机和灾难恢复再参考 [`docs/manual-deployment.md`](docs/manual-deployment.md)。

## 1. 生产目标

| 项目 | 当前值 |
| --- | --- |
| Git 仓库 | `https://github.com/556552/shicai.git` |
| 发布分支 | `main` |
| 公网域名 | `https://shicai.tech` |
| 服务器 | 私有运行手册中的 `CLOUD_HOST`，不要把公网地址写入仓库 |
| SSH 用户 | 私有运行手册中的 `CLOUD_USER`，使用独立部署账号 |
| 服务器架构 | `linux/amd64`（`x86_64`） |
| 应用目录 | `/opt/random-token-studio/app` |
| 备份目录 | `/opt/random-token-studio/backups` |
| Compose 项目名 | `app` |
| 应用镜像仓库名 | `app_app` |
| 健康接口 | `https://shicai.tech/api/health` |

生产入口配置保存在服务器的 `/opt/random-token-studio/app/.env`。当前域名与备案相关配置为：

```dotenv
SITE_ADDRESS='shicai.tech, www.shicai.tech'
VITE_ICP_RECORD_NUMBER='京ICP备2026040832号-1'
VITE_ICP_RECORD_URL='https://beian.miit.gov.cn/'
VITE_POLICE_RECORD_NUMBER='京公网安备11011402056521号'
VITE_POLICE_RECORD_CODE='11011402056521'
VITE_POLICE_RECORD_URL='https://beian.mps.gov.cn/#/query/webSearch?code=11011402056521'
```

这些值是部署配置，不得写死到通用业务代码。`SITE_ADDRESS` 需要同时包含 apex 与 `www`，Caddy 才会为两个主机名签证书。语义模型下载失败时可在 `.env` 设置 `SEARCH_MODEL_REMOTE_HOST` 指向可访问的模型仓库，或设 `SEARCH_EMBEDDING_PROVIDER=disabled` 后重启。服务器现有 `.env` 会在发布时自动复制到 staging，正常重新部署不需要重新填写。

## 2. 不可违反的发布约束

1. 只发布已提交且已推送到远程 `main` 的干净 Git 提交。
2. 默认在维护机本地构建 `linux/amd64` 镜像，服务器只执行 `docker load`、迁移和容器切换。
3. 不在低配生产服务器运行 npm 构建；远端构建只用于经过明确批准的应急场景。
4. 正常部署设置 `BACKUP_BEFORE_DEPLOY=0`，不按部署次数创建完整备份。
5. 完整备份由服务器定时任务负责：每天 `03:30` 检查，距离最近成功备份满 14 天才执行，成功后只保留最近 1 份。
6. 保留最近 2 个代码回滚点，以及当前镜像和最近 2 个可回滚应用镜像。
7. 不删除或覆盖生产 `.env`、`server-data/`、MySQL volume、`backups/`、Caddy volumes。
8. 不执行 `docker compose down -v`、`docker volume prune` 或 `docker system prune --volumes`。
9. SSH 必须校验主机指纹，不使用 `StrictHostKeyChecking=no`。
10. 部署失败时优先保留现场；标准脚本默认会自动恢复切换前版本。
11. 生产只采用 MySQL 8。新查询按 MySQL 写；SQLite 内存单测不能当生产 SQL 依据。`npm run build` 会跑 `check:mysql-sql`。

## 3. 凭据交接

密码和私钥不得提交到 Git、写入本文、粘贴到 Issue/MR、终端日志或聊天记录。Git 历史中的秘密即使后续删除也仍可恢复。

| 凭据 | 安全位置或交接方式 | 用途 |
| --- | --- | --- |
| SSH 私钥 | 当前维护机通常为 `~/.ssh/random-token-studio-cloud`；其他机器由管理员单独授权 | 登录和上传镜像 |
| SSH 主机指纹 | 维护机 `~/.ssh/known_hosts`，首次接手时通过阿里云控制台或现任管理员核对 | 防止连接到伪造服务器 |
| MySQL root 密码 | 服务器 `/opt/random-token-studio/app/.env` 的 `MYSQL_ROOT_PASSWORD` | 数据库初始化、备份和恢复 |
| Web 访问密码 | 同一 `.env` 的 `MOBILE_ACCESS_PASSWORD` | 浏览器访问验证 |
| 应用数据库密码 | 默认自动生成于服务器 `server-data/mysql-app-password`，权限 `0600` | 应用最小权限数据库账号 |

新维护机接手时，由现任管理员通过组织密码管理器或一次性加密通道交付 SSH 私钥；更推荐给新维护人员生成独立密钥，并把公钥加入服务器 `authorized_keys`。不要在维护人员之间复制同一私钥。

准备本地私钥：

```bash
export CLOUD_SSH_KEY="$HOME/.ssh/random-token-studio-cloud"
test -s "$CLOUD_SSH_KEY"
chmod 600 "$CLOUD_SSH_KEY"
```

确认 known_hosts 中已有经过可信渠道核对的服务器公钥：

```bash
ssh-keygen -F "$CLOUD_HOST"
```

没有匹配项时，可用 `ssh-keyscan` 获取候选公钥，但必须先通过阿里云控制台或现任管理员核对指纹，再追加到 `~/.ssh/known_hosts`。不能把未经核对的扫描结果直接视为可信。

验证 SSH 和服务器端凭据文件存在，但不要输出凭据内容：

```bash
ssh -i "$CLOUD_SSH_KEY" \
  -o IdentitiesOnly=yes \
  -o BatchMode=yes \
  "$CLOUD_USER@$CLOUD_HOST" \
  'test -s /opt/random-token-studio/app/.env && stat -c "%a %U:%G %n" /opt/random-token-studio/app/.env && docker version --format "{{.Server.Version}}" && docker compose version'
```

预期 `.env` 权限为 `600`。另一台机器没有私钥或服务器授权时，任何 Agent 都无法安全完成部署；应先完成授权，不能绕过 SSH 验证。

## 4. 维护机要求

- Git 可访问远程仓库。
- Node.js 满足 `package.json` 的 `engines` 要求。
- Docker Desktop 或 Docker Engine 已启动，并支持构建 `linux/amd64`。
- SSH、tar、gzip 可用。
- 有足够空间保存本地构建层和发布镜像。
- 使用 Docker Compose v2；生产服务器不再依赖 `docker-compose 1.29.2`。

快速检查：

```bash
node --version
npm --version
docker version
docker compose version
ssh -V
```

## 5. 发布前代码检查

进入仓库后先检查现场。若有不属于本次发布的未提交改动，停止发布并联系改动所有者；不要用 `git reset --hard`、`git checkout --` 或清理命令破坏他人工作。

```bash
git branch --show-current
git status --short
git fetch origin main
git rev-parse HEAD
git rev-parse origin/main
```

正常发布要求：

- 当前分支为 `main`。
- `git status --short` 没有输出。
- `HEAD` 与准备发布的 `origin/main` 完整 SHA 一致。

发布脚本会在构建前直接查询远端分支并核对当前分支和 SHA；其他产品部署可通过 `DEPLOY_REMOTE` / `DEPLOY_BRANCH` 配置来源，默认 `origin` / `main`，不能跳过已推送检查。

工作区干净但本地落后时：

```bash
git pull --ff-only origin main
```

如果本次包含代码修改，先按 `AGENTS.md` 做轻量预编译、相关测试和本地运行验证，再提交并推送。提交信息必须包含实现内容、验证结果和 MR 说明。不要为了部署创建临时提交，也不要部署未推送提交。

```bash
npx tsc -b --noEmit
# 再运行与改动直接相关的测试或检查
git diff --check
git add <本次改动文件>
git commit -m "<类型(范围): 摘要>" -m "实现内容：...\n\n验证：...\n\nMR 说明：..."
git push origin main
```

只改部署文档或运维配置时运行：

```bash
npm run validate:ops
```

**开始 `npm run deploy:cloud` 之前，必须先完成本机生产编译。** 发布脚本固定先跑 `npm run deploy:preflight`（即 `npm run build`）：样式预算、Worker 外壳、产物体积、`tsc` 和 Vite 失败都会停在这里，不会再去打镜像或上传。预检不接受环境变量跳过或替换。

```bash
npm run deploy:preflight
```

预检通过后，发布脚本才会在本地 Docker 中按目标架构构建不可变镜像，并核对镜像中的 release SHA；无需在低配服务器重复构建。

## 6. 标准部署命令

以下命令必须从仓库根目录执行。`CLOUD_SSH_KEY` 必须是当前维护机上的绝对路径。

```bash
export CLOUD_HOST=<服务器地址>
export CLOUD_USER=<部署用户>
export CLOUD_SSH_KEY="$HOME/.ssh/random-token-studio-cloud"
export CLOUD_STRICT_HOST_KEY_CHECKING=yes
export BACKUP_BEFORE_DEPLOY=0
export DEPLOY_BUILD_MODE=local
export LOCAL_IMAGE_PLATFORM=linux/amd64
export ROLLBACK_IMAGE_KEEP=2
export NPM_REGISTRY=https://registry.npmjs.org

npm run deploy:cloud
```

不要在本地 shell 中遗留无意的 `VITE_*`、`NODE_IMAGE` 或 `NPM_REGISTRY` 覆盖值。发布脚本会从生产服务器 `.env` 读取备案等构建参数，本地同名环境变量会覆盖服务器值。发布前可检查：

```bash
env | grep -E '^(VITE_|NODE_IMAGE=|NPM_REGISTRY=|NODE_BUILD_MAX_OLD_SPACE_SIZE=)'
```

标准脚本会依次完成：

1. 拒绝脏工作区，解析目标 Git SHA。
2. 本机跑完整生产编译（`npm run build`）。失败即停止，不创建 staging、不打镜像。
3. 在服务器创建 `deploy-<release-id>` staging 并复制现有生产 `.env`。
4. 用 `git archive` 生成不含本地未提交文件的提交快照。
5. 在维护机按 `linux/amd64` 构建不可变 `app_app:sha-<完整SHA>` 镜像。
6. 校验镜像标签 `org.opencontainers.image.revision` 与提交 SHA 一致。
7. 通过 SSH 压缩传输镜像，服务器执行 `docker load`。
8. 保存切换前代码回滚点，不触碰 MySQL 和 `server-data/`。
9. 启动数据库初始化容器，执行必要迁移并重建 app。
10. 检查 app 健康接口返回目标 SHA。
11. 校验 Caddy 配置并重启 Caddy。
12. 写入 `/opt/random-token-studio/release-history.log`，清理 dangling images。

镜像上传受维护机上行带宽影响，数分钟无输出并不代表失败。只要部署进程仍在运行且没有错误，就继续等待；不要并发启动第二次部署。

### 可选 Mac 助手下载

需要网页提供“下载已配置助手”时，先在 Mac 构建并公证对应网站的通用包：

```bash
bash scripts/build-clipboard-helper.sh --server-url '<完整 HTTPS 服务地址>' \
  --output build/clipboard-helper-published \
  --sign 'Developer ID Application: <组织> (<TEAMID>)' \
  --notary-profile '<本机钥匙串公证配置>'
```

部署脚本默认读取 `build/clipboard-helper-published`；也可设置 `CLIPBOARD_HELPER_PACKAGE_DIR` 指向已验证发布目录。包只预填公开地址，不包含配对码或网站密码；下载后的配对和开启采集仍由用户操作。运行时 `CLIPBOARD_HELPER_SERVER_URL` 默认沿用 `PUBLIC_ORIGIN`，可配置完整路径前缀。默认不公开发布未公证包；开发验收需显式设置 `CLIPBOARD_HELPER_ALLOW_DEVELOPMENT=1`，网页会标注开发状态。

维护机需要 Python 3；正式包暂存验证必须在 Mac 运行，以核对 Developer ID 签名、公证票据及 Gatekeeper。暂存脚本不执行包内程序，限制 ZIP 展开容量、条数与成员读取，检查全部路径、类型和 CRC，再核对 Info.plist 的预填地址、版本、最低系统版本及实际 Mach-O 通用架构。安装包与其白名单清单经流式摘要校验后，以整目录提交到新建或空的暂存目录，再进入镜像的独立目录；任何校验失败不留下部分发布。安装包/配置摘要参与镜像标签，防止同一提交在不同网站复用错误配置的助手。发布前同时核对维护机要求的地址与远端实际运行配置，镜像构建、复用和加载均验证源码及助手摘要。正常代码回滚同时回滚助手下载版本；不改生产数据卷。

首次未发布助手且维护机没有包时可照常发布网页；线上已有助手时，维护机缺包会停止发布，获取运维锁后再次确认。日常网页更新需同时提供原有或新的有效包；明确下线下载时设置 `CLIPBOARD_HELPER_REMOVE_DOWNLOAD=1`，此设置不能与显式发布包目录并用。显式指定错误包始终停止发布。发布后还应在已登录网页核对下载包地址、版本、取消后重新下载及安装后的默认服务地址。

## 7. 发布后必须验证

先确认公网 HTTPS、HTTP 跳转和健康接口：

```bash
curl -fsSI --max-time 20 https://shicai.tech/ | sed -n '1,12p'
curl -fsS --max-time 20 https://shicai.tech/api/health
curl -fsS --max-time 20 https://shicai.tech/build-info.json
curl -sSI --max-time 20 http://shicai.tech/ | sed -n '1,8p'
```

预期结果：

- HTTPS 首页为 `HTTP 200`。
- HTTP 返回 `308` 并跳转到 `https://shicai.tech/`。
- 健康 JSON 的 `ok` 为 `true`。
- `build-info.json` 的 `revision` 与本地 `git rev-parse HEAD` 完全一致。
- 登录后读取 `/api/ops_status`：`version.release.sha` 与目标 SHA 相同，`database.ok`、`migration.ok`、`disk.ok` 为 `true`。
- 登录后的 `migration.currentVersion` 与 `migration.latestVersion` 相同。

匿名 `/api/health` 只公开 `ok`、服务名和时间，不再公开 SHA、数据库或备份详情。部署与回滚脚本兼容旧响应；新响应通过容器的 `APP_RELEASE_SHA` 与 `dist/build-info.json` 双重核对版本，不能仅凭 `ok=true` 放行，也不要为兼容旧脚本重新公开运维详情。

再检查服务器容器和启动日志：

```bash
ssh -i "$CLOUD_SSH_KEY" -o IdentitiesOnly=yes -o BatchMode=yes "$CLOUD_USER@$CLOUD_HOST" '
  cd /opt/random-token-studio/app
  cat .release.env
  docker compose -p app ps
  docker compose -p app logs --since=10m --tail=200 app db-init caddy
'
```

`app`、`db` 应为 healthy，Caddy 应为 running。日志中不得存在迁移失败、数据库认证失败、端口占用、配置越界或持续重启。最后用浏览器打开 `https://shicai.tech`，确认不是空白页，并完成一次访问密码验证和核心页面加载。

## 8. 回滚

标准部署切换失败时会自动恢复切换前代码。部署已经成功但业务验收失败时，从仓库根目录执行最近版本回滚：

```bash
export CLOUD_HOST=<服务器地址>
export CLOUD_USER=<部署用户>
export CLOUD_SSH_KEY="$HOME/.ssh/random-token-studio-cloud"
export CLOUD_STRICT_HOST_KEY_CHECKING=yes

npm run rollback:cloud
```

指定回滚点前先列出目录并检查其 `.release.env`：

```bash
ssh -i "$CLOUD_SSH_KEY" "$CLOUD_USER@$CLOUD_HOST" \
  'find /opt/random-token-studio -maxdepth 1 -type d -name "app.prev-*" -printf "%f\n" | sort -r'
```

```bash
ROLLBACK_RELEASE=app.prev-<release-id> npm run rollback:cloud
```

代码回滚不会恢复 MySQL 业务数据。第 93 号迁移会重建两处素材全文索引，请在维护窗口内暂停写入并预留磁盘和建索引时间。回退至 91 或 92 时，新脚本先核对目标镜像和数据库清单，仅撤销目标之后已知的 92、93 号迁移登记，保留汇总表、索引和触发器。若新版本执行了不向后兼容的迁移，先停止写入并按照 `docs/manual-deployment.md` 完成备份恢复预检，不能直接反复切换代码。

## 9. 备份策略

部署、回滚和备份的运维锁默认位于应用目录的父目录 `.ops.lock`，发布同步不会覆盖该文件。需要自定义时，在部署 `.env` 配置同一个 `OPS_LOCK_FILE`，且放在 `APP_DIR` 之外；显式环境变量可覆盖，但各入口必须保持一致。新版入口同时持有应用内旧锁，并在同步时保留其 inode，兼容回滚后仍使用旧锁的备份任务；已有旧版操作占锁时会拒绝启动。发布和回滚须始终使用新版维护机脚本，旧发布脚本会删除旧锁，不能与新版入口并行运行。

当前服务器 cron 策略为：

```text
30 3 * * *          每天 03:30 检查
BACKUP_INTERVAL_DAYS=14
OPS_BACKUP_GRACE_HOURS=24
BACKUP_KEEP_COUNT=1
RETENTION_DAYS=14
RECYCLE_BIN_RETENTION_DAYS=14
```

也就是 cron 每天运行，但只有距离最近成功完整备份满 14 天时才创建新备份；新备份成功并校验后清理旧备份，只保留最近 1 份。正常部署设置 `BACKUP_BEFORE_DEPLOY=0`，不要部署一次备份一次。

将 `BACKUP_INTERVAL_DAYS` 配置在生产 `.env`，cron 安装器和应用容器共用该值；未在安装命令中显式覆盖时，cron 每次运行读取最新 `.env`；调整周期后只需重启应用同步告警阈值。显式安装参数会固定为覆盖值，需重新安装 cron 才会改变。过期告警默认在周期结束再加 `OPS_BACKUP_GRACE_HOURS`（24 小时）后触发，也可用 `OPS_BACKUP_MAX_AGE_HOURS` 显式覆盖；旧配置若仍设为 48，应清空覆盖值才会使用共享周期。

检查定时任务、最近备份和校验状态：

```bash
ssh -i "$CLOUD_SSH_KEY" "$CLOUD_USER@$CLOUD_HOST" '
  crontab -l | grep random-token-studio-backup
  ls -lh /opt/random-token-studio/backups/random_token_studio_full-*.tar.gz
  tail -100 /opt/random-token-studio/backups/backup.log
'
```

高风险数据库迁移、恢复操作或基础设施变更前，可以经过明确批准后单独执行完整备份；不要通过修改日常部署命令永久恢复每次部署备份。

## 10. 磁盘与 Docker 清理

发布后先盘点，不能直接执行带 volume 的全局清理：

```bash
ssh -i "$CLOUD_SSH_KEY" "$CLOUD_USER@$CLOUD_HOST" '
  df -h /
  docker system df
  docker image ls app_app --format "{{.Repository}}:{{.Tag}} {{.ID}} {{.CreatedAt}}"
  find /opt/random-token-studio -maxdepth 1 -type d \( -name "deploy-*" -o -name "app.prev-*" \) -printf "%f\n" | sort
'
```

允许清理：

- 已确认不再使用的 `deploy-<release-id>` staging。
- 超过最近 2 个的 `app.prev-*` 代码回滚目录。
- 除当前镜像和最近 2 个回滚镜像之外的旧 `app_app:sha-*` 镜像。
- `docker image prune -f` 可删除 dangling image。

清理前必须从当前 `/opt/random-token-studio/app/.release.env` 和两个保留回滚点的 `.release.env` 取得需要保留的镜像标签。不能只根据镜像 ID 或肉眼猜测删除；不能清理 MySQL、Caddy 或命名 volume。

## 11. 常见故障

| 现象 | 处理 |
| --- | --- |
| `工作区存在未提交修改` | 检查 `git status`，提交本次改动或联系其他改动所有者；不要强制清理 |
| `部署前编译验证` 失败 | 先修样式预算、Worker 外壳、产物体积或 `tsc` / Vite 门禁，再发布；不要设 `DEPLOY_PREFLIGHT=0` 硬闯 |
| SSH `Permission denied` | 检查私钥路径、`chmod 600`、服务器授权和 SSH 用户 |
| SSH host key 变化 | 停止部署，通过阿里云控制台核对是否重装或更换主机；不要直接删除警告 |
| Docker Desktop 未启动 | 启动 Docker，确认 `docker version` 同时显示 Client 和 Server |
| `ContainerConfig` | 确认使用 `docker compose` v2，不使用 `docker-compose 1.29.2` |
| npm registry 连接中断 | 使用官方 `NPM_REGISTRY=https://registry.npmjs.org` 后重试一次，持续失败先检查网络 |
| 镜像上传长时间无输出 | 检查部署进程和网络；不要并发部署，上传阶段线上旧容器仍运行 |
| app 健康检查失败 | 查看 `app`、`db-init` 日志；标准脚本会自动回滚，保留错误现场 |
| MySQL 被 OOM、应用出现 `connect ETIMEDOUT` | 查看 `journalctl -k` 的 cgroup OOM、`docker stats` 和 Performance Schema 内存摘要；确认 host-guard 已按当前 `.env` 份额生成上限。2GiB 主机若 Performance Schema 仍长期占用明显内存，可设置 `MYSQL_PERFORMANCE_SCHEMA_ENABLED=OFF` 后重建数据库容器，不要只增大 buffer pool |
| SSH 和 HTTP 同时超时、ping 仍通 | 不要发版。用控制台救援登录或重启实例。2GiB 升不了配时，恢复后发带 host-guard 的版本，并在控制台打开宕机自启与站点监控 |
| 页面空白但健康接口正常 | 检查浏览器控制台、Caddy 日志、首页 JS/CSS 请求和 release SHA，排除缓存后再判断 |
| `Empty reply from server` | 分别检查 80/443 安全组、Caddy 状态、域名备案/合规和源站本机 curl |
| 磁盘不足 | 先盘点 staging、旧 SHA 镜像、dangling image 和日志；绝不删除 volume 或生产备份 |
| `EADDRINUSE` | 这是本地预览端口已被占用，停止旧进程或换端口；与生产部署镜像无关 |

## 12. 接手完成标准

新维护人员或 Agent 只有在以下条件全部满足后才算完成接手：

- 能访问仓库并识别 `main` 的目标 SHA。
- 有独立且受控的 SSH 授权，主机指纹已核对。
- 本地 Docker 能构建 `linux/amd64` 镜像。
- 能在不读取或输出密码明文的情况下确认服务器 `.env` 存在。
- 能先完成本机 `npm run deploy:preflight`（完整生产编译），再执行标准部署脚本并等待其完整结束。
- 能证明公网 `release.sha` 等于目标 Git SHA。
- 能检查 app、MySQL、迁移、Caddy、备份、磁盘和宿主机防护（容器内存上限、sshd OOM 分数、host-guard cron）。
- 能使用代码回滚脚本，并理解代码回滚不等于数据库恢复。
- 明确知道禁止删除 `.env`、`server-data`、备份和 Docker volumes。

需要首次建机、手工接管中断发布、数据库恢复或证书排障时，继续阅读 [`docs/manual-deployment.md`](docs/manual-deployment.md)、[`docs/server-ops.md`](docs/server-ops.md) 和 [`docs/operations.md`](docs/operations.md)。
