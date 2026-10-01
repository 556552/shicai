# 原生 Apple UI / 像素专项检查（2026-10-01）

仓库基线：`a71f84b36da877cccdd4a06a015875c32a3cd327`。本分工没有修改仓库。所有文件位置相对于 `/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio`。

## 验证范围和边界

- 已读 AGENTS、Apple 客户端 README、UI 治理和既有像素报告；检索了 43 份 Swift 源码，重点检查结果展示、素材/图片、反馈、全局搜索、Watch、Widget、颜色资源与原生测试链。
- 环境复核更新：当前 `xcode-select -p` 已为 `/Applications/Xcode.app/Contents/Developer`，`/Applications/Xcode.app` 已存在；`xcrun simctl list devices available` 因尚未同意 Xcode license 以 69 退出。最初检查时工具链尚是 CommandLineTools，但该状态已经变化，不再作为当前结论。未接受协议、未运行 sudo、未更改 Xcode 选择、未安装工具、未运行完整构建。
- 现有 `.build/native-audit` 是数据/可靠性 harness，不是可用的 App 视觉产物；仓库 `build/apple-test-results` 没有可读取的原生 xcresult。
- 因此以下是源码确认的实现问题与明确标注的待实机/模拟器复现风险；Xcode 当前受 license 状态阻挡，不能称为真机截图验收。
- `node scripts/generate-apple-assets.mjs --check` 通过：43 个 AppIcon PNG 的槽位尺寸及 alpha 规则合格。已人工查看 16px 和 128px Mac 图标；没有发现错误尺寸或明显损坏。小尺寸笔画细节减少是缩小带来的正常损失，不能据此冒称图标模糊缺陷。

## 源码确认的问题

### N1 / P2：原生结果演示把 360px 缩略图放大到 Retina 卡片，且始终不升级原图

- 主位置：`apple-client/Sources/ShicaiAppleUI/GenerationPresentationMedia.swift:53-62`，尤其第 55 行：有 thumbnailPath 时永远取缩略图。API 不接收显示尺寸或 displayScale，没有后续原图升级。
- 展示位置：`ResultPresentationView.swift:368-379`：单图宽度跟随卡片，图集每张 180pt；第 415 行标准/演示图高 190pt；第 429 行 scaledToFill。
- 数据来源：`src/modules/appSupport.ts:1292-1293,2038-2053`：Web 上传缩略图最长边 360px，WebP quality 0.72。资料跨端共享，因此普通 Web 上传素材直接落到此路径。
- 影响：iPhone/iPad 和 Retina Mac 的原生“生成 → 展示 → 卡片”图片。190pt 在 2× 屏需要 380px、3× 屏需要 570px，仅高度已超过 360px 最长边；横图短边更少。单图较大卡片的需求更高。算法只能插值放大，照片细节和图片内文字不可能恢复。该源像素不足由代码链确认，具体可见程度取决于内容；本次无原生截图。
- 建议：加载器接收实际 pt 尺寸和 displayScale，按目标物理像素选择源。先缩略图占位，再获取原图并按需解码到目标尺寸；缓存键绑定源/尺寸，保留现有并发、取消、离屏释放和字节预算。不要把所有列表缩略图一律替换为原图。
- 现有 `GenerationPresentationMediaTests.swift:29-32` 只验证缓存请求走 `/thumb/`，没有大尺寸画质断言。

### N2 / P2：原文模式使用固定字号，系统大字体不生效

- 位置：`apple-client/Sources/ShicaiAppleUI/ResultPresentationView.swift:186-194,292-297`。
- `.font(.system(size: rawFontSize, design: .monospaced))` 的值固定为 14/18/24，没有语义字号或 ScaledMetric；同文件其他模式用 body/title 等可缩放字号。
- 影响：iPhone/iPad 开启更大字体后，“列表/阅读”会放大，“原文”仍小，长文本的阅读清晰度与视觉层级不一致。不是像素抗锯齿错误，是文字尺寸未遵循用户设置。
- 建议：用对应语义字号 `.monospaced()`，或者保留密度档位但经 `@ScaledMetric` 缩放，补长中文和代码的最大字号验收。
- 官方参照：[Apple ScaledMetric](https://developer.apple.com/documentation/SwiftUI/ScaledMetric)、[Apple：Prepare your app for Accessibility Nutrition Labels](https://developer.apple.com/videos/play/tech-talks/111433/)（标准语义字体随 Dynamic Type 缩放）。

## 原生视觉验收的已确认盲区

### N3 / P2：已有比较器，但仓库没有一张批准基线，普通通过不能证明“像素合格”

- `apple-client/UITests/Baselines` 目前仅 README，PNG=0，approval-manifest.json 不存在。
- `apple-client/UITests/PixelBaseline.swift:29-35`：缺基线且 SHICAI_REQUIRE_PIXEL_BASELINES 未等于 1 时直接 return，只存候选截图。
- `scripts/check-apple-native.mjs:283-295`：零 PNG 且无批准清单被允许。`--require-xcode` 强制的是工具链，不强制已有 PNG。
- `.github/workflows/apple-native.yml:60-68` 的严格开关来自仓库变量；当前无法从本地判断远端变量值。不得声称线上 CI 一定漏检；准确结论是：默认/变量未设时不做像素比较，设为 1 时以当前零基线状态会失败。
- `scripts/build-apple-release.sh` 正式发布强制 APPLE_REQUIRE_PIXEL_BASELINES=1；该发布保护存在，不能说正式发布也会静默绕过。
- 目前 `check:apple-native` 的大量检查属于源码字符串/契约存在性；有完整 Xcode 时还跑 Swift 单元测试。它并不等价于实际 UI 视觉验收；没有完整 Xcode时只做语法 parse，甚至不是全部类型编译。
- 建议：先在稳定设备/系统版本上生成和人工批准实际基线，再把严格比较变为常规门禁。不要把“新增了比较代码”当成“已有批准视觉证据”。

### N4 / P2：截图矩阵只覆盖九个首页，漏掉本次最关心的结果演示与反馈页

- `apple-client/UITests/ShicaiAppleUITests.swift:5-15,22-29` 只截 generator/materials/quotes/history/memory/imports/backgrounds/bazi/settings，没有 feedback。
- 同文件第 75-80 行结果演示只断言元素存在，不截屏、不测裁切/字号/图片源分辨率。
- `scripts/run-apple-simulator-tests.mjs:44-46`：其余布局/辅助功能变体只重跑九页截图测试，不重跑交互层的完整用例。因而即便将来收齐 270 张首页，也无法拦住 N1、N2 等演示内部问题。
- 截图取 `workspace.screen.*` 子元素，不能代替整个窗口（侧栏、导航栏、系统安全区）的像素验收。
- iPad 紧凑模拟只是 `ShicaiMobileApp.swift:34` 的 horizontalSizeClass 注入，并未把实际 iPad 窗口缩到分屏宽度，不能据此证明窄分屏布局通过。
- 建议：补最小核心状态：结果展示各布局/密度、图片卡片、长文本、反馈页、搜索/编辑浮层；在真实窄窗口尺寸下取整屏与关键部件截图。保留现有九页首页矩阵。

## 待原生运行验证的高优先级风险（不计入已复现缺陷）

### R1：窄屏卡片最小列宽可能溢出

- `ResultPresentationView.swift:259-270,300-305`：adaptive grid minimum 标准 320pt、演示 440pt，左右再各 24pt。
- 320pt 设备内容仅 272pt；375pt 设备内容327pt，演示最小440pt仍超出。垂直 ScrollView 没有横向滚动补救。
- SwiftUI 实际布局需要 Xcode验证；目前不能报告精确超出像素或截图裁切。建议按容器可用宽度限制 min，窄容器固定单列，覆盖所有密度。

### R2：反馈页最大字体布局缺乏自适应分行

- `FeedbackAppleView.swift:113-127` 三个指标+Watch图标恒定 HStack，间距24；第380-385行 Slider+固定74pt信心文字+开始按钮同排。大字体没有 ViewThatFits/纵向重排。
- 小屏或无障碍字体可能压缩、换行和按钮挤压。需要实际渲染证实程度，不能只凭 HStack 判为已坏。

## 建议优化，但不作为功能缺陷

### D1：原生主操作色与 Web“墨蓝操作、朱砂品牌”体系分叉

- `Resources/Assets.xcassets/AccentColor.colorset/Contents.json:8-10,26-28` 定义红色全局 accent；`project.yml:44` 设置全局 accent；`AppleWorkspaceView.swift:363-366` 生成等 `.borderedProminent` 默认继承它。
- `docs/apple-native-ui-governance.md:48-50,83` 则要求墨蓝普通操作、红色危险操作。该文档主体针对 Web，故这里准确称“跨端规范未统一”，不把红色按钮武断视作 Apple HIG 禁止。
- 建议统一跨端语义资源：Action/Brand/Destructive 分开，用系统语义色或可配置的资产色，不靠逐按钮写死 tint 修补。

### D2：原生演示正文使用材质层，与既定阅读风格不一致

- `ResultPresentationView.swift:193,207,232,252,395` 原文/阅读/表格/列表/卡片全部 regularMaterial；背景存在持续轻缩放。
- `docs/apple-native-ui-governance.md:75` 强调功能层可玻璃、正文和卡片保持实体内容层。原生这里会让阅读底色随图变化，视觉精细度和稳定性不及实色纸面。
- 这是设计取舍，需用明暗/高对比度真实截图判断。建议正文用稳定语义 surface，把材质集中在顶部工具组；不要宣称 regularMaterial 一定让字本身光栅模糊。

## 小结

有 2 项源码确认的原生显示实现问题、2 项原生验收盲区、2 项待运行布局风险、2 项设计一致性建议。当前没有本机原生运行截图，因此报告必须保留这一证据边界。没有必要为此次只读检查运行全量构建。
