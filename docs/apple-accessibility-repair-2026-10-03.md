# 2026-10-03 原生辅助功能审计修复

> 历史阶段报告：以下结果对应 source13 及之前源码。后续搜索、侧栏与交互修复的最终结果见 [2026-10-04 收尾报告](apple-color-completion-2026-10-04.md)。

基线：main / `8610d51`。本轮继续处理[上一轮 Xcode 配色与排版报告](apple-xcode-refinement-2026-10-03.md)明确保留的 12 项原始审计问题。旧报告记录对应版本的结果，本报告记录其后续修复，两者按源码阶段分别保留。

本报告对应源码为 `source13`，增量编译成功，33 项 Swift 测试为 0 failure；最后 5 配置验证已完成，共 14 项测试，12 项通过、2 项失败；iPhone 三配置全部通过，iPad 两配置的离屏原始审计各保留 1 项 Contrast，未判为误报。此前 source9 完整矩阵为 12 项通过、2 项失败，共 122 张 PNG；它早于密码常驻标签、归档按钮和隐私说明收尾，不能移记为 source13 全源码验收。原生搜索提示约 2.94:1 的对比度及 iPad AX5 历史搜索提示末尾省略仍作为明确限制保留。

## 原始问题与对应修复

| 原始类别 | 数量 | 实际节点 | 本轮修改 |
| --- | ---: | --- | --- |
| Text clipped | 1 | 生成页“随机种子（可选）” | 共用输入字段将可见名称交给自然测量的 AppleReadableText；编辑区保留原生 TextField 与原 Binding，通过显式 accessibilityLabel 提供名称 |
| Dynamic Type partially unsupported | 5 | Quotes 的计数、每日语录标题、来源、共享、设置 | 聚焦标题和操作改为单份 AppleAdaptiveRow / AnyLayout 子节点，字号变化只切换布局；计数使用可复用自然测量文本 |
| Dynamic Type partially unsupported | 1 | Background 标签 | 使用 AppleReadableText；标签由 caption2 调整为更清楚的 caption，普通字号保留一行摘要，辅助字号完整换行 |
| Dynamic Type partially unsupported | 1 | Bazi 说明 | 使用 body 样式自然测量多行文字，保留完整说明和滚动可达性 |
| Dynamic Type partially unsupported | 2 | Settings 的目标记忆率、复习提醒标题 | 标签、百分比与 Slider 保留单份自适应布局；目标标签、百分比和分组标题采用明确的原生字体度量 |
| Contrast failed / nearly passed | 2 | Settings“状态”、Feedback“怎样才算达到标准？” | 设置分组标题统一 headline 主文字层级，输入字段名采用 body 主文字层级；说明、元数据继续使用已有辅助文字色 |

原始 12 项分组为 1 项裁切、9 项动态字体和 2 项对比度。修复迭代过程中新增的节点问题也按原始审计处理：输入字段改为空视觉 label 后补上显式辅助功能名称，未删除错误记录或忽略新增报告。

## 共用实现

[AppleReadableText.swift](../apple-client/Sources/ShicaiAppleUI/AppleReadableText.swift) 将平台测量集中在一个组件中：

- 固定文案使用共享 AppleTextContent.localized，在 body 中按 `@Environment(\.locale)` 构造 `LocalizedStringResource` 后解析为 String，默认 main bundle；用户数据使用 verbatim 路径。AppleLabeledTextField、AppleReadableToggle 与 AppleReadableButton 共用该文案来源，显示名称和辅助功能名称保持一致。[Apple 的 resource.locale 文档](https://developer.apple.com/documentation/foundation/localizedstringresource/locale)明确该属性控制本地化查找。
- iOS 使用 UILabel 自身的辅助功能节点、`UIFont.preferredFont(forTextStyle:compatibleWith:)` 与 `adjustsFontForContentSizeCategory`。12 档 SwiftUI DynamicTypeSize 映射到 UIKit 系统字号类别，文本样式映射到 UIFont.TextStyle；没有按设备型号设置字号。
- 测量使用 SwiftUI 提案宽度和 UILabel.sizeThatFits，返回提案宽与自然宽的较小值及向上取整的自然高度，不给正文设置固定高度。
- 有限行数使用 `.byTruncatingTail` 保留普通摘要的尾部省略号；无限行数使用 `.byWordWrapping`。辅助字号始终允许不限行阅读。
- iOS 17 起按实际 SwiftUI environment 解析 Color，保留应用内深浅色和增强对比度角色；iOS 16 使用 UIKit traits 兼容路径。macOS 使用原生 Text、系统文本样式和自然高度。

[AppleWorkspaceView.swift](../apple-client/Sources/ShicaiAppleUI/AppleWorkspaceView.swift) 的语录聚焦标题和操作由两份 ViewThatFits 候选改为单份 AnyLayout 内容；目标记忆率也保留同一组标签、值与原生 Slider。这样字号变化时继续使用同一控件身份和焦点。Apple 对 AnyLayout 保持视图身份的说明见 [Compose custom layouts with SwiftUI](https://developer.apple.com/videos/play/wwdc2022/10056/)。第一轮真实审计中，此调整消除了 4 个语录动态字体报告。

[AppleDraftControls.swift](../apple-client/Sources/ShicaiAppleUI/AppleDraftControls.swift) 保留真实输入控件和 Binding、编辑轴、提交、防抖与业务调用；可见字段名独立测量，输入使用显式辅助功能名称。`isSecure` 默认为 false，安全分支使用原生单行 SecureField，普通 TextField 继续使用原 axis；iOS 两者共用常驻 body 字段名、空提示和至少 44pt 的输入布局，macOS 保留原生输入排版。归档、服务访问、Webhook 签名和数据库四处密码输入保留各自 Binding、条件与内容类型，数据库 `.textContentType(.password)` 继续通过 environment 传入原生控件。Feedback 的 inputIdentifier 直接挂到实际安全输入，避免把整组可见标签范围当作点击区域。

[AppleSemanticColor.swift](../apple-client/Sources/ShicaiAppleUI/AppleSemanticColor.swift) 的主操作继续使用原生 Button。启用态使用已有实心操作色与白色单色图标；禁用态使用实际可读的中性文字、系统内容面和边界，仍由系统禁用语义阻止触发。未把按钮替换成手势区域，也未修改业务启用条件。

`repair4` 移除了 iOS DEBUG 固定 DynamicTypeSize 与启动 category 参数，iOS 使用模拟器真实系统字号，允许审计运行中切换大小；macOS 的 DEBUG 预览覆盖保留。原生开关测试从整行 95% 坐标改为寻找行框内更窄的原生控件，再由系统 `.tap()` 计算命中点；仍只有一次点击，3 秒状态变化断言与随机种子真实输入断言不变。历史行将数量与格式合并为一个 Text，大字号下日期单独占下一行。

`repair5` 针对 iPad 竖屏新报告的 6 个可见部分字号节点，复用同一文本测量：Settings 本地提醒说明使用 caption；Feedback“提醒与隐私”标题使用 headline；到期提醒、私密模式、自适应反馈及稳定后减少反馈的 4 个标签改用 AppleReadableToggle。包装仍使用原生 Toggle、原 Binding、根 ToggleStyle 和原禁用条件；可见 UILabel 标签留在辅助功能树中，同时显式提供开关名称，没有隐藏这些标签、替换状态或动作。其后的 iPad 横屏结果见下表；横屏审计不能替代上述竖屏节点的覆盖。

`source6` 的背景卡片在辅助功能字号下使用单列，元数据改用 AppleAdaptiveRow 与自然测量 caption，权重文字展开可用宽度。其后真实审计确认 iPhone 标准、AX5、深色增强对比度三配置均为 0；iPad 标准横屏仅剩 60 项 Contrast，Text clipped 已为 0。

`source8` 使用共用 AppleLabeledContentStyle 为原生 LabeledContent 的内容列提供辅助文字角色，内层保留 `.automatic`，布局、对齐和交互仍交给系统。Settings 四项值的实际像素从 `#8A8A8E`（对白色约 3.44:1）改善为 `#515154`（约 7.91:1）。该内容列颜色也会影响其中 Stepper 的 ± 和背景页相关文字，已核对中性灰的对比度约 5.4–5.99:1；因此这次改动包含原生控件的颜色变化，不能称原色不变。

`source9` 移除搜索 UIView 颜色适配及跨平台 prototype，继续使用原生 `.searchable`、既有 Binding、防抖、本地化提示和辅助功能行为。Apple 的 [UITextField.attributedPlaceholder 文档](https://developer.apple.com/documentation/uikit/uitextfield/attributedplaceholder)说明系统决定占位文字颜色，并忽略 attributed string 中的文字颜色；source8 的交互及审计通过也不能证明搜索提示像素已经改变。普通搜索提示约 2.94:1 作为原生系统色的对比限制保留，不继续扩展 UIKit 适配。核心截图测试另保存素材、语录、历史三页的 app 整屏；source9 iPad 的这类附件存在方向与黑边问题，不能当作搜索提示可见证据。source11 已另用 CLI 系统截图补齐标准与 AX5 的六张完整横屏图，source13 对应补充图由主流程归档。真实搜索输入 `1` 的测试同时断言素材 1 存在、素材 2 和 3 不存在，仍用原有 3 秒严格谓词。

`source10–13` 进一步处理真实离屏输入与控件：旧原生密码提示 `#BCBCC1` 对 `#F2F2F7` 约为 1.695:1，现改为独立常驻字段名与空的原生安全输入。source11 五配置密码输入用例均通过，显示标签在五种配置自然换行、无裁切；已采样浅色黑字约 18.82:1、深色白字约 17.01:1，因此不再把旧密码提示问题记为尚未修复。

归档的导入、导出、保存三个按钮使用 AppleReadableButton：内部仍为原生 `Button(action:)`，标题共用自然文本度量、语义 actionText 与明确辅助功能名称，没有手势替代或异步代理；原 Task、导出密码长度判断和禁用条件保持。隐私区全部七个开关使用 AppleReadableToggle，原 Binding、实验同意和自适应反馈禁用条件保持。source12 的旧 Export Archive 与 Research 字号提示已消除，AX5 聚焦验证通过；标准和深色增强对比度仍定位到“提醒会遵守反馈设置中的免打扰时段。”说明的部分字号报告。source13 最后将该说明改为共享 AppleReadableText 的 caption / secondaryText，source13 标准与深色增强对比度的离屏原始审计均为 0，最大 AX5 也为 0，未忽略该报告。

独立临时 bundle 验证了 `en`、`zh-Hans`、`en_US`、`zh_Hans_CN` 的语言查找和整数插值，4 项均通过。SDK availability 确认上述 LocalizedStringResource 与 String 解析 API 从 iOS 16 / macOS 13 可用；这项验证不代表最低版本 UI 运行验收。原始验证已归档为证据目录下的 `validation/locale-fixture` 和 `validation/locale-compatibility.log`。

## 验证方法与阶段

系统审计对当前页面运行；它不能自动覆盖所有离屏内容和操作后的页面，见 [Apple：Performing accessibility audits for your app](https://developer.apple.com/documentation/accessibility/performing-accessibility-audits-for-your-app)。本轮按 10 个核心页面逐页启动 fixture，等待页面标识出现，再调用未过滤的 `performAccessibilityAudit()`，保留原始错误与附件。未使用 issueHandler、审计类型过滤、阈值调整或异常忽略。

| 源码阶段 | 验证 | 已知结果 | 适用范围 |
| --- | --- | --- | --- |
| 基线 8610d51 | 10 页面原始全类别审计 | 12 项未通过 | 历史基线 |
| repair3 中间版 | 10 页面审计、Swift 单元测试、标准 iPhone UI | 审计 0 failure；33 项 Swift、9 项 UI 通过 | locale 与尾部省略兼容补齐前 |
| repair4 / delivery-iphone-standard | 8 项工作流、核心截图、10 页面原始全类别审计 | 共 10 项测试，0 failure | 早于 repair5 的 6 处 iPad 字号收尾；不能代表后续全部源码 |
| repair5 | Xcode 增量构建、Swift 单元测试 | 构建成功，33 项通过 | 对应下表已归档矩阵 |
| source6 | 核心截图、10 页原始全类别审计及 AX5 滚动 | iPhone 三配置全通过；iPad 标准仅 60 Contrast，裁切 0 | 已归档的背景卡片阶段 |
| source8 | 核心截图、原生控件、真实搜索筛选、10 页原始全类别审计 | 共 4 项测试，0 failure | 原生值列颜色修复；其搜索颜色 prototype 后续已移除 |
| source9 | 增量构建、33 项 Swift、完整 5 配置矩阵 | 构建与 Swift 通过；矩阵 12 passed / 2 failed，122 PNG | 密码及归档控件收尾前的历史完整矩阵 |
| source11 | 五配置真实安全输入与遮蔽值验证 | 5 项输入用例通过 | 原生输入 ID 与密码可见标签修复 |
| source12 | 隐私区聚焦验证 | AX5 通过；标准与深色仍有说明 caption 字号报告 | 旧归档按钮及研究开关报告已消除 |
| source13 | 最后 caption 修复后的增量构建、Swift 与聚焦矩阵 | 构建成功，33 项 Swift 为 0 failure；14 项 UI 中 12 通过、2 失败 | 本报告对应阶段源码；不借用此前矩阵作本阶段结果 |

## repair5 已归档验证矩阵

下表按外部证据目录中的 `iterations/repair5-matrix/matrix-results.json` 记录 `repair5` 的完整结果。核心截图与全类别审计各覆盖 10 页；修复后标准 iPhone 回归受影响的反馈工作流，未将此前 repair4 的完整 8 项工作流结果移记为后续源码全覆盖。测试用例通过/失败数与一次 audit 内的问题条数分别统计。

| 配置 | 10 页全类别 audit | 10 页核心截图 | 额外验证 | repair5 结果 |
| --- | --- | --- | --- | --- |
| iPhone portrait / standard | 0 failure | 通过 | 受影响反馈工作流通过 | 共 3 项测试，0 failure |
| iPhone portrait / largest AX5 | 0 failure | 通过 | 滚动阅读验证通过；合计 39 张 PNG | 共 3 项测试，0 failure |
| iPhone portrait / dark high contrast | 未通过：Settings 唯一 1 项部分字号报告 | 通过 | — | 1 项通过、1 项失败 |
| iPad regular landscape / standard | 未通过：56 Contrast、1 Text clipped | 通过 | — | 1 项通过、1 项失败 |
| iPad regular landscape / largest AX5 | 未通过：64 Contrast、1 Text clipped | 通过 | 滚动阅读验证通过 | 2 项通过、1 项失败 |

上述 5 个原始结果包已移至外部证据目录的 `iterations/repair5-matrix/<configuration>/raw.xcresult`，并保留 summary、设置回读、日志、PNG 和附件。source6 对应结果位于 `iterations/repair6-matrix`。归档 JSON 中原有 `validation/...` 字符串是当时生成的路径，读取历史包时应使用各自迭代目录。此前完整标准工作流结果包为 `/tmp/shicai-accessibility-delivery-iphone-standard-iphone-portrait.xcresult`，属于 repair4 阶段。

repair5 深色增强对比度的唯一部分字号报告出现在 Settings；原始结果未提供对应 AX 节点附件，不能仅凭该包精确指认某一标题或控件。两项 iPad Text clipped 均定位到 Background 的权重文字；其余 Contrast 保留原始失败结论。所有核心截图及两项 AX5 滚动测试通过，不代表相应系统 audit 通过；source6 的后续改善另按阶段记录。

## source9 完整历史矩阵

外部 `validation/matrix-results.json` 记录 source9 的完整五配置结果，源码与构建备份为 `validation/source9-source-files.json`、`source9-build.log`、`source9-swift-tests.log`。下表的 audit 覆盖 10 页全部类别，测试通过数和审计问题条数分开统计。

| 配置 | 通过 / 失败 | 10 页原始 audit | 其他覆盖 |
| --- | --- | --- | --- |
| iPhone portrait / standard | 4 / 0 | 0 failure | 10 页核心截图、原生开关及种子输入、真实搜索筛选 |
| iPhone portrait / dark high contrast | 2 / 0 | 0 failure | 10 页核心截图 |
| iPhone portrait / largest AX5 | 3 / 0 | 0 failure | 10 页核心截图、滚动阅读 |
| iPad regular landscape / standard | 1 / 1 | 60 Contrast；裁切 0 | 10 页核心截图通过 |
| iPad regular landscape / largest AX5 | 2 / 1 | 68 Contrast；裁切 0 | 10 页核心截图与滚动阅读通过 |

合计 12 passed / 2 failed，未跳过测试；122 张 PNG 为 50 张核心、15 张 app 整屏、57 张滚动截图。iPad app 整屏的方向/黑边问题不影响其作为原始附件保存，但这些图不能证明搜索提示颜色合格。后补 CLI 系统图另按源码阶段保存，不移入这 122 张的历史计数。该矩阵先于 source10–13 的安全输入、归档按钮、七个隐私开关及说明修复，不能等同最终 source13 全配置通过。

## source13 阶段验证矩阵

source13 增量编译与 33 项 Swift 测试已通过。标准 iPhone 运行核心十页、原始十页全类别审计、原生开关/种子、搜索筛选、安全输入隐私及滚动后的原始审计六个用例；其余四配置仅针对新增安全输入和离屏隐私区运行两个用例。离屏审计重新启动空密码状态、实际滚到输入可点击，再直接调用默认 `performAccessibilityAudit()`，不使用首屏结果代替离屏覆盖。

| 配置 | 本阶段计划用例 | source13 实际结果 |
| --- | --- | --- |
| iPhone portrait / standard | 6 项 | 全部通过；十页核心原始 audit 与离屏 audit 均为 0 |
| iPhone portrait / dark high contrast | 2 项：安全输入、离屏原始 audit | 两项通过；离屏 audit 为 0 |
| iPhone portrait / largest AX5 | 2 项：安全输入、离屏原始 audit | 两项通过；离屏 audit 为 0 |
| iPad regular landscape / standard | 2 项：安全输入、离屏原始 audit | 安全输入通过；离屏 audit 失败：1 Contrast |
| iPad regular landscape / largest AX5 | 2 项：安全输入、离屏原始 audit | 安全输入通过；离屏 audit 失败：1 Contrast |

五配置的真实密码输入、8 字符遮蔽值断言均通过；全部用例没有 skip。两个 iPad 失败是原始 Contrast，保持失败结论；不把此前 source9 的 60/68 条全页结果移记为当前源码。其余配置的两项聚焦用例不代表重跑十页全类别审计或完整八项工作流；历史 source9 / repair4 的覆盖分别保留。最终结果和未过滤附件位于外部证据 `validation/final-secure-input/<configuration>`，汇总为该目录的 `matrix-results.json`。

最终编译为 Xcode 27.0（27A266a）、iOS Simulator 27.0（24A434），设备为 iPhone 18 Pro 与 iPad Pro 11 M5。最终源码清单 SHA-256 为 `ebf1d7fc67f9f098d27fa484170e9a08d412401663b85aeeba77f19a789d7a7f`；清单逐项记录源码哈希、构建快照一致性及 EOF。系统外观、增强对比度、字号均按模拟器真实设置写入并回读确认。

## iPad 调查与搜索提示限制

| 调查源码快照 | 配置 | 原始审计结果 |
| --- | --- | --- |
| source3 | iPad landscape / standard | 60 Contrast、1 Text clipped |
| source4 | iPad portrait / standard | 68 Contrast、6 Dynamic Type partially unsupported |
| repair5 | iPad landscape / standard | 56 Contrast、1 Text clipped（背景权重） |
| repair5 | iPad landscape / largest AX5 | 64 Contrast、1 Text clipped（背景权重） |
| source6 | iPad landscape / standard | 60 Contrast、0 Text clipped |
| source9 | iPad landscape / standard | 60 Contrast、0 Text clipped |
| source9 | iPad landscape / largest AX5 | 68 Contrast、0 Text clipped |

这些失败记录保持原样，尚未判定全部属于误报。像素核对中，辅助文字 `#515154` 对白色背景的对比度约为 7.91:1；默认侧边栏黑字对 `#e2e6f0` 背景约为 16.81:1。它们证明被测像素的颜色关系，不能代替其他文字节点、系统字号切换或完整页面的审计结论。

独立 UIKit 与 SwiftUI 白底对照的 12 个节点全类别审计为 0 failure。加入 NavigationSplitView / Form 后仅报告 2 个侧边栏节点；containment、主文字色解析、去除 identifier、短 caption、隐式前景、语义色、系统背景与 SwiftUI 生命周期等共 11 轮对照均已归档至 `diagnostics/ipad-native-probe`。后十轮均只有同两项侧边栏报告，未复现产品页面的大批量 Contrast。这支持一个明确的局部审计与像素矛盾，不能据此把产品 Contrast 全部归因为 SDK 误报；Settings 四值的真实浅灰问题已由 source8 单独修复。搜索 prototype 和移除原因归档于 `diagnostics/unsupported-placeholder-color`，不进入最终产品代码。

source11 的完整 iPad 系统图已实际显示三页原生搜索提示：标准约 2.94:1、AX5 约 2.93:1，AX5 历史提示末尾“…”仍可见。这是原生搜索提示的颜色与摘要长度限制，不能称全部节点符合对比要求，也不据此推断输入后的正文被裁切。密码可见字段名与搜索提示的独立采样、完整截图尺寸/方向及 SHA-256 见外部 [source11 密码与搜索只读复核](../../apple-accessibility-repair-2026-10-03/diagnostics/final-pixel-review/source11-secure-search-review.md)。

## 证据位置与范围

新的外部证据目录为仓库父目录下 `apple-accessibility-repair-2026-10-03`，即 `/Users/lishihe/Desktop/未命名文件夹/apple-accessibility-repair-2026-10-03`。source9 完整历史矩阵及本轮最终结果按阶段保存在 `validation`；source13 的最终结果、设置回读、原始日志、PNG 和附件 manifest 已保存至 `validation/final-secure-input`；其中标准 iPhone 包含 10 核心、3 整屏、2 空密码输入图，其余各配置包含 2 空密码输入图，两项 iPad 另各有 3 张完整 CLI 系统图。源码一致性保存在根目录的 `source-files.json`，8 个文件逐字节匹配增量构建快照，已有 EOF 状态全部保留。历史 repair5、source6 已分别保留在 `iterations/repair5-matrix`、`iterations/repair6-matrix`，安全输入及归档标题的中间阶段分别保留在 `iterations/secure-input-first-run`、`secure-input-native-id`、`archive-controls-natural-labels`，大体积证据不进入 Git。旧版 12 项审计证据继续保存在 `apple-xcode-refinement-2026-10-03`，不会被新结果覆盖。

验证对象为上述模拟器、fixture 数据和测试覆盖的页面及工作流。本轮没有实体设备、最低 iOS 16 / macOS 13 运行时或 watchOS 运行时验收；编译兼容不能代替这些环境的实际运行验证。模拟器 audit 和截图结果不构成 Apple 官方认证，也不保证所有机型、所有系统版本和所有业务状态均无问题。