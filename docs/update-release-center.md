# 更新与发布中心

更新中心采用“共享发布清单 + 服务端策略 + 外部不可变部署”的通用方案。应用负责检查、通道选择、兼容提示、延迟窗口、迁移预检和更新前数据备份；云端代码切换仍由 `scripts/cloud-deploy.sh` 完成，避免运行中的容器自行覆盖程序文件。

## 发布清单

通过 `APP_UPDATE_MANIFEST_URL` 配置 HTTPS JSON 地址。清单可同时发布稳定版与测试版：

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-07-30T08:00:00.000Z",
  "channels": {
    "stable": {
      "version": "1.4.0",
      "publishedAt": "2026-07-30T08:00:00.000Z",
      "notes": ["新增更新与发布中心", "优化数据迁移预检"],
      "notesUrl": "https://example.com/releases/1.4.0",
      "downloadUrl": "https://example.com/downloads/1.4.0",
      "sizeBytes": 125829120,
      "sha256": "64-character-sha256",
      "minimumClientVersion": "1.2.0",
      "maximumClientVersion": "2.0.0",
      "minimumCloudVersion": "1.2.0",
      "maximumCloudVersion": "2.0.0",
      "minimumSchemaVersion": 40,
      "targetSchemaVersion": 42,
      "rollbackCompatible": true
    },
    "beta": {
      "version": "1.5.0-beta.1",
      "publishedAt": "2026-07-30T08:00:00.000Z",
      "notes": ["测试下一版迁移流程"]
    }
  }
}
```

未配置清单服务时，仍可用 `APP_LATEST_VERSION` 与 `APP_RELEASE_NOTES_URL` 提供单版本提示。生产环境清单必须使用 HTTPS；本机开发允许 localhost HTTP。

## 策略与升级准备

管理员可在“系统设置 → 高级 → 更新与发布中心”配置：

- 自动检查及 1 小时至 7 天检查间隔。
- 稳定版或测试版通道。
- 发布后延迟 0 至 90 天再向当前部署开放。
- 更新前完整 ZIP 备份、媒体文件范围及保留份数。
- 失败自动回滚策略。

“迁移预检”会同时检查发布可用性、客户端/云端版本范围、数据库连接、迁移版本、磁盘空间、备份和回滚条件。“准备升级”只在没有阻断项时执行，并在启用策略后生成、校验更新前备份。

## 云端发布

`npm run deploy:cloud` 默认：

- `BACKUP_BEFORE_DEPLOY=1`：切换前执行完整备份。
- `AUTO_ROLLBACK=1`：健康检查或 Caddy 校验失败后恢复代码与镜像回滚点。
- `RELEASE_CHANNEL=stable`：记录发布通道，可设为 `beta`。
- `ADMIN_UPGRADE_NOT_BEFORE=<ISO 时间>`：在管理员维护窗口前拒绝执行部署。

这些值都能通过环境变量覆盖。若发布包含不可逆数据库迁移，应在清单中设置 `rollbackCompatible: false`，保留完整备份并准备数据库恢复流程。
