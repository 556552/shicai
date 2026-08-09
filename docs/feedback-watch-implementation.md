# Apple Watch 反馈训练实现与验证

## 数据可靠性

- Watch 动作先写入 App Group 原子文件队列；`NSFileCoordinator` 与进程内锁共同保护 Watch App、组件、通知和 App Intent 的并发读改写。默认最多 500 条，可通过共享偏好键 `feedback.watch.maximum-pending-actions.v1` 调整，上限 5000。
- 队列达到容量后拒绝新动作并明确提示，不会删除最早的未同步记录。
- 动作使用稳定 ID；服务端批接口 `sync_feedback_watch_actions` 在事务中按发生时间处理，重复提交不会产生重复事件。
- 已在其他设备完成、已删除或早于“清空历史”的动作由服务端作为终止状态确认，Watch 移除该动作并显示原因；网络错误继续指数退避重试。

## 混合同步

1. iPhone 使用已登录会话调用 `issue_feedback_watch_token`。
2. 服务端按设备签发可跨实例验证的短时签名令牌；它只允许调用 `sync_feedback_watch_actions`。有效期默认 12 小时，可用 `FEEDBACK_WATCH_TOKEN_TTL_MS` 配置为 5 分钟至 7 天。多实例部署必须为全部实例配置相同且不少于 32 个随机字符的 `FEEDBACK_WATCH_TOKEN_SECRET`。
3. iPhone 通过 WatchConnectivity 传给 Watch，Watch 仅保存在本设备 Keychain。
4. HTTPS 可用时 Watch 直接同步；令牌过期、网络失败或服务端不可达时自动回退到配对 iPhone；两条路径都使用同一个幂等批接口。
5. 表盘、Siri 与快捷指令保存后立即尝试直连；失败的动作保留在原子队列，Watch App 每 30 秒触发一次受退避策略约束的重试。

HTTP 地址只用于本地开发并始终走 iPhone 回退。Watch 独立直连强制 HTTPS，重定向也必须保持同源，避免令牌泄漏。

## 训练语义

- Watch 的“达成 / 部分 / 未达成”只生成 `result_marker`，用于降低捕捉成本。
- iPhone 与 Web 会停留在“真实证据”步骤，要求补充可观察事实后才允许校准；敏感模式只保存结构。
- 通知上的“有效 / 部分有效 / 无效”同样进入幂等批接口，不绕开状态校验。
- 提醒和教练本身可被评价；这些元反馈保留在历史中，连续负面评价会引导用户降低提醒或教练强度。

## Apple 平台入口

- Handoff 精确携带反馈闭环 ID，iPhone 会打开对应历史卡片。
- `shicai://feedback?loopId=...` 支持组件、Spotlight 与深链接。
- App Intent `CaptureCurrentFeedbackSignalIntent` 可用于 Siri、快捷指令和 Action Button。
- Watch 复杂功能保持在 iPhone；组件只提供待验证数量与一次轻量捕捉。
- iPhone 不可达时，Watch 根据投影中的下一条验证时间自行登记本地通知；iPhone 恢复可达后取消 Watch 本地计划，避免重复提醒。
- Watch“同步诊断”展示待同步、重试、最早记录与最近成功时间；访问控制页可识别并单独撤销 `feedback-watch` 会话。
- 服务端为每块 Watch 保存独立设备会话、最近通道、同步次数和不含训练正文的队列健康摘要；服务器重启不会让仍有效的签名令牌失效。
- 队列文件包含 SHA-256 完整性校验与独立恢复副本；主文件损坏时自动恢复并在同步诊断显示恢复次数。
- iPhone 成功登记提醒后向 Watch 发布有限期提醒租约，Watch 只安排租约之后的安全兜底，降低双设备重复提醒概率。
- 反馈专项归档使用游标分块覆盖完整服务器历史，Web 与 Apple 客户端支持完整性校验和可选密码加密。
- Web 和 Apple 原生反馈中心均支持版本化 JSON 导入导出；个人能力页提供 Wilson 区间、个人基线及至少 A/B 各 3 次的 N-of-1 对照实验。

## 最小验证

```bash
npm run check:commands
npx vitest run src/modules/feedbackTraining.test.ts src/modules/feedbackTrainingIntelligence.test.ts
node --test server/runtime/feedback-persistence.test.mjs
cd apple-client && xcodegen generate
npm run check:apple-native
```

正式发布前仍需在完整 Xcode 中，用真机覆盖：飞行模式、iPhone 不可达、服务器重启、令牌过期、低电量模式、后台通知动作、Handoff、重复点击与跨设备同时完成。
