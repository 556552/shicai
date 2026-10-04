# 2026-10-04 Apple 配色与原生交互收尾

本报告承接 [source13 阶段报告](apple-accessibility-repair-2026-10-03.md)，记录其后 source23 至 source29 的独立验证。此次修复原生搜索提示对比度偏低、最大辅助字号提示省略、iPad 侧栏残留审计问题，以及修复过程中发现的按钮命中与搜索状态问题。历史失败包继续保留；最终逐页审计与像素检查使用当前源码，未改动交互逻辑的既有工作流明确保留原始阶段。

核对依据为 Apple 的[语义色与深色模式文档](https://developer.apple.com/documentation/uikit/supporting-dark-mode-in-your-interface)与[界面设计提示](https://developer.apple.com/design/tips/)，重点落实外观适配、文字对比度、自然排版和触控区域。

## 实现

- iOS 六处搜索入口共用 `AppleSearchableModifier`：名称常驻，使用现有辅助文字语义色并自然换行；原生 TextField 保留输入、键盘、焦点与明确辅助功能名称。通过 safeAreaInset 参与布局，搜索栏不遮盖内容。macOS 继续使用原生 searchable。素材、语录原有防抖和分析页本地筛选保留；历史、标签提交时先同步最新草稿，再执行业务查询。
- 清除与取消同步同一 Binding，取消同时结束焦点。全局搜索清空立即展示空态，revision 防止旧响应与旧错误覆盖新查询；新增两个实际异步请求乱序测试。
- iOS 侧栏保留原生 List(selection:)、tag 和导航；自然测量标题随状态选择文字色，选中文字和 Label 内的实心 actionFill 背景共用同一状态，自然 padding 与透明行背景统一维护选中面。颜色仍按外观与增强对比度集中解析，不按机型硬编码。macOS 侧栏保持原实现。
- iPad 导入状态“已完成”的 source23 原图主字形为 #515154/白底、实测 7.91:1，但默认审计仍报告 SwiftUI.AccessibilityNode Contrast。source24 仅把状态 Text 替换为现有 AppleReadableText 自然 caption 度量及辅助功能表达，保留状态条件、颜色和 fixedSize；定向默认审计通过。不能据此把原始报告删除，或声称已单独证明 SDK 原因。
- 语录库 Picker 仅调整标题的自然字体度量，保留选项、选择 Binding 和系统菜单。共享 AppleReadableButton 的原生 label 内提供点击形状与 iOS 最小 44pt 高度；原 action、禁用条件和样式保持。

- source25 标准手机反馈页“开始训练”禁用按钮报告 Contrast，定向默认审计复现。原始元素图仅有圆角边缘，没有完整字形，不能据此计算文字对比度或声称已确定 SDK 原因。source26 复用 AppleReadableButton，自然度量标题，提取原禁用条件的严格取反，启用白字、禁用中性文字沿用现有语义角色，完整提交 Task 保持。source28 对相邻实验展开标题同样复用 AppleReadableText，保持 DisclosureGroup 内容、状态和操作语义色；标签自然换行并提供至少 44pt 点击空间。新增实际滚动、确认完整窗口与禁用语义的用例，保存原图及控件树后执行默认审计。

## 当前源码验证

源码阶段：`repair29`。9 个 Swift 文件逐字节匹配增量构建快照，原有文件末尾换行状态全部保留。构建基于 main 的 79820dd，包含已提交的远端服务连接依赖（177c2cd）及 Web 配色改动；compiled-source-files.json 额外记录 63 个构建相关 Swift 文件的快照核对清单，不将配套连接修改计入本轮配色实现。源码清单 SHA-256：`2f365d25ace8009954741c7afea047ecef062561b2fd7154f228a088a96765f6`。

Xcode 27.0（27A266a）、iOS Simulator 27.0（24A434），使用 iPhone 18 Pro 与 iPad Pro 11 M5；iPad 为实际 regular 横屏。系统外观、增强对比度与字体大小均实际写入并回读。复用 DerivedData 增量 build-for-testing 成功，source28 在 macOS 27.0 arm64 上执行的 SPM 相关测试 46 项为 0 failure（DraftControls 2、Reliability 13、PresentationMedia 15、Quote 16），产品 Sources 与 SwiftTests 在 source29 逐字节未变，因此沿用这份已执行日志，未将其写为新的 source29 单测运行。它们与 iOS UI 测试分开统计，未运行完整 clean build。

本轮固定一次顺序执行，六配置的 7 项 UI 用例全部通过、0 失败、0 跳过：

| 配置 | 本轮 UI 用例通过 | 本轮默认审计调用 | 历史工作流通过及原阶段 |
|---|---:|---:|---|
| iPhone 标准浅色 | 2 | 11 | 6（source23） |
| iPhone 深色＋增强对比度 | 1 | 10 | 5（source23） |
| iPhone 最大辅助字号 AX5 | 1 | 10 | 5（source23） |
| iPad regular 横屏标准浅色 | 1 | 10 | 5（source23） |
| iPad regular 横屏最大辅助字号 AX5 | 1 | 10 | 5（source24） |
| iPad regular 横屏深色＋增强对比度 | 1 | 10 | 5（source25） |
| 合计 | 7 | 61 | 31 |

逐个 xcresult 核对真实用例名称与单次运行，六套十页活动均有独立启动、页面根节点检查及审计前原始截图、控件树。标准手机另一个用例具有真实滚动与完整可见禁用按钮证据。combined-validation.json 保存逐项出处，SHA-256：`25fe7aebb6f4d61b57f0758ef005998671785be795df9ded25c131f3184377e8`。

为控制验证成本，source29 对六配置重新执行完整十页默认审计，并在标准手机对完整可见的禁用训练按钮另外执行默认审计；source23 的 21 项 Binding 与业务动作沿用的历史工作流结果（核心截图、安全输入、离屏输入审计、搜索、侧栏及标准手机归档）保留原始阶段，不写成新二进制重跑。iPad AX5 的五项其他工作流在 source24 通过，这些工作流的交互逻辑未修改；iPad 深色增强对比度的五项其他工作流在 source25 通过。跨阶段证据清单合计 38 项配置用例，其中本轮重跑 7 项、继承历史工作流 31 项，并非 38 项在同一二进制上重跑；来源为 source23 的 21 项、source24 的 5 项、source25 的 5 项与 source29 的 7 项；被新审计替代的旧通过或失败项仍保存原始结论，不重复计数。安全输入断言八字符遮蔽值。两次搜索筛选与清除/取消后的结果恢复仍使用严格 3 秒断言；最大字号下另外真实滚动验证第三条素材，避免将 List 尚未实例化的离屏行误判为未恢复。取消按钮与键盘消失在滚动前断言，避免滚动替代取消操作；归档用例在 10 秒内等待真实文件选择器根节点，再以 10 秒等待真实 Cancel 按钮可点击；取消后仍在 3 秒内确认选择器消失及原导入按钮可交互。独立归档及训练按钮聚焦复验另记原始阶段，不计入这 38 项配置用例。

source29 当前七个 UI 用例实际包含 60 次逐页默认审计与 1 次真实滚动后的默认审计，共 61 次调用；源码中的四处审计调用均直接调用默认 performAccessibilityAudit()，不使用类型过滤、忽略 handler、阈值修改或跳过测试。UI 用例数量与其中的逐页审计次数分开统计。

当前 source29 六配置逐张实际复核 **61 张原始 PNG、429 个完整可见区域**：36 张独立稳定 CLI、1 张标准手机完整训练按钮原图、24 张四个其他页面的审计前原图。独立手机及设置页复核结果归入同一阶段，未重复增加原图数量。逐张 SHA、来源、可见范围和全区域色频保存在 diagnostics/source29-final-pixel-review 的 visual-ledger.json、pixel-metrics.json 与各配置报告；历史图片未移记为本轮。

| 当前原图中的文字 / 背景 | 主笔画实测对比度 |
|---|---:|
| 浅色搜索说明 #515154 / #F2F2F7 | 7.09:1 |
| iPad 标准选中文字 白 / #1D5286 | 8.07:1 |
| iPad 深色增强对比度选中文字 白 / #2F659A | 6.09:1 |
| 深色搜索说明 #D1D1D6 / 黑 | 13.80:1 |
| 深色状态及导入辅助文字 #D1D1D6 / #242426 | 10.18:1 |
| 标准手机完整禁用训练按钮 #515154 / 白 | 7.91:1 |
| 标准手机相邻实验展开标题 #1A4D7F / #F2F2F7 | 7.80:1 |

完整按钮的实际控件树为 93 × 61pt、标题 68 × 21pt；相邻展开 Button 高 52pt、标题高 21pt，均完整位于窗口内。侧栏选中面及外围区域未见旧灰底残留。当前同设备、同文本的标准与 AX5 原图主笔画边界对照：iPad“原生验收数据”30→91px、SQLite 27→83px；手机相同值也约放大三倍。它们是栅格字形高度，不是 UIFont 点数或控件高度，不能用来证明所有离屏字体或旧 Settings 报告根因。

六 CLI 均为首屏范围，最大字号反馈页只显示概览；未把离屏输入、隐私和历史内容记为已视觉检查。手机 AX5 设置第四值仅部分可见，不参与完整字形比较。辅助 Xcode 原图存在方向、黑画布或右侧缺画布限制，仅检查完整可见字形；完整宽屏布局以 CLI 图为准。iPad 三个搜索页首屏没有详情大标题字形，侧栏名称和搜索说明完整；同阶段浅色与深色均如此，源码仍保留 navigationTitle，未据此断定颜色丢失或系统原因。报告记录可见事实，不把有限截图覆盖写成所有页面状态都已检查。

## 可复核证据

外部证据目录：`/Users/lishihe/Desktop/未命名文件夹/apple-accessibility-repair-2026-10-03/validation/apple-color-source29`。

source29 当前六配置与 source23 / source24 / source25 既有工作流分别保存原始 xcresult、日志、summary、真实系统设置回读、原始附件及其哈希清单；素材、语录、历史、导入、设置、反馈另外在启动过渡结束后保存完整 CLI 系统截图，记录实际等待时间，避免使用启动淡入、方向或黑边异常的原始附件证明稳定像素。source21 过早捕获的淡入图和后补稳定图分别留在 repair21-sidebar-solid-focused，没有改写原件。部分 iPad Xcode 应用截图带有原始方向/黑边及详情缺画布限制，仅用于可见的左侧选中状态；完整横屏布局使用同配置独立 CLI 截图复核，未把附件捕获缺陷当产品裁切。sources 和 source-files.json 保存当前源码与哈希，final-build.log 对应 source29 增量预编译，inherited-source28-swift-tests.log 明确保留 source28 的实际单测阶段。

中间失败与诊断分别保存在外部 iterations/repair16-search-first-run、repair18-archive-provider-first-run，以及 iterations/repair19-search-ax5-first-run、repair20-sidebar-gray-first-run，以及 diagnostics/search14-ipad-landscape-sidebar-isolation、search15-ipad-landscape-sidebar-label-tint。source16 的真实取消点击失败、旧 Picker 字号报告和 source18 的文件提供器等待失败、source19 AX5 三项同时存在的恢复断言失败，以及 source20 iPad 白字灰底的真实 1.49:1 对比度失败保持原始结论，没有借用较早通过结果替代当前验收。source21 修复实心选中面、source22 清除灰色底层；两次聚焦审计分别通过，但没有替代当前六配置验收。source22 原生提供器白屏与 iPad XCTest 动画等待导致的失败和未完成包保存在 iterations/repair22-native-provider-first-run；本轮重启专用模拟器、顺序运行，并强化真实可点击按钮和关闭检查，没有放宽现有超时。对照支持侧栏实现与残留报告有关，不把同一次修改的多个因素当作单独因果证明。

source23 包继续留在 validation/search-sidebar-final（原始 24 passed / 1 failed、4 配置），对应 diagnostics/source23-final-pixel-review；source24 继续留在 validation/search-sidebar-completion（Pad 标准 1 passed、AX5 5 passed / 1 failed，余四未跑），定向导入状态原始包位于 diagnostics/repair24-import-status-focused。没有将旧阶段图片移记为 source29 当前像素。

source24 的 iPad AX5 设置页曾报告 Dynamic Type font sizes are partially unsupported；source25 单页默认审计复现一次。独立临时快照全类型日志回调返回 false、不忽略问题，未返回 issue；恢复默认无回调后单页通过，期间产品 Sources 完全未改。该波动与全部原始包保存在 diagnostics/repair25-settings-audit-investigation，不能据此声称已确认 SDK 原因或用诊断回调证明验收。最终六配置使用默认无回调审计，另外用各自的新设置 CLI 截图对照真实系统字号变化。source25 仅将聚焦审计改为测试环境可选页面并保存控件树，产品 Sources 和 Swift 单测与 source24 相同。

source25 的六配置尝试实际只完成四配置，共 8 passed / 1 failed；原包位于 validation/apple-color-final。标准手机反馈页首屏 Contrast 后，独立默认聚焦再次复现，保留在 diagnostics/repair25-feedback-first-run。source26 标准手机十页默认审计通过，但新增按钮定位用例在视口几何断言失败，尚未进入该用例的审计，原包位于 validation/apple-color-source26。source27 复用实际应用滚动后，窗口完整按钮与禁用断言均通过；完整默认审计另报告相邻实验展开标题 Contrast，其原始蓝字元素图完整可见，但不据此声称 SDK 根因。source28 仅将该标题复用 AppleReadableText，保留操作语义色、两行普通摘要与辅助字号自然换行，并提供 44pt 标签点击空间；真实滚动聚焦默认审计通过。上述原始诊断包按阶段保留，不把仅定位失败的用例当作产品 Contrast，也不删除新增覆盖发现的问题。

source28 的固定六配置尝试完成四配置，实际为 4 passed / 1 failed，完整失败轮次保存在 validation/apple-color-source28；iPad 标准设置页再次报告 Dynamic Type partial，后两配置未运行。同一产品源码、同一配置的独立聚焦默认审计随后通过，没有进行产品字体修改；该独立聚焦包保存在 diagnostics/repair28-settings-baseline-focused。source29 仅在每页根节点出现后、默认审计前保存截图与当前可见控件树，并按固定顺序运行一次六配置，保留原始失败包及全部阶段记录。截图与控件查询可能影响渲染或辅助功能快照时序；本轮通过只证明列出的执行结果，不证明旧报告原因已定位或字体实现已被修复。控件树仅包含当时暴露的节点，也不保证包含所有离屏节点或 UIFont 元数据。

上述结果覆盖指定模拟器、fixture 页面和已列工作流；未运行实体设备、最低 iOS 16、macOS 13 或 watchOS 验收，不代表 Apple 官方认证或全部业务状态覆盖。