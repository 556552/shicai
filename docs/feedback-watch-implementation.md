# Apple Watch 反馈训练实现与验证

## 数据可靠性

- Watch 动作先写入 App Group 持久队列；默认最多 500 条，可通过共享偏好键 `feedback.watch.maximum-pending-actions.v1` 调整，上限 5000。
- 队列达到容量后拒绝新动作并明确提示，不会删除最早的未同步记录。
- 动作使用稳定 ID；服务端批接口 `sync_feedback_watch_actions` 在事务中按发生时间处理，重复提交不会产生重复事件。
- 已在其他设备完成、已删除或早于“清空历史”的动作由服务端作为终止状态确认，Watch 移除该动作并显示原因；网络错误继续指数退避重试。

## 混合同步

1. iPhone 使用已登录会话调用 `issue_feedback_watch_token`。
2. 服务端签发短时令牌；它只允许调用 `sync_feedback_watch_actions`。有效期默认 12 小时，可用 `FEEDBACK_WATCH_TOKEN_TTL_MS` 配置为 5 分钟至 7 天。
3. iPhone 通过 WatchConnectivity 传给 Watch，Watch 仅保存在本设备 Keychain。
4. HTTPS 可用时 Watch 直接同步；令牌过期、网络失败或服务端不可达时自动回退到配对 iPhone；两条路径都使用同一个幂等批接口。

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

## 最小验证

```bash
npm run check:commands
npx vitest run src/modules/feedbackTraining.test.ts src/modules/feedbackTrainingIntelligence.test.ts
node --test server/runtime/feedback-persistence.test.mjs
cd apple-client && xcodegen generate
npm run check:apple-native
```

正式发布前仍需在完整 Xcode 中，用真机覆盖：飞行模式、iPhone 不可达、服务器重启、令牌过期、低电量模式、后台通知动作、Handoff、重复点击与跨设备同时完成。
