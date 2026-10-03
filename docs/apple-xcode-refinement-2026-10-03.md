# 2026-10-03 Xcode 原生配色与排版复核

> 后续辅助功能修复见 [2026-10-03 原生辅助功能审计修复](apple-accessibility-repair-2026-10-03.md)。本报告保留对应版本的 12 项未通过审计及历史验证事实，后续结果以新报告的源码阶段和最终矩阵为准。

基线：main / 5508b7b。本轮承接 57167cf 的跨端色板精修，以已安装 Xcode 的真实 SwiftUI 编译和模拟器运行核对 iPhone、iPad。未改 Web 业务和他人已经提交的备份实现。

## 审查结论与修复

Apple 风格的细节落在原生控件、系统动态内容面、清晰的颜色角色和随系统字号变化的布局。依据 [Apple Color](https://developer.apple.com/design/human-interface-guidelines/color)、[Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode) 与 [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)，本次修复了实际运行发现的问题。

| 实际问题 | 最终处理 |
| --- | --- |
| iOS 生成器的 Form 嵌在 ScrollView，固有高度收缩，生成规则和按钮没有显示 | 共用 AppleInlineForm：iOS 使用自然测量的纵向容器，macOS 保留原生分组 Form；AppleInlinePicker 同时呈现字段名与值 |
| 深色操作文字和实心按钮共用 tint，白字/白旋钮与浅蓝填充不能同时满足对比；排盘图标在蓝底仍呈蓝色 | 分离 actionText/actionFill；主操作保留原生 borderedProminent，明确白字与单色白图标；开关显式绑定原生 Toggle |
| 小字号辅助说明、输入边界和中性验证动作偏淡 | 集中 secondaryText/controlBorder/neutralAction，维护浅深与增强对比度四组角色；有意义的状态和说明统一使用角色 |
| 固定于列表外的语录卡片在最大字号挤占列表、遮挡导航 | 卡片、选库与计数并入同一 List，完整滚动；每日模式移除没有作用的“换一条”，随机模式保留；列表内多按钮使用独立 borderless 行为 |
| 记忆评分按钮和生成主操作横向拥挤，日期/文件名被狭窄列切碎 | 通用 AppleAdaptiveRow 在辅助字号下纵排；正常字号保留紧凑布局；详情入口独立一行，避免评分按钮挤压；Picker 在辅助字号下也纵排 |
| 反馈输入提示大字号时出现省略号，字段名称不完整 | 复用 AppleLabeledTextField，独立可见的主文字标签、原生编辑区与语义边框；标签显式最少一行，避免继承多行输入的最少行数；保留已有 Binding、输入提交与防抖时机、本地化与用户字段原文 |
| 反馈记录双列标题和值争抢宽度，英文标签断成多段 | AppleLabeledValue 保留普通字号原生 LabeledContent；辅助字号纵排，文字自然换行，同时保留翻译与辅助功能语义 |
| 固定摘要行数使辅助字号内容丢失 | accessibleLineLimit 在正常字号保留摘要密度，辅助字号允许完整换行；相关小节标题使用明确的动态字体 |
| watchOS 源码使用不可用的 DisclosureGroup 与 App Clip ephemeral 通知授权 | 同步诊断改为原生导航列表，通知仍接受 authorized/provisional；未更改同步流程 |

颜色与输入排版集中在共用控件中，没有按客户、设备型号或用户数据写分支。保持所有修改代码的原 EOF 换行状态，不整理无关格式。

## 颜色角色核对

下表是 sRGB 色值模型的对比度核算，填充以白前景计算；其余使用代表性分组内容面，浅色 #f2f2f7、深色 #2c2c2e。它核对颜色角色的设计依据，不等于每一个屏幕、照片、禁用态或系统材质的实际像素测量。

| 角色 | 浅色 | 深色 | 增强浅色 | 增强深色 |
| --- | ---: | ---: | ---: | ---: |
| 主按钮填充与白前景 | 8.07:1 | 4.96:1 | 11.85:1 | 6.09:1 |
| 操作文字 | 7.80:1 | 7.02:1 | 10.62:1 | 9.41:1 |
| 辅助正文 | 7.09:1 | 6.67:1 | 10.17:1 | 9.16:1 |
| 输入边界 | 3.25:1 | 3.80:1 | 5.61:1 | 6.30:1 |
| 中性验证动作 | 7.09:1 | 9.16:1 | 15.08:1 | 12.80:1 |

辅助正文使用 #515154，为细笔画留下可读性余量。加深阶段的两处样本主要字形从 #737377 变为 #646467，相对 #f5f5f9 的对比度由 4.34:1 提升到 5.42:1。最终字段名和三个设置分组标题采用系统主文字色，说明和元数据保留辅助灰；输入标签的最低行数与输入正文分开设置。iPad 的证据说明占满容器并左对齐。未把颜色核算或视觉改善当作系统审计通过。

## 验证环境与证据

- Xcode 27.0 / 27A266a，iOS SDK 27.0 / 24A430，iOS Simulator runtime 27.0 / 24A434。
- 专用 iPhone 18 Pro 与 iPad Pro 11-inch M5 模拟器，未操作用户其他模拟器。
- 验证使用隔离源码快照；21 个改动文件与主仓库逐文件 SHA-256 一致。只读 DEBUG fixture 避免页面任务清空已安装的数据或访问未配置的服务；真实请求路径仍由单元测试覆盖。
- 先完成实际 Xcode 编译，再使用同一 derived data 的增量 build-for-testing 和 test-without-building；未运行完整 Web 构建。
- 修正 TEST_RUNNER_ 环境传递，读取回验 appearance、increase_contrast 和 content_size。支持最大辅助字号及深色增强对比度；脚本最终恢复系统设置。
- 测试使用稳定的 feedback.history 标识，保留滚动后可见断言，避免受 Training History 本地化标题影响。原生开关实际点击与输入编辑验证保留；未放宽像素容差和审计规则。

最终执行结果见下方验收记录。PNG 与 xcresult 存在仓库同级 `apple-xcode-refinement-2026-10-03`，不进入 Git；`validation/source-files.json` 保存快照哈希，截图目录和文件名标记设备、主题、布局和页面；manifest 保存原始附件名称与 SHA-256。

## 验收记录

- 最新 Xcode 增量 build-for-testing 成功，包含 iOS、关联 watchOS/Widget 与 UI test targets；相关 Swift 单元测试 33 项通过。
- 未过滤的 10 页面系统审计仍失败：1 项预测更大字号可能裁切（随机种子标签）、9 项动态字体部分支持提示、1 项 Contrast failed（设置“状态”）与 1 项 Contrast nearly passed（反馈“怎样才算达到标准？”）。未使用 issueHandler、类型过滤、错误忽略或放宽容差。
- 动态字体提示涉及语录的设置/来源/计数/共享/标题、背景标签、八字说明、设置提醒标题和目标记忆率。源码使用动态字体；最大字号截图逐项核对实际放大与完整阅读。不能据此把系统报告判定为误报。
- 9 组设备/外观/布局矩阵已完成，共 19 次测试执行通过，包含 90 张核心页面截图；覆盖 iPhone 浅色、深色、增强对比、最大字号和横屏，以及 iPad 普通宽屏、深色增强对比、最大字号与紧凑布局。
- 最后输入标签、设置标题、详情入口和宽屏说明对齐收尾后，再次执行 iPhone 标准字号 9 项、最大字号 2 项、iPad 标准宽屏 1 项，全部通过。这是 12 次最终复验；前后共 31 次测试执行，并非 31 个不同测试。最终新增 30 张核心页面、29 张最大字号滚动截图。
- 最终实图逐页复核：多行输入标签没有继承额外留白；白色生成/排盘图标清晰；iPad 说明与标题同一左边线；记忆详情保持单行；最大字号八字完整说明与反馈记录中间字段均可完整滚动阅读。

## 证据边界

本轮截图为真实原生模拟器运行，使用确定的示例数据。iPad compact 通过公开 horizontalSizeClass 环境模拟紧凑布局，不能视为真实分屏验收。iPad PNG 带 EXIF 旋转，原始宽高不能直接推断画面方向。

`after/matrix` 保存九组矩阵过程证据；前几组分别早于详情入口与标签收尾，以 `source-before-memory-detail-row.json`、`source-before-final-labels.json` 记录对应源码阶段。`after/final` 保存全部最后代码完成后的三组复验；`validation/system-accessibility-audit` 与 delivery xcresult 保存最后代码的原始审计。更早的最大字号与审计附件放在 `iterations`，不混作最终结果。

候选截图尚未成为产品/设计共同批准的像素基线，未宣称正式 RGBA 逐像素回归通过。没有实体设备、watchOS 运行时或最低 iOS 16 运行时验收；减少透明度/动态效果也未获得系统设置回读证据。Xcode accessibility audit 的原始结果保留，实际截图复核不能替代审计全部通过。