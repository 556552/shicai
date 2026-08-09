# Apple 原生发布验收清单

本清单只记录真实 App、真实设备和真实签名产物。未附证据的项目不得标记完成。

正式发布还必须把本清单的机器可读 JSON 证据以 Base64 写入 `APPLE_REAL_DEVICE_EVIDENCE`，内容包含当前完整提交 SHA、不同的执行人/复核人、测试时间，以及 `scripts/check-apple-real-device-evidence.mjs` 规定的设备和场景。发布脚本会强制验证，不能用模拟器结果替代真机证据。

## 构建与契约

- [ ] `npm run check:backend-parity` 通过。
- [ ] `npm run check:apple-native:release` 在匹配 SDK 的完整 Xcode 上通过。
- [ ] macOS、iPhone、iPad、Apple Watch 与 Watch Widget scheme 的 Release build、单元测试和 Watch UI 测试通过。
- [ ] 本次 `CURRENT_PROJECT_VERSION` 为正整数且未在 App Store Connect 使用过，Archive 与发布清单中的版本/构建号一致。
- [ ] `npm run check:apple-assets` 通过，所有 AppIcon 槽位像素正确，iOS/iPadOS 图标不含 alpha 通道。
- [ ] Archive 中包含有效 `PrivacyInfo.xcprivacy`，声明与本次发行的真实数据流、SDK 和 App Store Connect 隐私标签一致。
- [ ] macOS 与 iOS/iPadOS XCUITest 全部通过，测试结果包已归档。
- [ ] `APPLE_REQUIRE_PIXEL_BASELINES=1` 下标准、深色、高对比度、减少透明度、减少动态效果和无障碍大字体的九个核心页面全部通过。
- [ ] 1900–2100 节气数据生成检查和四柱金标向量全部通过。

## 视觉与无障碍证据

- [ ] macOS 标准、深色、提高对比度、减少透明度截图齐全。
- [ ] iPhone 竖屏/横屏与 iPad 常规分栏/紧凑窗口四套自动化截图齐全，并附真实 iPad 多任务窗口复核证据。
- [ ] iPad 多窗口场景可同时打开、恢复且不会共享错误的导航状态。
- [ ] Dynamic Type、VoiceOver、键盘完全访问与减少动态效果通过。
- [ ] 原生截图对批准基线的物理像素锚点偏差不超过 1 px；差异必须逐项审批。
- [ ] `approval-manifest.json` 覆盖全部基线 PNG，候选哈希、来源提交、Xcode 版本、审核人和审核依据完整且可复核。
- [ ] 截图、`.xcresult`、设备型号、系统版本和提交 SHA 可互相追溯。

## 性能与稳定性证据

- [ ] 冷启动、首次可交互、生成、搜索、素材分页和大文件导入达到发布预算。
- [ ] 10,000 条素材的 `WorkspaceSnapshot` 时钟与峰值内存指标已归档，背景缩略图并发加载无主线程阻塞。
- [ ] Instruments 的 hangs、leaks、energy 与 memory 报告无 P0/P1。
- [ ] 本地 sidecar 异常退出、磁盘不足、断网、认证过期与数据库迁移恢复路径通过。

## 签名与分发

- [ ] macOS App 和内嵌 `node-runtime` 均使用 Hardened Runtime 正确签名。
- [ ] `node-runtime` 通过 `lipo -verify_arch arm64 x86_64`，两个上游压缩包 SHA-256 与固定配置一致。
- [ ] `codesign --verify --deep --strict` 和 Gatekeeper `spctl` 通过。
- [ ] Apple Notary Service 接受产物，ticket 已 staple 并验证。
- [ ] iPhone/iPad Archive 使用正确 Team、Bundle ID、Provisioning Profile 和导出方式。
- [ ] 需要进入 TestFlight 时，以 `upload_to_testflight=true` 手动启动签名工作流；专用 App Store Connect API 密钥完成 IPA 校验与上传，构建处理完成后再分配测试组。
- [ ] `release-manifest.json` 同时包含 macOS ZIP、IPA、字节数、SHA-256 与提交 SHA。
- [ ] `release-manifest.json` v3 包含隔离测试证据归档和像素批准清单的 SHA-256、30 个 `.xcresult` 路径，以及 5 种布局 × 6 种外观/辅助功能 × 9 个核心页面的 270 张批准基线；证据包同时携带清单与 PNG，并与产品一起完成 provenance attestation。
- [ ] `release-manifest.json` 中的公证 ID 与状态来自本次 `notarytool` JSON，状态为 `Accepted`。
- [ ] macOS 与 iOS Archive 验证器确认 Bundle ID、最低系统、AppIcon、隐私清单、dSYM、sidecar 和 iPad 多窗口元数据均存在。

## 真实设备矩阵

- [ ] Apple Silicon macOS 当前主版本与 N-1。
- [ ] Intel macOS（若仍在支持矩阵）。
- [ ] 小屏 iPhone、主流 iPhone、最大尺寸 iPhone。
- [ ] 11 英寸与 13 英寸 iPad，多任务和外接键盘。
- [ ] TestFlight 在配对 iPhone 与 Apple Watch 上完成首次安装、升级、卸载后重装和组件添加。
- [ ] Apple Watch 41/42 mm 与 45/46/49 mm 尺寸完成轻量捕捉、结果标记、通知动作、Handoff、Siri、快捷指令和表盘复杂功能验收。
- [ ] 飞行模式、iPhone 关机或不可达、Watch 独立 Wi-Fi/蜂窝、服务器重启、令牌过期/撤销、低电量模式和后台通知动作全部通过。
- [ ] Watch App、表盘 App Intent 与通知动作并发写入不会丢失；重复点击、跨设备同时完成和清空历史后离线重放均得到确定终止状态。
- [ ] 同步诊断中的待同步、重试、最早记录和最近成功时间与服务端历史一致，最长离线恢复演练不少于 24 小时。
- [ ] Web Push 临时失败会退避重试、失效订阅会停用、同一闭环不会重复送达，轻柔/平衡/积极模式的滚动 24 小时预算分别受控。
- [ ] 20,000 条反馈历史下收件箱、轨迹、归档导出、删除和恢复路径可用；英文系统语言下核心反馈与 Watch 操作无截断或未本地化关键动作。

发布负责人：__________  复核人：__________  提交 SHA：__________  日期：__________
