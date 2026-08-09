# 反馈系统生产就绪说明

## 已实现边界

- Web/PWA、桌面、iPhone 与 Apple Watch 共享同一份结构化反馈事件；删除使用跨设备墓碑，归档支持加密、校验、分页快照和原子分块恢复。
- 服务端反馈提醒每 15 分钟检查一次。提醒遵守设备时区、安静时段、显式“太早/太晚”评价、教练模式预算和滚动 24 小时预算。
- `feedback_notification_deliveries` 只保存订阅哈希、闭环 ID、送达状态和错误，不保存训练正文、Push 密钥或设备身份。临时错误指数退避，失效订阅自动停用，日志默认保留 180 天，可通过 `FEEDBACK_NOTIFICATION_LOG_DAYS` 配置为 30–730 天。
- 长期效果使用 12 周校准序列、个人前后基线、Wilson 区间和预注册 N-of-1 对照实验；样本不足时不输出确定结论。
- 治理页公开算法卡、数据说明、版本、回滚、匿名研究导出，以及构念效度、评分者一致性、测量等价、A/A、MRT、N-of-1、30/90/180 天 RCT、子群体伤害和外部复现协议的真实状态。标记为“已规划”或“采集中”的协议不等同于已取得外部科学结论。
- 原生发布门禁覆盖 Privacy Manifest、VoiceOver、Dynamic Type、减少动态效果、英文系统语言、20,000 条反馈历史、备份恢复和真实设备证据。

## 上线验证

```bash
npm test
npm run build
npm run check:apple-release:source
npm run check:apple-real-device-evidence
```

真实设备证据必须绑定当前提交 SHA，并由执行人与独立复核人签名。没有 Apple Developer 证书、App Store Connect 记录、真机和人工证据时，源码门禁通过不等同于已经上架。

## TestFlight

在 GitHub 的 `apple-production` Environment 配置签名、公证、真实设备证据及 `APPLE_CONNECT_KEY_P8`、`APPLE_CONNECT_KEY_ID`、`APPLE_CONNECT_ISSUER_ID`。手动运行 `Signed Apple Native Release`，只有显式选择 `upload_to_testflight` 才会验证并上传 IPA；普通签名构建不会产生外部分发副作用。
