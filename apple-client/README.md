# 蓍蔡 Apple 原生客户端

该目录提供 macOS、iPhone 与 iPad 的共享 SwiftUI 客户端。界面使用 Apple 系统控件，不嵌入现有 React 页面；业务数据继续通过项目现有命令 API 与 SQLite/MySQL 服务读写，避免形成第二套业务实现。

## 工程生成

1. 安装并选择与 SDK 匹配的完整 Xcode。
2. 安装 XcodeGen。
3. 在本目录执行 `xcodegen generate`。
4. 使用生成的 `ShicaiApple.xcodeproj` 构建 `ShicaiMac` 或 `ShicaiMobile` scheme。

直接使用 Swift Package 时，可构建 `ShicaiMac` executable，并复用 `ShicaiAppleUI` library。macOS 调试默认从仓库的 `src-tauri/resources/local-service.mjs` 启动服务；归档构建会把独立 Node 运行时和服务 bundle 放入 App 资源目录。iPhone/iPad 在“设置”中连接部署好的 HTTPS 服务。

## 配置

macOS 调试支持以下环境变量：

- `SHICAI_LOCAL_SERVICE_BUNDLE`：本地服务 bundle 路径。
- `SHICAI_NODE_RUNTIME`：Node 22+ 可执行文件路径。
- `SHICAI_DATA_DIR`：桌面数据与备份的根目录。

命令注册表由 `scripts/generate-apple-command-contract.mjs` 从现有后端契约生成，禁止手工维护两份命令列表。

## 原生 UI 与像素验收

`npm run test:apple-native:macos` 和 `npm run test:apple-native:simulators` 会在标准、深色两种外观下覆盖九个核心页面。每张页面元素截图都作为 `baseline-candidate__*.png` 写入 `.xcresult`；测试结果默认位于 `build/apple-test-results`。

首次建立或有意更新基线时：

1. 使用 `APPLE_RECORD_PIXEL_BASELINES=1` 运行两组原生测试。
2. 在 Xcode 测试报告中逐张检查设备、系统版本、布局、文字与无障碍表现。
3. 执行 `npm run approve:apple-pixel-baselines -- <测试结果目录>`，将明确批准的候选复制到 `UITests/Baselines`。
4. 使用 `APPLE_REQUIRE_PIXEL_BASELINES=1` 重跑测试。

比较器直接检查 RGBA 物理像素，默认不允许颜色通道差异或变化像素；只允许在 ±1 px 内寻找最佳锚点。`SHICAI_PIXEL_CHANNEL_TOLERANCE`、`SHICAI_PIXEL_MAX_CHANGED_RATIO` 与 `SHICAI_PIXEL_MAX_ANCHOR_SHIFT` 只用于经审批的跨系统渲染策略，正式发布始终要求基线存在。
