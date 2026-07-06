# 服务器运维说明

## 访问地址

服务器访问地址由部署域名或 `CLOUD_HOST` 决定，例如：

```text
http://<服务器IP或域名>/
```

不购买域名时不要使用 HTTPS 或 `sslip.io` 作为正式入口；浏览器如果缓存了旧 HTTPS 跳转，可以清理站点数据后重新打开 HTTP 地址。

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

脚本会执行上传、Docker 构建、发布前备份、健康检查、Caddy 校验和失败回滚。脚本会自动兼容 `docker-compose` 和 `docker compose`。不要手动在生产目录直接覆盖文件，除非是明确的紧急修复。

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

如需主动告警，可配置 `OPS_ALERT_WEBHOOK_URL`。服务健康检查发现异常时会按 `OPS_ALERT_MIN_INTERVAL_MS` 做频控后发送 JSON 告警。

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

单个日志文件超过 10MB 会自动轮转为带时间戳的归档文件，避免长期运行时日志无限增长。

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
BACKUP_CRON_SCHEDULE="17 3 * * *" bash scripts/cloud-install-backup-cron.sh
```

安装定时备份时会默认加一条每周恢复演练任务；用 `RESTORE_DRILL_CRON_SCHEDULE=disabled` 可关闭。
完整备份成功后会按 `RECYCLE_BIN_RETENTION_DAYS` 清理回收站，默认跟随 `RETENTION_DAYS`；设置为 `disabled` 可关闭。

如需异地备份，设置 `BACKUP_REMOTE_DEST` 后再运行完整备份脚本。脚本会写入 `server-data/remote-backup-status.json`，应用内运维面板会读取异地备份状态、`BACKUP_DIR` 下最近 20 个完整备份包和 `restore-drills.log` 最近记录。

## 回滚

`npm run deploy:cloud` 在发布失败时会自动尝试恢复发布前代码和 Docker 镜像。若需要人工回滚，先确认：

- 最近一次完整备份可校验通过。
- 当前容器状态和日志已保存。
- Caddy 配置仍然指向 HTTP 入口。

不要直接删除生产数据目录；恢复前先运行 `cloud-restore-precheck.sh`。
