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

脚本默认先在本机跑完整生产编译（`npm run deploy:preflight`），通过后才构建 `linux/amd64` 发布镜像并上传到服务器执行 `docker load`，然后完成发布前备份、健康检查、Caddy 校验和失败回滚。脚本会自动兼容 `docker-compose` 和 `docker compose`。不要手动在生产目录直接覆盖文件，除非是明确的紧急修复。不要设 `DEPLOY_PREFLIGHT=0` 硬闯。生产只采用 MySQL 8；`npm run build` 会跑 `check:mysql-sql`，SQLite 内存单测不能当生产 SQL 依据。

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

小规格机器（例如 2GiB）建议在 SSH 恢复后安装宿主机防护，给容器加上限，避免 MySQL/应用把 SSH 一起拖死：

```bash
cd /opt/random-token-studio/app
bash scripts/cloud-host-guard.sh status
bash scripts/cloud-host-guard.sh apply-limits --restart
bash scripts/cloud-install-host-guard-cron.sh
```

上限按当前主机内存计算，并预留 `HOST_MEMORY_RESERVE_MIB`（默认 512MiB）给系统和 SSH。未写入 `COMPOSE_FILE` 时默认 Compose 不加内存上限，避免影响内存充裕的部署。

公开健康接口在整机假死时也不会响应。请在维护机或独立拨测机上另设外网探活（不要写死单一域名）：

```bash
HEALTH_URL=https://<域名>/api/health SSH_HOST=<服务器IP> npm run ops:probe
```

`SSH_HOST` 只读 banner、不登录。连续失败可通过同一套 `OPS_ALERT_WEBHOOK_URL` 告警。

数据库连接默认限制为：建连 10 秒、获取连接 15 秒、单条查询 45 秒、连接池等待队列 200。可分别通过 `DB_CONNECT_TIMEOUT_MS`、`DB_ACQUIRE_TIMEOUT_MS`、`DB_QUERY_TIMEOUT_MS`、`DB_POOL_QUEUE_LIMIT` 调整。显式配置 `DB_PASSWORD_FILE` 后文件缺失或不可读会阻止启动，避免回退空密码；数据库配置损坏会使用上一份有效备份，没有有效备份时拒绝切换到默认空库。

HTTP 请求头、完整请求和空闲长连接默认分别限制为 15 秒、5 分钟和 5 秒，可通过 `HTTP_HEADERS_TIMEOUT_MS`、`HTTP_REQUEST_TIMEOUT_MS`、`HTTP_KEEP_ALIVE_TIMEOUT_MS` 调整。备份下载和恢复的客户端截止时间为 10 分钟。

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

恢复演练会恢复到临时库并做表计数校验：

```bash
bash scripts/cloud-restore-drill.sh /opt/random-token-studio/backups/random_token_studio_full-YYYYmmdd-HHMMSS.tar.gz
```

安装定时备份：

```bash
BACKUP_CRON_SCHEDULE="30 3 * * *" BACKUP_INTERVAL_DAYS=14 bash scripts/cloud-install-backup-cron.sh
```

安装定时备份时会默认加一条每周恢复演练任务；用 `RESTORE_DRILL_CRON_SCHEDULE=disabled` 可关闭。完整备份默认每隔 14 天在 `03:30` 生成，日常检查未到周期时会立即退出。
完整备份成功后会按 `RETENTION_DAYS` 和 `BACKUP_KEEP_COUNT` 清理旧备份，再按 `RECYCLE_BIN_RETENTION_DAYS` 清理回收站。默认保留 14 天内最近 14 份完整备份；回收站清理设置为 `disabled` 可关闭。

如需异地备份，设置 `BACKUP_REMOTE_DEST` 后再运行完整备份脚本。脚本会写入 `server-data/remote-backup-status.json`，应用内运维面板会读取异地备份状态、`BACKUP_DIR` 下最近 20 个完整备份包和 `restore-drills.log` 最近记录。

## 回滚

`npm run deploy:cloud` 在发布失败时会自动尝试恢复发布前代码和 Docker 镜像。若需要人工回滚，先确认：

- 最近一次完整备份可校验通过。
- 当前容器状态和日志已保存。
- Caddy 配置仍然指向预期的 IP 或域名入口。

不要直接删除生产数据目录；恢复前先运行 `cloud-restore-precheck.sh`。
