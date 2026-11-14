# 服务器运维说明

## 访问地址

服务器入口由生产 `.env` 的 `SITE_ADDRESS` 决定：

```text
SITE_ADDRESS=:80          # 公网 IP 的 HTTP 入口
SITE_ADDRESS=example.com  # 真实域名，Caddy 自动签发 HTTPS 证书
```

未设置时 Compose 默认使用 `:80`。域名模式必须确认 A/AAAA 记录、80/443 入站规则和 CAA 策略允许 ACME；不要只在服务器手工修改 Caddyfile，因为标准发布会用仓库版本覆盖它。

## 部署

发布前先配置 `.env` 和 SSH 连接参数：

```bash
cp .env.example .env
CLOUD_HOST=<服务器IP或域名> CLOUD_SSH_KEY=<SSH key 路径> npm run deploy:cloud
```

发布使用固定脚本：

```bash
npm run deploy:cloud
```

脚本固定先在本机跑完整生产编译（`npm run deploy:preflight`），通过后才构建 `linux/amd64` 发布镜像并上传到服务器执行 `docker load`，然后完成发布前备份、健康检查、Caddy 校验和失败回滚。脚本会自动兼容 `docker-compose` 和 `docker compose`。不要手动在生产目录直接覆盖文件，除非是明确的紧急修复。预检不能通过环境变量跳过或替换。生产只采用 MySQL 8；`npm run build` 会跑 `check:mysql-sql`，SQLite 内存单测不能当生产 SQL 依据。

域名切换时先在服务器 `/opt/random-token-studio/app/.env` 设置 `SITE_ADDRESS=<真实域名>`，再执行发布。该文件会被后续发布保留；Caddyfile 本身必须受版本控制。

## 健康检查

基础健康检查：

```bash
curl -fsS http://<服务器IP或域名>/api/health
```

返回内容包含：

- `ok`：服务、数据库和磁盘空间是否整体可用。
- `service`：服务标识。
- `time`：服务端检查时间。
- `requestId`：本次请求编号，可和日志对应。

登录后的浏览器页面在 MySQL 页也可以查看服务器运维状态，包括最近备份时间、最近备份文件、恢复预检查记录、图片存储占用和日志位置。

如需主动告警，可配置 `OPS_ALERT_WEBHOOK_URL`。服务健康检查发现异常时会按 `OPS_ALERT_MIN_INTERVAL_MS` 做频控后发送 JSON 告警，请求超时可通过 `OPS_ALERT_TIMEOUT_MS` 配置（默认 5 秒）。

2GiB 单机升不了配时，发布会按主机内存给 MySQL/应用/Caddy 加上限（预留 512MiB 给系统和 SSH），把 InnoDB 目标限制在数据库容器约 60%，再按 MySQL 分配块向下对齐，并加固 sshd（OOM 免杀）、Docker 日志上限和 5 分钟巡检。MySQL 压力明显高于应用时，可配置 `DB_MEMORY_SHARE=58`、`APP_MEMORY_SHARE=32`、`CADDY_MEMORY_SHARE=10`、`MYSQL_MAX_CONNECTIONS=60`；`HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT` 默认在容器达到自身上限 90% 时告警，但不会重启仍健康的容器。可用 `HOST_GUARD_APPLY_LIMITS=0` 退出。

若 2GiB 主机的 Performance Schema 已长期占用明显内存，并持续让数据库触及容器上限，可设置 `MYSQL_PERFORMANCE_SCHEMA_ENABLED=OFF` 后重建数据库容器。此项会关闭低层 SQL 性能统计，但不影响应用读写、备份以及 `SHOW STATUS` / `SHOW VARIABLES` 基础检查；内存充足的环境继续保持默认 `ON`。

整机假死时服务器 cron 不会跑。维护机另装外网拨测：

```bash
HEALTH_URL=https://<域名>/api/health SSH_HOST=<服务器IP> npm run ops:probe:cron
```

告警地址不要直接写入 crontab；将地址单独保存为仅运维用户可读的 `0600` 文件，再通过 `OPS_ALERT_WEBHOOK_URL_FILE=/绝对路径/webhook-url` 安装。拨测从失败恢复时会发送一次 `probe_recovered` 通知。
macOS 若不允许 cron 读取桌面目录，可把拨测脚本复制到用户 Library 目录，并通过 `PROBE_SCRIPT_PATH=/绝对路径/cloud-probe-health.sh` 安装，无需给 cron 开放整个桌面。

控制台仍需安装云助手，并打开实例状态检查失败自动重启、站点监控 `/api/health`。`SSH_HOST` 只读 banner、不登录。

数据库连接默认限制为：建连 10 秒、获取连接 15 秒、单条查询 45 秒、连接池等待队列 200。可分别通过 `DB_CONNECT_TIMEOUT_MS`、`DB_ACQUIRE_TIMEOUT_MS`、`DB_QUERY_TIMEOUT_MS`、`DB_POOL_QUEUE_LIMIT` 调整。显式配置 `DB_PASSWORD_FILE` 后文件缺失或不可读会阻止启动，避免回退空密码；数据库配置损坏会使用上一份有效备份，没有有效备份时拒绝切换到默认空库。

HTTP 请求头、完整请求和空闲长连接默认分别限制为 15 秒、5 分钟和 5 秒，可通过 `HTTP_HEADERS_TIMEOUT_MS`、`HTTP_REQUEST_TIMEOUT_MS`、`HTTP_KEEP_ALIVE_TIMEOUT_MS` 调整。备份下载和恢复的客户端截止时间为 10 分钟。

## Web Push 出站地址

订阅在注册与每次投递时都会校验公网 HTTPS 地址，拒绝账号密码、内网、回环及保留地址；域名解析结果固定到当次连接，TLS 证书仍按原始主机名校验。默认只允许 443 端口，使用公网自托管推送服务时可在运行环境中设置 `WEB_PUSH_ALLOWED_PORTS=443,8443`；Compose 会从 `.env` 传入该配置。无需配置推送供应商白名单，端口配置也不会放开私网地址。

## 日志

浏览器服务会写入：

```text
server-data/logs/access.log
server-data/logs/error.log
server-data/logs/audit.log
server-data/logs/ops-alert-history.log
```

日志为 JSON Lines 格式。排查线上问题时优先按用户看到的“请求 ID”搜索：

```bash
grep '<请求ID>' server-data/logs/error.log
grep '<请求ID>' server-data/logs/access.log
```

访问日志包含请求方法、路径、状态码、耗时、IP 和 User-Agent。错误日志包含错误信息和堆栈。审计日志记录写操作命令、请求 ID、IP 和 User-Agent。告警历史记录 webhook 发送成功或失败。

单个日志文件超过 10MB 会自动轮转为带时间戳的归档文件。归档默认保留 30 天、每类最多 60 个且总计不超过 512MB；可通过 `LOG_RETENTION_DAYS`、`LOG_ARCHIVE_MAX_FILES`、`LOG_ARCHIVE_MAX_BYTES` 调整。日志写入和轮转按文件串行执行，避免并发轮转覆盖归档。

媒体一致性巡检会同时检查引用缺失、孤儿文件、文件大小和可用的 SHA-256 内容摘要；内容校验失败应从可信备份恢复或重新上传，不能只按文件大小判断正常。

## 备份

手动完整备份：

```bash
bash scripts/cloud-full-backup.sh
```

校验备份：

```bash
bash scripts/cloud-verify-backup.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

恢复前预检查：

```bash
bash scripts/cloud-restore-precheck.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

恢复演练会在全新的临时 MySQL 容器中导入并做表计数校验，并拒绝演练库与生产 `DB_NAME` 或 MySQL 系统库重名。容器无网络、无宿主挂载、无生产 volume，默认在成功或失败退出时删除；旧 SQL 中的 `USE`、全限定库名和 `DROP DATABASE` 不会接触生产实例：

```bash
bash scripts/cloud-restore-drill.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

安装定时备份：

```bash
BACKUP_CRON_SCHEDULE="30 3 * * *" BACKUP_INTERVAL_DAYS=14 bash scripts/cloud-install-backup-cron.sh
```

安装定时备份时会默认加一条每周恢复演练任务；用 `RESTORE_DRILL_CRON_SCHEDULE=disabled` 可关闭。完整备份默认每隔 14 天在 `03:30` 生成，日常检查未到周期时会立即退出。
完整备份成功后会按 `RETENTION_DAYS` 和 `BACKUP_KEEP_COUNT` 清理旧备份，再按 `RECYCLE_BIN_RETENTION_DAYS` 清理回收站。默认保留 14 天内最近 14 份完整备份；回收站清理设置为 `disabled` 可关闭。`0` 表示清空全部回收站，并且必须同时设置 `RECYCLE_BIN_PURGE_ALL=1`。
备份校验会在解包前拒绝绝对路径、`..`、非预期成员和链接/特殊文件。宿主机没有 Node 时会自动复用当前 `APP_IMAGE`，也可用 `BACKUP_NODE_IMAGE` 指定一个已下载的 Node 镜像；校验容器禁用网络且只有临时目录可写。媒体清理也会拒绝 `server-data/uploads/materials` 边界或任一父路径中的符号链接；实际 unlink 在仅挂载 `server-data`、无网络并按该目录 UID/GID 降权运行的临时容器中执行，将并发替换风险限制在该挂载边界内。

如需异地备份，设置 `BACKUP_REMOTE_DEST` 后再运行完整备份脚本；独立密钥可通过 `BACKUP_RSYNC_RSH` 配置。归档和校验文件固定为 `0600`，上传后会再按内容校验远端文件。脚本会写入 `server-data/remote-backup-status.json`，应用内运维面板会读取异地备份状态、`BACKUP_DIR` 下最近 20 个完整备份包和 `restore-drills.log` 最近记录。

## 回滚

`npm run deploy:cloud` 在发布失败时会自动尝试恢复发布前代码和 Docker 镜像。若需要人工回滚，先确认：

- 最近一次完整备份可校验通过。
- 当前容器状态和日志已保存。
- Caddy 配置仍然指向预期的 IP 或域名入口。

不要直接删除生产数据目录；恢复前先运行 `cloud-restore-precheck.sh`。
