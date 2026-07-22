# 蓍蔡 Apple 原生客户端

该目录提供 macOS、iPhone 与 iPad 的共享 SwiftUI 客户端。界面使用 Apple 系统控件，不嵌入现有 React 页面；业务数据继续通过项目现有命令 API 与 SQLite/MySQL 服务读写，避免形成第二套业务实现。

## 工程生成

1. 安装并选择与 SDK 匹配的完整 Xcode。
2. 安装 XcodeGen。
3. 在本目录执行 `xcodegen generate`。
4. 使用生成的 `ShicaiApple.xcodeproj` 构建 `ShicaiMac` 或 `ShicaiMobile` scheme。

直接使用 Swift Package 时，可构建 `ShicaiMac` executable，并复用 `ShicaiAppleUI` library。macOS 调试默认从仓库的 `src-tauri/resources/local-service.mjs` 启动服务；归档构建会把独立 Node 运行时和服务 bundle 放入 App 资源目录。iPhone/iPad 在“设置”中连接部署好的 HTTPS 服务。

macOS 与 iPad 的每个窗口创建独立 `WorkspaceStore`，导航状态通过 `SceneStorage` 按场景恢复；macOS 窗口只共享一个 `DesktopServiceController`，避免为同一数据库重复启动 sidecar。iOS 的嵌套 ATS、多窗口、启动和方向信息由 XcodeGen 生成正式 Info.plist，不依赖可能被 Xcode 忽略的自定义构建设置。

## 配置

macOS 调试支持以下环境变量：

- `SHICAI_LOCAL_SERVICE_BUNDLE`：本地服务 bundle 路径。
- `SHICAI_NODE_RUNTIME`：Node 22+ 可执行文件路径。
- `SHICAI_DATA_DIR`：桌面数据与备份的根目录。

命令注册表由 `scripts/generate-apple-command-contract.mjs` 从现有后端契约生成，禁止手工维护两份命令列表。

`Configuration/command-coverage.json` 逐项说明不能直接从 Apple App 调用的兼容命令如何由系统文件面板、ZIP HTTP 端点、原生 sidecar 控制器、分页接口或服务端队列替代，并绑定可检查的源码证据。`check:apple-native` 要求后端契约中的每个命令必须是原生直连或有且只有一条有效替代记录；新增命令、失效证据和已经转为直连的过期记录都会阻断发布。

访问 token 过期时，`BackendClient` 会使用当前进程内的会话密码重新认证一次，再重放尚未进入服务端处理的 401 请求；普通命令、媒体/备份下载和 ZIP 恢复共用该边界，失败后仍返回带请求 ID 的原始错误。会话密码不会写入客户端日志，iOS 的持久凭据仍只存放在 Keychain。

## 原生资源与隐私

`npm run generate:apple-assets` 从项目矢量品牌标识生成 macOS、iPhone、iPad 和 App Store Marketing 的完整 AppIcon 槽位。macOS 保留品牌圆角透明区域，iOS/iPadOS 使用不透明底板并交由系统应用图标蒙版裁切；`npm run check:apple-assets` 会检查每张 PNG 的物理像素与 iOS alpha 通道。

`Resources/PrivacyInfo.xcprivacy` 随两个 target 一起打包，当前只声明应用偏好设置所需的 `UserDefaults` 必需理由，不声明跟踪或开发者收集的数据。若发行方引入遥测、分析 SDK，或由发行方控制的服务收集用户数据，必须在送审前按实际数据流更新隐私清单与 App Store Connect 隐私标签。

## 原生 UI 与像素验收

`npm run test:apple-native:macos` 和 `npm run test:apple-native:simulators` 默认在标准、深色两种外观下覆盖九个核心页面。模拟器矩阵分别固定 iPhone 竖屏、iPhone 横屏、iPad 常规横屏和 iPad 紧凑横屏；紧凑布局只在 DEBUG 测试进程中通过 SwiftUI 公开 `horizontalSizeClass` 注入，生产构建始终使用系统真实窗口环境。正式发布自动扩展为标准、深色、高对比度、减少透明度、减少动态效果和无障碍大字体六种变体；大字体使用 SwiftUI 公开 `dynamicTypeSize`，其他辅助外观通过测试进程启动首选项触发，不使用下划线私有 API。每个设备首个常规布局运行完整单元、UI、启动性能和系统无障碍审计，其余布局/外观只重跑视觉套件。每张页面元素截图都作为 `baseline-candidate__*.png` 写入 `.xcresult`；测试结果默认位于 `build/apple-test-results`。

自动化同时要求测试夹具工作区在 8 秒内可交互、10,000 条素材 `WorkspaceSnapshot` 在 1.5 秒内建立，并将 `XCTApplicationLaunchMetric`、`XCTClockMetric` 与 `XCTMemoryMetric` 写入 `.xcresult`。受控硬件如需收紧预算，可分别设置 `SHICAI_UI_INTERACTIVE_MAX_SECONDS` 与 `SHICAI_WORKSPACE_SNAPSHOT_MAX_SECONDS`；正式发布不得提高预算来掩盖回退。

首次建立或有意更新基线时：

1. 使用 `APPLE_RECORD_PIXEL_BASELINES=1` 运行两组原生测试。
2. 执行 `npm run review:apple-pixel-baselines -- <测试结果目录>`，生成包含清单、哈希和 `index.html` 的持久审核包。
3. 在 Xcode 测试报告和审核包中逐张检查设备、系统版本、布局、文字与无障碍表现。
4. 执行 `npm run approve:apple-pixel-baselines -- <审核包目录> --reviewer "<审核人>" --note "<设计/产品审核依据>"`。工具只接受当前 Git 提交生成且哈希未变化的审核包，并把审核记录写入 `UITests/Baselines/approval-manifest.json`。
5. 使用 `APPLE_REQUIRE_PIXEL_BASELINES=1` 重跑测试。

比较器直接检查 RGBA 物理像素，默认不允许重叠区域出现颜色通道差异或变化像素；只允许在 ±1 px 内寻找最佳锚点，偏移后不把非重叠边缘误算为内容差异。`SHICAI_PIXEL_CHANNEL_TOLERANCE`、`SHICAI_PIXEL_MAX_CHANGED_RATIO` 与 `SHICAI_PIXEL_MAX_ANCHOR_SHIFT` 只用于经审批的跨系统渲染策略，正式发布始终要求基线存在。

## 正式发布

`Signed Apple Native Release` 工作流只允许从受保护的 `apple-production` 环境手动触发。它导入短期 CI keychain、Developer ID 与 Apple Distribution 证书、iOS provisioning profile、App Store ExportOptions 及 App Store Connect API key，然后执行完整测试、通用 macOS 归档、签名、公证、staple、Gatekeeper 验证和 iPhone/iPad IPA 导出。

`apple-production` 环境需要配置以下 Base64 或文本 Secrets：

- macOS：`APPLE_MAC_CERTIFICATE_P12`、`APPLE_MAC_CERTIFICATE_PASSWORD`、`APPLE_MAC_SIGNING_IDENTITY`。
- iOS/iPadOS：`APPLE_IOS_CERTIFICATE_P12`、`APPLE_IOS_CERTIFICATE_PASSWORD`、`APPLE_IOS_PROVISIONING_PROFILE`、`APPLE_IOS_EXPORT_OPTIONS`。
- 公证：`APPLE_NOTARY_KEY_P8`、`APPLE_NOTARY_KEY_ID`、`APPLE_NOTARY_ISSUER_ID`。
- 团队：`APPLE_DEVELOPMENT_TEAM`。

五个文件型 Secret 必须保存原始文件的 Base64：两个 `.p12`、`.mobileprovision`、ExportOptions `.plist` 和 App Store Connect `.p8`。环境应启用 required reviewers，防止未经复核的签名发布。

内嵌 Node 版本与两个官方压缩包 SHA-256 固定在 `Configuration/node-runtime.json`。发布阶段分别下载 arm64、x64 产物并用 `lipo` 合成通用 runtime；Node 只授予 V8 所需的 `com.apple.security.cs.allow-jit` Hardened Runtime 例外，不关闭 library validation 或可执行内存保护。任一校验和、架构、签名、公证状态或批准像素基线不满足，发布立即失败。`release-manifest.json` 的公证状态和提交 ID 直接来自 `notarytool --output-format json`，不使用硬编码成功值。

CI 使用 GitHub Run Number 作为不可重复的 `CURRENT_PROJECT_VERSION`。归档和 IPA 会再次核对 Bundle ID、版本/构建号、最低系统、iPhone/iPad 设备族、多窗口与 ATS 信息、AppIcon、隐私清单、dSYM、sidecar 及签名。每次发布使用隔离的测试目录；`release-manifest.json` v3 记录两个产品与最终产物的 SHA-256，并把包含全部 `.xcresult`、批准清单及基线 PNG 的 `AppleNativeTestEvidence.tar.gz`，以及来源提交、Xcode 版本和 5 种布局 × 6 种外观/辅助功能 × 9 个核心页面（270 张）的完整覆盖绑定到同一 provenance attestation。
