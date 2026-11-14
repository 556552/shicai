# 手动云端部署手册

本文基于仓库当前的 Docker Compose、备份和发布脚本编写，适用于首次上线、常规人工发布、自动发布中断后的接管、代码回滚和灾难恢复。

默认生产目录为 /opt/random-token-studio/app，Compose 项目名为 app。除非已经同步审查过相关脚本的兼容性，否则不要更改这两个约定。

> 正常发布优先在运维机手动触发项目内的标准脚本 npm run deploy:cloud。它会完成 staging 构建、备份、代码快照、健康检查和失败回滚。本文的人工发布步骤用于首次部署、排障或该脚本无法继续时的受控接管，不能把直接覆盖生产目录当作日常流程。

## 1. 安全边界

生产环境只通过 Docker Compose 启动服务，不要在公网服务器运行 npm run mobile、npm run mobile:server 或开发服务器。

以下命令会删除或覆盖持久化状态，未经已验证备份和变更审批不得执行：

~~~bash
docker compose down -v
docker volume prune
docker system prune --volumes
rm -rf /opt/random-token-studio/app/server-data
~~~

不要公开 MySQL 的 3306 或宿主机的 3307。数据库当前仅绑定到 127.0.0.1:3307；需要远程维护时使用 SSH 隧道。

代码回滚、数据库恢复和上传文件恢复是三件不同的事：

- 代码回滚只恢复应用源码和 app 镜像。
- MySQL 数据保存在 Docker volume，代码回滚不会还原它。
- server-data/ 保存上传文件、访问配置和日志，发布与自动回滚都会保留它。

数据库迁移可能已在新版本启动时执行。先回退代码不一定能兼容已升级的数据库，因此每次发布前都必须保留完整备份和发布记录。

## 2. 架构与持久化数据

~~~text
Internet
  |
  +-- TCP 80/443 --> Caddy --> app:4174 --> MySQL:3306
                         |              |
                         |              +-- Docker named volume: mysql-data
                         |
                         +-- bind mount: app/server-data
                         +-- read-only bind mount:
                             /opt/random-token-studio/backups -> /app/backups
~~~

当前 Caddyfile 通过 `SITE_ADDRESS` 选择入口：默认 `:80` 是 HTTP/IP 反向代理；设置为真实域名时，Caddy 自动启用 TLS。端口映射本身不会生成证书，域名 TLS 配置必须保留在受版本控制的 Caddyfile 中。

| 对象 | 默认位置 | 发布时的处理 | 说明 |
| --- | --- | --- | --- |
| 正式源码和 Compose 配置 | /opt/random-token-studio/app | staging 校验后替换 | 不应包含业务数据或密钥 |
| 生产密钥 | /opt/random-token-studio/app/.env | 必须保留 | 不提交到 Git，不写入终端日志 |
| MySQL 数据 | Compose mysql-data named volume | 必须保留 | down -v 会删除它 |
| 上传文件、访问配置、应用日志 | app/server-data | 必须保留 | 发布同步时排除 |
| 完整备份 | /opt/random-token-studio/backups | 必须保留 | 挂载到 app 容器的 /app/backups |
| Caddy 运行数据 | caddy-data、caddy-config volumes | 必须保留 | TLS 场景会保存证书等状态 |
| staging / 代码回滚点 | deploy-*、app.prev-* | 成功后按策略清理 | 不包含数据库回滚 |

## 3. 角色、路径与变量约定

下文将运维机称为本地，将运行 Docker 的机器称为服务器。示例假设命令在有 Docker 权限的服务器运维用户下执行。若使用非 root 用户，必须先让该用户具备 Docker 权限，并确保目录归属一致。

在服务器登录后，先设置以下不含敏感信息的变量。这里故意使用 HOST_BACKUP_DIR，而不是 BACKUP_DIR：后者会被 Compose 解释为容器内环境变量，错误设置为宿主机路径会让 app 看不到备份目录。

~~~bash
export REMOTE_ROOT=/opt/random-token-studio
export APP_DIR="$REMOTE_ROOT/app"
export HOST_BACKUP_DIR="$REMOTE_ROOT/backups"
export COMPOSE_PROJECT=app
export APP_DB_NAME=random_token_studio

dc() {
  (cd "$APP_DIR" && docker compose -p "$COMPOSE_PROJECT" "$@")
}

unset BACKUP_DIR
~~~

所有 Compose 命令都应带 -p "$COMPOSE_PROJECT"。更换项目名会创建不同的 Docker volume 和容器名；现有备份、回滚镜像命名和脚本默认均使用 app。

每次发布至少记录以下信息：操作者、开始与结束时间、Git SHA、当前与新镜像 ID、完整备份路径、staging 目录、代码回滚目录、外网健康检查结果和浏览器验收结果。

## 4. 发布前检查

### 4.1 本地源码与 SSH

在本地仓库确认没有未提交内容、目标提交明确且轻量运维校验通过。不要在生产服务器用不明工作目录临时修改源码。

~~~bash
git fetch origin main
git status --short --branch
git log --oneline HEAD..origin/main
git diff --check
npm run validate:ops
git rev-parse origin/main
~~~

记录最后一条命令输出的完整 SHA。若目标不是 main，必须明确写下审批过的 tag 或 SHA，避免以浮动分支作为发布来源。

使用 SSH 前先通过受信渠道确认服务器 IP 和 host key 指纹，再测试连接。不要在人工操作时使用 StrictHostKeyChecking=no 跳过指纹校验。

~~~bash
ssh -i <私钥绝对路径> -o IdentitiesOnly=yes \
  <用户>@<服务器IP或域名> \
  'hostname; id; docker version; docker compose version'
~~~

### 4.2 服务器容量与服务状态

在服务器执行以下检查。构建会运行 npm ci 和完整 npm run build，需要明显的 CPU、内存和磁盘空间；备份还会额外占用归档空间。

~~~bash
df -h "$REMOTE_ROOT"
df -h "$HOST_BACKUP_DIR"
free -h
docker system df
docker info --format '{{.ServerVersion}}'
dc ps
dc logs --tail=100 app
dc logs --tail=100 caddy
~~~

以下任一项异常时，先排障再发布：磁盘接近满、Docker daemon 不可用、数据库或 app 非 healthy、Caddy 持续报错、服务器无法访问 npm registry、已有备份校验失败。

对于单机远端构建，建议预留足够的构建余量和备份余量。资源不足的服务器可能在 Docker 构建中失去 SSH/HTTP 可达性；这种情况先从云控制台恢复实例和网络，不要反复重试发布。资源紧张但已确认实例仍可承载构建时，可使用发布参数限制 Docker 构建内存和 Node 构建堆，并保留运行中服务的余量。

### 4.3 网络与防火墙

云安全组和主机防火墙的最小规则如下：

| 端口 | 来源 | 用途 |
| --- | --- | --- |
| 22/tcp | 固定运维出口 CIDR | SSH 管理和发布 |
| 80/tcp | 公网 | 当前 HTTP 入口 |
| 443/tcp | 公网，仅启用真实域名 HTTPS 后 | TLS 入口 |
| 3306/tcp、3307/tcp | 不开放公网 | MySQL 仅本机或 SSH 隧道访问 |

服务器需要 bash、tar、rsync、Docker Engine 和 Docker Compose v2。项目发布脚本可兼容旧 docker-compose，但人工流程统一使用 docker compose v2，避免不同实现的行为差异。

## 5. 首次服务器准备

### 5.1 安装基础依赖

以下是 Debian/Ubuntu 系统的基础包示例，Docker Engine 应按 Docker 官方文档为实际发行版安装。不要把针对其他发行版的安装命令直接复制到生产机。

~~~bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git rsync tar cron
docker version
docker compose version
~~~

如果以专用部署用户运行，安装 Docker 后将该用户加入 Docker 组，并重新登录以使组权限生效：

~~~bash
sudo usermod -aG docker <部署用户>
~~~

确认 Docker 权限而不是假定成功：

~~~bash
docker run --rm hello-world
~~~

### 5.2 创建目录和获取源码

首次部署建议由固定运维用户拥有项目目录。下面以当前用户为例：

~~~bash
sudo install -d -m 0750 -o "$USER" -g "$USER" "$REMOTE_ROOT"
install -d -m 0750 "$HOST_BACKUP_DIR"
~~~

服务器可读 Git 仓库时，按指定 SHA 检出，不要直接依赖未固定的远端分支：

~~~bash
export REPOSITORY_URL=<仓库SSH或HTTPS地址>
export RELEASE_SHA=<已记录的完整Git_SHA>

git clone --no-checkout "$REPOSITORY_URL" "$APP_DIR"
git -C "$APP_DIR" checkout --detach "$RELEASE_SHA"
~~~

如果服务器不应持有仓库读取凭据，可从已验证的本地仓库上传纯源码归档。该方式不会上传 .git、本地依赖、构建产物和业务数据。以下命令在本地执行，REMOTE_APP_DIR 必须与服务器 APP_DIR 相同：

~~~bash
export REMOTE_APP_DIR=/opt/random-token-studio/app
git archive --format=tar "$RELEASE_SHA" \
  | ssh -i <私钥绝对路径> -o IdentitiesOnly=yes \
      <用户>@<服务器IP或域名> \
      "mkdir -p '$REMOTE_APP_DIR' && tar -xf - -C '$REMOTE_APP_DIR'"
~~~

自动发布脚本同样上传干净源码，因此自动发布生成的 app/ 不一定有 .git。这种目录不要盲目执行 git pull；后续人工发布应重新建立 staging 源码目录。

### 5.3 创建并保护 .env

.env 是生产机密，必须只保存在服务器正式应用目录。创建时确保权限收紧：

~~~bash
cd "$APP_DIR"
cp .env.example .env
chmod 600 .env
sudo install -d -m 0750 -o 1000 -g 1000 "$APP_DIR/server-data"
~~~

至少填写以下两项。推荐使用独立的随机值，例如 openssl rand -hex 32，不要使用示例、项目名或可猜测密码。

~~~dotenv
MYSQL_ROOT_PASSWORD=<独立且高强度的数据库密码>
MOBILE_ACCESS_PASSWORD=<独立且高强度的浏览器访问密码>
APP_UID=1000
APP_GID=1000
~~~

MYSQL_ROOT_PASSWORD 和 MOBILE_ACCESS_PASSWORD 都是 Compose 强制要求的变量；非交互容器不会生成一个无人能够安全取回的明文密码。交互式本地启动仍可生成一次性配对码。app 与数据库初始化容器始终以非 root 用户运行；若使用非默认 APP_UID/APP_GID，必须同步调整 server-data 的宿主机属主，自动发布脚本会在切换版本时校验并修正。

不要将 .env 提交、复制到工单、粘贴到终端日志或发到聊天记录中。当前 .gitignore 不会自动保护根目录 .env，发布前必须额外确认 git status 中没有密钥文件。

首次启动后，MySQL 官方镜像不会因为你只修改 .env 中的 MYSQL_ROOT_PASSWORD 而自动修改已有 volume 内 root 用户的实际密码。密码轮换必须先在数据库中完成账户变更，再同步应用配置，并经过独立验证。类似地，MYSQL_DATABASE 只在全新 volume 初始化时生效，不应在已有生产库上通过改 .env 改库名。

项目已在 .gitignore 和 .dockerignore 中排除 .env 及其环境变体，仅保留 .env.example。生产密钥不会进入 Git、Docker 构建上下文或临时构建层；仍应只向可信管理员开放 .env 和 Docker 管理权限。

### 5.4 环境变量生效矩阵

下表只描述当前 docker-compose.yml 的实际行为。写入 .env 不等于变量一定进入 app 容器。

| 变量 | 位置和默认值 | 当前 Compose 是否注入 app | 说明 |
| --- | --- | --- | --- |
| MYSQL_ROOT_PASSWORD | .env，必填 | 是 | 同时初始化 db 并供 app 默认连接密码使用 |
| MOBILE_ACCESS_PASSWORD | .env，必填 | 是 | 非交互容器拒绝生成不可见凭据，必须设置独立强密码 |
| DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_PASSWORD_FILE / DB_NAME | .env，默认 db / 3306 / random_token_studio_app / 空 / 自动密码文件 / random_token_studio | 是 | 初始化容器会为新旧数据卷补建应用账号且只授予当前业务库权限；DB_PASSWORD 留空时自动生成 0600 密码文件，业务容器不持有 root 凭据 |
| ACCESS_CONTROL_ALLOW_ORIGIN | .env，默认 same-origin | 是 | CORS 来源；不要无理由设为 * |
| TRUST_PROXY_HEADERS | .env，官方 Compose 默认 1；服务直启默认关闭 | 是 | Compose 中 app 只在内部网络接受 Caddy 转发；若额外暴露 app 端口必须关闭，避免伪造 X-Forwarded-* |
| CONTENT_SECURITY_POLICY | .env，默认内置 CSP | 是 | 修改前需完整验证前端资源加载 |
| OPS_DISK_MIN_FREE_BYTES / OPS_DISK_MAX_USED_PERCENT | .env，默认 1 GiB / 90 | 是 | 运维告警阈值，不会让公开健康检查直接失败 |
| OPS_MEMORY_MIN_FREE_BYTES / OPS_MEMORY_MAX_USED_PERCENT | .env，默认 256 MiB / 90 | 是 | 内存告警阈值，同样不让公开探活失败 |
| DB_MEMORY_LIMIT / APP_MEMORY_LIMIT / CADDY_MEMORY_LIMIT / DB_MEMORY_SHARE / APP_MEMORY_SHARE / CADDY_MEMORY_SHARE / MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB / MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB / MYSQL_INNODB_BUFFER_POOL_SIZE / MYSQL_MAX_CONNECTIONS | 发布时 `cloud-host-guard.sh apply-limits` 写入 .env | InnoDB/连接数注入 db；内存上限经 overlay 限制容器 | 2GiB 单机靠此封顶；默认份额 DB/App/Caddy=53%/37%/10%，默认给非缓冲池开销预留 384MiB，缓冲池按 128MiB 向下对齐；`HOST_GUARD_APPLY_LIMITS=0` 可退出 |
| MYSQL_PERFORMANCE_SCHEMA_DIGESTS_SIZE / MYSQL_PERFORMANCE_SCHEMA_ERROR_SIZE / MYSQL_PERFORMANCE_SCHEMA_HISTORY_LONG_SIZE / MYSQL_PERFORMANCE_SCHEMA_MAX_DIGEST_LENGTH / MYSQL_PERFORMANCE_SCHEMA_MAX_SQL_TEXT_LENGTH | .env，Compose 注入 db | 限制 Performance Schema 的摘要、错误、长历史和文本内存 | 默认分别为 1024、0、1024、256、512；错误日志不受影响，需更长诊断历史时可按容量放大 |
| NODE_IMAGE / MYSQL_IMAGE / CADDY_IMAGE | .env，有默认镜像 | 构建或对应服务使用 | 只在镜像版本、私有仓库或加速策略经过测试后覆盖 |
| NPM_REGISTRY | .env 或发布环境 | 构建参数 | 仅影响 Docker 构建内 npm ci |
| SITE_ADDRESS / HSTS_HEADER | .env，默认 :80 / max-age=31536000 | Caddy 服务 | 真实域名会触发自动 HTTPS；确认所有子域都支持 HTTPS 前不要设置 includeSubDomains |
| BACKUP_DIR | 不要写入生产 .env | 是，但默认应为 /app/backups | 宿主机路径是 HOST_BACKUP_DIR；写成 /opt/.../backups 会使容器路径错误 |
| ACCESS_TOKEN_TTL_MS、BOOKMARK_TOKEN_TTL_MS、ACCESS_ALLOWED_IPS、ACCESS_COOKIE_SECURE、ACCESS_MAX_FAILURES、OPS_ALERT_WEBHOOK_URL、OPS_BACKUP_MAX_AGE_HOURS 等 | .env，有代码默认值 | 是 | 收藏脚本 token 默认 24 小时且仅有单命令权限；Compose 已显式映射运行时支持的访问控制、容量限制、告警和 webhook 配置 |
| APP_UID / APP_GID | .env，默认 1000 / 1000 | Compose 进程用户 | `server-data` 的宿主机属主必须与之相同；不要设为 0 |

MOBILE_PORT 在 Compose 中固定为 4174，不能通过当前 .env 改写。更改对外端口应通过 Caddy / Compose 端口映射的受控变更完成。

标准发布和回滚脚本假设 COMPOSE_PROJECT 为 app，默认 app 镜像为 app_app。除非同步调整脚本中的镜像和回滚逻辑，否则保持该项目名，并且不要在生产 .env 中设置 APP_IMAGE。

### 5.5 首次启动和验收

在服务器执行以下步骤。docker compose config 会展开配置，其中可能包含敏感值，因此只检查退出状态，不打印内容。

~~~bash
unset BACKUP_DIR
dc config >/dev/null
dc build app
dc run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
dc up -d db
dc up -d app
~~~

Compose 会等待数据库 health check 后再启动 app。随后用容器内部健康检查确认 app 和 MySQL 已可用：

~~~bash
healthy=0
for i in $(seq 1 30); do
  if dc exec -T app node -e 'require("http").get("http://127.0.0.1:4174/api/health", r => { let b=""; r.on("data", c => b += c); r.on("end", () => { try { process.exit(r.statusCode === 200 && JSON.parse(b).ok === true ? 0 : 1) } catch { process.exit(1) } }) }).on("error", () => process.exit(1))'; then
    healthy=1
    break
  fi
  sleep 2
done
test "$healthy" = 1
~~~

通过后启动 Caddy，并完成服务器本机和公网两条路径的验证：

~~~bash
dc up -d caddy
dc ps
curl -fsS http://127.0.0.1/api/health
curl -fsS http://<服务器IP或域名>/api/health
~~~

公开 /api/health 的 ok: true 表示 app 可以连接数据库且迁移检查通过。它不代表备份、磁盘或所有运维告警均正常；登录后通过 /api/ops_status 或应用内运维面板查看磁盘、备份和告警详情。

最后用浏览器打开 http://<服务器IP或域名>/，完成一次访问密码登录和最小读写冒烟测试。首发失败时先保留日志，不要删除 volume 或 server-data/。

## 6. 常规发布

### 6.1 优先使用标准发布脚本

从本地已验证的仓库手动触发标准脚本：

~~~bash
CLOUD_HOST=<服务器IP或域名> \
CLOUD_USER=<服务器用户，默认root> \
CLOUD_SSH_KEY=<私钥绝对路径> \
ROLLBACK_IMAGE_KEEP=2 \
npm run deploy:cloud
~~~

常用参数如下：

| 参数 | 默认值 | 何时使用 |
| --- | --- | --- |
| REMOTE_ROOT | /opt/random-token-studio | 项目根目录确实不同且已验证相关脚本兼容时 |
| HEALTH_RETRIES | 30 | 启动明显变慢时适度增加；每次间隔 2 秒 |
| BACKUP_BEFORE_DEPLOY | 1 | 默认在发布切换前生成完整恢复点；已有等价外部备份时可显式设为 0 |
| AUTO_ROLLBACK | 1 | 健康检查或代理校验失败时自动恢复上一代码与镜像回滚点 |
| RELEASE_CHANNEL | stable | 发布通道，可设为 `stable` 或 `beta` |
| ADMIN_UPGRADE_NOT_BEFORE | 空 | 可选 ISO 时间；在维护窗口到达前拒绝执行部署 |
| CLEANUP_DOCKER_IMAGES | 1 | 共享 Docker 主机上不希望清理 dangling 镜像时设为 0 |
| ROLLBACK_IMAGE_KEEP | 2 | 保留最近的代码回滚目录及其 SHA 镜像数量，必须为非负整数 |
| DEPLOY_STAGING_RETENTION_MINUTES | 1440 | 清理失败发布遗留 staging 的最短存活分钟数；本次成功 staging 会立即清理 |
| DEPLOY_BUILD_MODE | local | 默认本机构建镜像并上传；只有兜底排障才设为 `remote` |
| LOCAL_IMAGE_PLATFORM | linux/amd64 | 本机构建的目标平台，必须匹配服务器架构 |
| REMOTE_DOCKER_BUILD | 0 | 远端构建保护开关；必须和 `DEPLOY_BUILD_MODE=remote` 同时设置为 `1` 才允许服务器构建 |
| DOCKER_BUILDKIT | 0 | 远端兜底构建时才需要调整 |
| NPM_REGISTRY | 空 | Docker 构建不能直连默认 npm registry 时设置为已验证源 |
| BUILD_MEMORY | 空 | 远端兜底 legacy builder 的 Docker 构建内存上限，例如 `1g`；设置时必须保持 `DOCKER_BUILDKIT=0` |
| NODE_BUILD_MAX_OLD_SPACE_SIZE | 空 | Node 构建堆上限，单位 MiB，例如 `768`；只影响镜像构建阶段 |
| 部署预检 | 固定启用 | 发布前执行仓库版本化的 `npm run build`；不能通过环境变量跳过或替换，其中 `check:mysql-sql` 按 MySQL 8 校验生产 SQL |

脚本顺序为：本机先跑完整生产编译、上传干净源码到 staging、沿用服务器 .env、在本机按 `linux/amd64` 构建带 release SHA 和生产 `VITE_*` 的 app 镜像、上传到服务器 `docker load`、保存代码快照、切换代码、重启 app 并最多检查约 60 秒、校验并重启 Caddy、输出状态和清理 Docker 残留。完整备份默认只由定时任务生成。

后续发布时，脚本会优先保留服务器已有 .env，因此本地 .env 的修改不会自动覆盖生产机密。生产配置变更要先在服务器上受控编辑 .env、验证 Compose 配置，再重启受影响服务。

只有标准本机构建无法使用、必须临时让服务器兜底构建时，才先结合 `free -h`、`docker stats --no-stream` 确认余量，再按实际容量显式设置这些发布参数；限制过低会让构建失败，但不会把限制写死到所有部署环境：

~~~bash
DEPLOY_BUILD_MODE=remote \
REMOTE_DOCKER_BUILD=1 \
BUILD_MEMORY=<Docker内存上限> \
NODE_BUILD_MAX_OLD_SPACE_SIZE=<Node堆上限MiB> \
npm run deploy:cloud
~~~

### 6.2 人工 staging 发布

只有在标准脚本无法继续或需要精确排障时，才按本节接管。整个过程会短暂停止 app；应选择维护窗口并保持 SSH 会话稳定。

先确认当前版本健康，记录现场：

~~~bash
CURRENT_SHA=$(git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || true)
dc ps
dc logs --tail=200 app
dc logs --tail=200 caddy
curl -fsS http://127.0.0.1/api/health
printf 'current_sha=%s\n' "$CURRENT_SHA"
~~~

若 app/ 是自动发布的纯源码目录，可能没有 .git，此时使用原发布记录，而不要把空输出理解为未知版本可直接覆盖。

定义唯一发布号、镜像回滚标记和目录：

~~~bash
export RELEASE_ID=$(date +%Y%m%d-%H%M%S)
export STAGING_DIR="$REMOTE_ROOT/deploy-$RELEASE_ID"
export ROLLBACK_DIR="$REMOTE_ROOT/app.prev-$RELEASE_ID"
export CURRENT_APP_IMAGE="$COMPOSE_PROJECT"_app:latest
export ROLLBACK_IMAGE="$COMPOSE_PROJECT"_app:rollback-"$RELEASE_ID"
export RELEASE_SHA=<已审批的完整Git_SHA>
export REPOSITORY_URL=<仓库SSH或HTTPS地址>
~~~

创建独立 staging。不要在正式目录中先 git checkout 或覆盖文件：

~~~bash
test ! -e "$STAGING_DIR"
git clone --no-checkout "$REPOSITORY_URL" "$STAGING_DIR"
git -C "$STAGING_DIR" checkout --detach "$RELEASE_SHA"
cp "$APP_DIR/.env" "$STAGING_DIR/.env"
chmod 600 "$STAGING_DIR/.env"
~~~

若服务器没有仓库访问凭据，在本地用 git archive 上传到该 staging 目录。先把服务器刚才生成的 STAGING_DIR 值复制为本地的 REMOTE_STAGING_DIR：

~~~bash
export REMOTE_STAGING_DIR=/opt/random-token-studio/deploy-<发布号>
git archive --format=tar "$RELEASE_SHA" \
  | ssh -i <私钥绝对路径> -o IdentitiesOnly=yes \
      <用户>@<服务器IP或域名> \
      "mkdir -p '$REMOTE_STAGING_DIR' && tar -xf - -C '$REMOTE_STAGING_DIR'"
~~~

然后登录服务器，再复制正式 .env：

~~~bash
cp "$APP_DIR/.env" "$STAGING_DIR/.env"
chmod 600 "$STAGING_DIR/.env"
~~~

在构建前给现网镜像打回滚标签。该步骤不重启容器，但必须在 staging build 前进行，因为 build 会更新默认 app 镜像标签：

~~~bash
if docker image inspect "$CURRENT_APP_IMAGE" >/dev/null 2>&1; then
  docker tag "$CURRENT_APP_IMAGE" "$ROLLBACK_IMAGE"
fi
~~~

在 staging 检查 Compose 并构建。构建期间线上容器仍是旧版本：

~~~bash
(
  cd "$STAGING_DIR"
  unset BACKUP_DIR
  docker compose -p "$COMPOSE_PROJECT" config >/dev/null
  docker compose -p "$COMPOSE_PROJECT" build app
)
~~~

构建成功后、切换前生成完整备份并立即校验。若使用自定义数据库名，临时从受控 .env 加载它；宿主机备份目录仍使用 HOST_BACKUP_DIR。

~~~bash
(
  cd "$APP_DIR"
  set -a
  . ./.env
  set +a
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" \
    DB_NAME="$DB_NAME" \
    bash scripts/cloud-full-backup.sh
)

LATEST_BACKUP=$(find "$HOST_BACKUP_DIR" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print | sort | tail -1)
test -n "$LATEST_BACKUP"
(
  cd "$APP_DIR"
  BACKUP_DIR="$HOST_BACKUP_DIR" bash scripts/cloud-verify-backup.sh "$LATEST_BACKUP"
)
printf 'backup=%s\n' "$LATEST_BACKUP"
~~~

完整备份成功后会按配置清理超过保留期的回收站数据及无引用媒体，因此它不是纯只读动作。需要严格时间点恢复时，先停止写入并把这一点记录在变更单中。

保存正式代码快照。快照故意不包含业务数据和机密：

~~~bash
test ! -e "$ROLLBACK_DIR"
install -d -m 0750 "$ROLLBACK_DIR"
rsync -a --delete \
  --exclude '.env' \
  --exclude 'server-data/' \
  "$APP_DIR/" "$ROLLBACK_DIR/"
~~~

确认操作者、Git SHA、回滚镜像、回滚目录和备份路径无误后，才切换正式源码。rsync 的两个排除项不可省略：

~~~bash
rsync -a --delete \
  --exclude '.env' \
  --exclude 'server-data/' \
  "$STAGING_DIR/" "$APP_DIR/"

unset BACKUP_DIR
dc config >/dev/null
~~~

只重启 app，不要用 down -v。若普通更新失败，移除异常 app 容器后重试一次：

~~~bash
if ! dc up -d --no-build app; then
  dc rm -sf app
  dc up -d --no-build app
fi
~~~

重复执行容器内部健康检查。失败时立即进入代码回滚章节，不要先清理 staging、镜像或日志：

~~~bash
healthy=0
for i in $(seq 1 30); do
  if dc exec -T app node -e 'require("http").get("http://127.0.0.1:4174/api/health", r => { let b=""; r.on("data", c => b += c); r.on("end", () => { try { process.exit(r.statusCode === 200 && JSON.parse(b).ok === true ? 0 : 1) } catch { process.exit(1) } }) }).on("error", () => process.exit(1))'; then
    healthy=1
    break
  fi
  sleep 2
done
test "$healthy" = 1
~~~

app 健康后才校验并重启 Caddy：

~~~bash
dc run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
dc rm -sf caddy
dc up -d --no-build caddy
dc ps
~~~

从服务器和外部运维机分别验证：

~~~bash
curl -fsS http://127.0.0.1/api/health
curl -fsS http://<服务器IP或域名>/api/health
~~~

再使用浏览器执行一次密码登录和关键写操作。若页面出现请求 ID，可在服务器定位：

~~~bash
cd "$APP_DIR"
rg '<请求ID>' server-data/logs/access.log server-data/logs/error.log
~~~

验收通过后再清理过期 staging、旧代码快照和无用镜像。先列出对象并人工确认，避免在共享 Docker 主机上删除其他项目资源：

~~~bash
find "$REMOTE_ROOT" -maxdepth 1 -type d \( -name 'deploy-*' -o -name 'app.prev-*' \) -print
docker images "$COMPOSE_PROJECT"_app --format '{{.Repository}}:{{.Tag}} {{.ID}} {{.CreatedAt}}'
docker image prune -f
~~~

仅删除已经过保留期、并确认不再需要的单个目录或 rollback 标签。不要用模糊通配符清理生产目录。

## 7. 代码回滚

适用于新 app 镜像或源码导致健康检查失败、Caddy 验证失败、关键浏览器冒烟失败的情况。代码回滚不会还原 MySQL、server-data/ 或 .env。

先保留当前现场：

~~~bash
dc ps
dc logs --tail=300 app
dc logs --tail=300 caddy
~~~

确认回滚点存在后，恢复镜像和源码：

~~~bash
docker image inspect "$ROLLBACK_IMAGE"
test -f "$ROLLBACK_DIR/docker-compose.yml"

docker tag "$ROLLBACK_IMAGE" "$CURRENT_APP_IMAGE"
rsync -a --delete \
  --exclude '.env' \
  --exclude 'server-data/' \
  "$ROLLBACK_DIR/" "$APP_DIR/"

dc rm -sf app caddy
dc up -d --no-build app
dc up -d --no-build caddy
dc ps
~~~

随后重新执行内部和外部健康检查，并记录回滚原因。若新版本已经做了不可向后兼容的数据库迁移，代码恢复后仍可能失败；此时不要反复重启，应按灾难恢复流程评估数据库恢复。

## 8. 备份、校验与恢复演练

完整备份包含数据库 SQL gzip 和 server-data.tgz，还会生成 manifest.txt 与 .sha256 文件。它不包含 .env、源码版本或 Caddy volumes；这些应由密钥管理和发布记录单独保护。

手动备份与校验：

~~~bash
(
  cd "$APP_DIR"
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" DB_NAME="$APP_DB_NAME" \
    bash scripts/cloud-full-backup.sh
)

LATEST_BACKUP=$(find "$HOST_BACKUP_DIR" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print | sort | tail -1)
(
  cd "$APP_DIR"
  BACKUP_DIR="$HOST_BACKUP_DIR" bash scripts/cloud-verify-backup.sh "$LATEST_BACKUP"
)
~~~

若 .env 的 DB_NAME 不是默认值，应在本节开始时把 APP_DB_NAME 设为同一值。备份脚本依赖调用环境的 DB_NAME，不能假定 cron 或交互 shell 会自动读取 .env。

备份脚本会记录 `app` 的运行态并用 Compose 停止全部该服务容器；容器完全停止后，才在同一个停写窗口内执行 `mysqldump --single-transaction --routines --triggers --events --no-tablespaces` 与 `server-data` 打包，抓取完成立即恢复原运行态，异常退出也会通过 trap 尝试恢复。由此数据库和媒体来自同一应用静止点，不再依赖运维人员口头约定停写；若另有不受该 Compose 服务管理的数据库写入方，必须先纳入 `BACKUP_QUIESCE_SERVICE` 所代表的维护边界，不能把本脚本当成跨集群快照。回收站媒体清理先用 realpath 和逐级 no-follow 筛选 `server-data/uploads/materials` 内的普通文件；最终 unlink 在仅挂载 `server-data`、无网络、只读根文件系统并按该目录 UID/GID 降权运行的临时容器内执行。这样把并发替换窗口限制在该挂载边界内；边界不确定时会保留文件。

恢复前预检查只校验包和空间，不会恢复生产数据：

~~~bash
(
  cd "$APP_DIR"
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" \
    bash scripts/cloud-restore-precheck.sh "$LATEST_BACKUP"
)
~~~

恢复演练将备份导入全新的临时 MySQL 容器并检查五张核心表记录数。该容器使用 `--network none`，不发布端口、不挂载宿主目录或生产 volume，默认在成功或失败退出时删除。旧 SQL 中即使存在 `USE`、全限定库名或 `DROP DATABASE`，也只能影响隔离实例。它不是生产恢复；脚本会读取生产 `DB_NAME` 并拒绝同名演练库及 MySQL 系统库：

~~~bash
(
  cd "$APP_DIR"
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" \
    bash scripts/cloud-restore-drill.sh "$LATEST_BACKUP"
)
~~~

生产环境应定期执行并审阅恢复演练，而不是只验证备份文件存在。

备份校验文件只记录摘要和归档文件名，可以与归档一起移动到其他目录或主机。校验脚本以调用者传入的归档为准重新计算摘要，不会读取校验文件中的旧路径；缺少 `.sha256` 默认拒绝恢复，只有确认旧备份来源后才可临时设置 `ALLOW_UNVERIFIED_BACKUP=1`。任何解包前都会校验外层成员白名单和内层 `server-data/` 根目录，并拒绝绝对路径、`..`、重复成员、符号链接、硬链接及设备等特殊文件。`BACKUP_ARCHIVE_MAX_ENTRIES`、`BACKUP_ARCHIVE_MAX_ENTRY_BYTES`、`BACKUP_ARCHIVE_MAX_EXPANDED_BYTES` 默认限制为 200000 项、8 GiB 单项和 32 GiB 总展开量；SQL gzip、嵌套 TAR 与实际恢复写出使用同一预算，预检查按实际展开量计算磁盘需求。最终归档先在隐藏 staging 中完成并校验，最后一次 rename 才会出现在标准备份文件名下。

### 8.1 定时备份和异地备份

先手动成功生成并校验过一次备份，再由有 Docker 权限的同一运维用户安装 cron。先创建日志目录，否则 shell 的日志重定向可能在脚本启动前失败：

~~~bash
install -d -m 0750 "$HOST_BACKUP_DIR"
(
  cd "$APP_DIR"
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" DB_NAME="$APP_DB_NAME" \
    RETENTION_DAYS=14 \
    BACKUP_KEEP_COUNT=14 \
    BACKUP_INTERVAL_DAYS=14 \
    RECYCLE_BIN_RETENTION_DAYS=14 \
    BACKUP_CRON_SCHEDULE='30 3 * * *' \
    RESTORE_DRILL_CRON_SCHEDULE='47 4 * * 0' \
    bash scripts/cloud-install-backup-cron.sh
)
crontab -l
~~~

默认每日 03:30 检查备份周期、每周日 04:47 恢复演练。安装器会把停写服务、停止等待和三项归档预算固化到 cron；修改这些值后应重新运行安装器。默认 `BACKUP_QUIESCE_SERVICE=app`、`BACKUP_APP_STOP_TIMEOUT_SECONDS=135`，停止等待应大于应用的维护排空窗口。将 RESTORE_DRILL_CRON_SCHEDULE=disabled 可关闭演练，但不建议长期关闭。隔离容器镜像可通过 `RESTORE_DRILL_MYSQL_IMAGE` 固定；未设置时使用生产 `.env` 的 `MYSQL_IMAGE` 或 `mysql:8.0`。

若启用异地 rsync 备份，目标端必须预先具备可写目录、rsync 和无交互 SSH 认证。安装 cron 时要显式传入目标，因为 cron 安装脚本不会自动读取生产 .env：

~~~bash
(
  cd "$APP_DIR"
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" DB_NAME="$APP_DB_NAME" \
    BACKUP_REMOTE_DEST='backup@example.com:/data/random-token-studio' \
    BACKUP_RSYNC_RSH='ssh -i /absolute/path/to/backup_key -o IdentitiesOnly=yes' \
    bash scripts/cloud-install-backup-cron.sh
)
~~~

最终归档和 `.sha256` 文件权限为 `0600`；异地上传完成后脚本会按内容再次比较远端文件，校验不一致不会记录成功。

观察定时任务和演练日志：

~~~bash
tail -f "$HOST_BACKUP_DIR/backup-cron.log"
tail -f "$HOST_BACKUP_DIR/restore-drill-cron.log"
~~~

RECYCLE_BIN_RETENTION_DAYS=0 会在成功备份后清理所有已进入回收站的数据，脚本会拒绝执行，除非同时设置 RECYCLE_BIN_PURGE_ALL=1。设为 disabled 才会关闭该清理；不要把它误解为仅清理备份文件。

## 9. 生产数据恢复

当前仓库没有一键生产恢复脚本。cloud-restore-precheck.sh 与 cloud-restore-drill.sh 都不会覆盖生产库或生产 server-data/。本节仅用于经过审批的灾难恢复，必须由两名具备权限的运维人员交叉复核。

恢复前必须满足：

1. 已确定应恢复的归档、对应发布版本和维护窗口。
2. 备份的 SHA-256、外层 tar、SQL gzip 和 server-data.tgz 都已通过验证。
3. 已保存故障现场的 app/Caddy 日志、当前 Git SHA、容器状态和当前数据快照或存储快照。
4. 已从密钥管理系统准备正确的 .env；备份包不包含它。
5. 已确认目标数据库名只含字母、数字和下划线，避免将 shell 或 SQL 内容带入恢复命令。

先停止对外写入但保留数据库容器，并执行预检查：

~~~bash
dc stop caddy app
(
  cd "$APP_DIR"
  APP_DIR="$APP_DIR" BACKUP_DIR="$HOST_BACKUP_DIR" \
    bash scripts/cloud-restore-precheck.sh <已验证备份路径>
)
~~~

建立临时解包目录并确认备份内容：

~~~bash
export ARCHIVE_PATH=<已验证备份路径>
export RECOVERY_ID=$(date +%Y%m%d-%H%M%S)
export RESTORE_DIR=$(mktemp -d)

tar -xzf "$ARCHIVE_PATH" -C "$RESTORE_DIR"
test -s "$RESTORE_DIR/random_token_studio.sql.gz"
test -s "$RESTORE_DIR/server-data.tgz"
sed -n '1,20p' "$RESTORE_DIR/manifest.txt"
~~~

恢复前保存现有 server-data，不要直接删除：

~~~bash
test ! -e "$APP_DIR/server-data.pre-restore-$RECOVERY_ID"
mv "$APP_DIR/server-data" "$APP_DIR/server-data.pre-restore-$RECOVERY_ID"
~~~

仅在已核验数据库名后执行数据库替换。下面的校验防止将特殊字符带入 SQL 标识符：

~~~bash
case "$APP_DB_NAME" in
  ''|*[!A-Za-z0-9_]* )
    echo '数据库名只能包含字母、数字和下划线' >&2
    exit 1
    ;;
esac

DB_CONTAINER=$(dc ps -q db)
test -n "$DB_CONTAINER"

docker exec -i "$DB_CONTAINER" sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot' <<SQL
DROP DATABASE IF EXISTS \`$APP_DB_NAME\`;
CREATE DATABASE \`$APP_DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
SQL

gunzip -c "$RESTORE_DIR/random_token_studio.sql.gz" \
  | docker exec -i "$DB_CONTAINER" sh -lc \
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$1"' sh "$APP_DB_NAME"
~~~

恢复上传文件、访问配置和日志。备份内的 tar 以 server-data/ 为根目录，因此解压目标是正式 app 目录：

~~~bash
tar -xzf "$RESTORE_DIR/server-data.tgz" -C "$APP_DIR"
test -d "$APP_DIR/server-data"
~~~

在启动 app 前，先恢复与该备份兼容的应用代码、app 镜像和正确 .env。app 实际运行的是 Docker 镜像，不会因只替换源码目录而变更。备份 manifest.txt 不记录 Git SHA，因此必须依赖发布记录，而不能猜测版本。可恢复已记录的镜像 tag，或在恢复后的匹配源码上重新构建：

~~~bash
# 二选一：使用已保留的匹配镜像，或在已恢复的匹配源码上重新构建。
docker tag <匹配的镜像标签或镜像ID> "$COMPOSE_PROJECT"_app:latest
# dc build app
~~~

完成后启动并验证：

~~~bash
dc up -d db
dc up -d --no-build app
dc up -d --no-build caddy
dc ps
curl -fsS http://127.0.0.1/api/health
~~~

在浏览器完成验收前，保留 server-data.pre-restore-*、故障现场和 RESTORE_DIR。验收完成后再按变更单决定保留期限。恢复失败时停止进一步写入，保留现场并重新评估备份与目标版本；不要在未知状态下重复导入。

## 10. 日志、监控与数据库隧道

应用日志使用 JSON Lines，位于：

~~~text
server-data/logs/access.log
server-data/logs/error.log
server-data/logs/audit.log
server-data/logs/ops-alert-history.log
~~~

常用排查命令：

~~~bash
cd "$APP_DIR"
dc logs --tail=200 app
dc logs --tail=200 caddy
rg '<请求ID>' server-data/logs/access.log server-data/logs/error.log server-data/logs/audit.log
~~~

单个日志文件超过 10 MB 会轮转，但归档日志仍会占用 server-data 所在磁盘。容量巡检应覆盖备份、Docker 镜像、staging/rollback 目录和日志归档，而不只看 MySQL volume。

数据库维护使用项目内 SSH 隧道，在本地执行：

~~~bash
CLOUD_HOST=<服务器IP或域名> \
CLOUD_USER=<服务器用户，默认root> \
CLOUD_SSH_KEY=<私钥绝对路径> \
LOCAL_DB_PORT=3307 \
npm run cloud:db:tunnel
~~~

保持该终端开启，再从本地连接 127.0.0.1:3307。不要通过修改 Compose 端口绑定把数据库暴露到公网，也不要共享该隧道。

## 11. 域名、HTTPS 与代理头

当前 Caddyfile 通过 SITE_ADDRESS 选择 Caddy 站点地址。未设置时 Compose 注入 :80，适合公网 IP 的 HTTP 访问：

~~~text
http://<服务器IP或域名>/
~~~

使用真实域名 HTTPS 前，在服务器生产 .env 设置裸域名，不带协议或端口：

~~~dotenv
SITE_ADDRESS=example.com
TRUST_PROXY_HEADERS=1
# 仅在所有子域都永久启用 HTTPS 时使用：
# HSTS_HEADER=max-age=31536000; includeSubDomains
~~~

当前 app 只暴露在 Docker 网络内时，Caddy 可以作为可信的唯一反向代理；设置 TRUST_PROXY_HEADERS=1 后 app 能识别 Caddy 传递的原始 HTTPS 协议。

还应完成以下事项：

1. 为域名配置正确 A/AAAA 记录，并确认云安全组开放 80、443。
2. 按已备案/合规要求完成域名接入。
3. 保持 Caddyfile 中的 `{$SITE_ADDRESS}` 配置，不要只在服务器手工替换成域名。
4. 在服务器执行 Caddy 配置校验后才重启 Caddy。
5. 从外部验证证书、HTTP 到 HTTPS 重定向、登录 cookie 和静态资源。

~~~bash
dc run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
dc up -d --no-build caddy
~~~

若前面还有 CDN、负载均衡或多级代理，应先定义真实客户端 IP 和协议头的信任链。Compose 会把 ACCESS_COOKIE_SECURE 等变量传给 app，修改后仍需通过展开配置和外部登录验证确认实际行为。

## 12. 常见故障处置

### 12.1 SSH 和 HTTP 同时不可达

这是主机或网络问题，不应继续发起发布。依次从云控制台检查实例电源状态、串口/控制台、系统盘、CPU/内存、路由、安全组、公网 IP 是否变化和系统事件。SSH 网页远程连接（Workbench）走的也是 22 端口，此时应改用救援登录（VNC）或直接重启实例。

主机恢复后先执行：

~~~bash
ssh -i <私钥绝对路径> -o IdentitiesOnly=yes \
  <用户>@<服务器IP或域名> 'uptime; df -h; free -h'

cd /opt/random-token-studio/app
docker compose -p app ps
docker compose -p app logs --tail=200 app
curl -fsS http://127.0.0.1/api/health
~~~

小规格主机（含升不了配的 2GiB）恢复后，发带 host-guard 的版本即可自动加上限与巡检。MySQL 压力较高时可用 DB/App/Caddy=58%/32%/10%、`MYSQL_MAX_CONNECTIONS=60` 的方案，并保持 512MiB 宿主机预留。控制台打开宕机自启和站点监控；维护机拨测：

~~~bash
HEALTH_URL=https://<域名>/api/health SSH_HOST=<服务器IP> bash scripts/cloud-probe-health.sh
~~~

定时拨测通过 `OPS_ALERT_WEBHOOK_URL_FILE` 读取仅运维用户可读的 Webhook 地址，避免把凭据写入 crontab；故障恢复后会发送一次恢复通知。

如果中断发生在 staging build、正式目录同步之前，现网代码通常尚未切换；仍应检查容器状态和健康接口，而不是假设发布成功或失败后自动恢复。

### 12.2 app 非 healthy 或启动失败

~~~bash
dc ps
dc logs --tail=300 app
dc logs --tail=300 db
docker inspect "$(dc ps -q app)" --format '{{json .State.Health}}'
~~~

重点检查 .env 中 MySQL 密码、数据库健康、磁盘空间、迁移错误和 app 连接配置。不要通过删除 MySQL volume 来重试。

### 12.3 Caddy 502 或配置校验失败

~~~bash
dc run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
dc logs --tail=300 caddy
dc exec -T app node -e 'require("http").get("http://127.0.0.1:4174/api/health", r => process.exit(r.statusCode === 200 ? 0 : 1)).on("error", () => process.exit(1))'
~~~

先保证 app 内部健康，再处理 Caddy。若 Caddyfile 是本次改动的一部分，恢复已验证的配置后再重启 Caddy。

### 12.4 构建下载失败、极慢或服务器资源耗尽

检查 npm registry 连通性、磁盘、Docker 构建缓存和内存。不要为了腾空间运行带 --volumes 的清理命令。可在确认没有其他项目依赖 dangling 镜像后执行：

~~~bash
docker system df
docker image prune -f
~~~

若服务器长期不适合构建，应改为 CI 构建并推送带不可变 Git SHA tag 的镜像，服务器只拉取已验证镜像。该方案需要单独维护镜像仓库鉴权、tag 回滚策略和 Compose 的 APP_IMAGE 配置，不能只在现有 .env 临时填一个镜像名后假设安全生效。

### 12.5 公开健康检查成功但运维状态异常

/api/health 的 ok 主要反映 app、数据库和迁移可用。备份过期、磁盘阈值、异地备份失败等是运维告警，应在已登录状态下查看 /api/ops_status 或应用内运维面板，并检查 server-data/backup-status.json、server-data/remote-backup-status.json 和告警历史日志。

## 13. 发布完成清单

在关闭变更单前逐项确认：

- [ ] 已记录目标 Git SHA、操作者、发布时间和变更说明。
- [ ] 当前生产服务在发布前健康，且完整备份已生成并通过校验。
- [ ] staging 中的 Compose 配置和 app 镜像构建成功。
- [ ] .env、MySQL volume、server-data/ 和 backups 在切换中未被覆盖。
- [ ] app 容器内部健康检查通过。
- [ ] Caddy 配置校验通过，容器状态正常。
- [ ] 服务器本机与公网 /api/health 均返回 ok: true。
- [ ] 浏览器密码登录和关键业务操作完成冒烟验收。
- [ ] 关键日志、备份路径、回滚镜像和代码快照已记录。
- [ ] 旧 staging、快照和镜像仅在保留策略确认后清理。

对于常规发布，优先回到 npm run deploy:cloud。手动流程的价值是让每个会改变代码、容器、数据库或持久化文件的动作可见、可验证、可回退，而不是替代已有的自动保护。
