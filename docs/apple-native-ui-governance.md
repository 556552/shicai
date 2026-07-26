# Apple Native UI Governance

本项目界面以 Apple 原生应用体验为目标，但不得复制 Apple 商标、图标资产、专有素材或品牌内容。所有 UI 质量要求都必须落到代码门禁，不能只靠口头约定或人工主观判断。

## 核心原则

- 以后不能再靠“看起来像苹果”，必须让代码层面“不符合 Apple native 设计系统就无法通过构建”。
- 所有颜色、圆角、高度、阴影、字体、材质、动效 token 只允许从 `src/styles/apple-tokens.css` 定义。
- `src/App.css` 历史迁移档案已随死资产清理删除，不得重新引入，也不能被入口、业务页面或 `src/styles/apple-system.css` 引用。
- 业务界面核心样式的聚合入口是 `src/styles/apple-system.css`，该文件只能汇总 `src/styles/apple-*.css`，且首个 import 必须是 `apple-tokens.css`。
- 例外（懒加载分片）：低频且体积较大的工作区模块（八字、背景库、全屏动态背景、文档导入）可以就近 import 各自的 `apple-*.css` 分片，以保持按需分包收益。每个分片必须同时满足：命名为 `apple-*.css`；只被其指定的懒加载入口引用（登记在 `check:ui-system` 的 `ALLOWED_CSS_IMPORTS` 白名单）；不得再被 `apple-system.css` 汇总（避免重复加载与重复层叠）；不得进入首屏样式；不得成为无人引用的孤儿样式表。以上均由 `check:ui-system` 自动强制——文档与门禁不允许分叉。
- 新增 UI 样式必须进入 `src/styles/apple-*.css`，不得新增非 `apple-*` 的系统 UI 样式文件。

## Native Primitives 白名单

业务页面禁止新增裸 `button`、`input`、`select`、`textarea`。需要交互控件时必须使用或扩展 `src/ui` 中的 Native primitives：

- `NativeButton`
- `NativeIconButton`
- `NativeTextField`
- `NativeSelectField`
- `NativeDialog`
- `NativeSheet`
- `NativeContextMenu`
- `NativeList`
- `NativeTable`
- `NativeInspectorSection`
- 其他已有 Native primitives：`NativeSearchField`、`NativeSwitch`、`NativeCheckbox`、`NativeMenu`、`NativePopover`、`NativeToolbar`、`NativeSidebar`、`NativeEmptyState`、`NativeSegmentedControl`

禁止继续扩散旧类名：`panel`、`button`、`text-button`、`icon-button`、`toggle`、`switch`、`inline-input`、`empty-state`。如果确实缺控件，先补 Native primitive，再在业务页面使用。

## 结构标准

- AppShell 固定为 `LibrarySidebar + ContentPane + InspectorPane`。
- 新页面必须先设计成 `LibrarySidebar / ContentPane / InspectorPane` 的模块结构。
- 生成、素材库、背景库、导入、历史、记忆、MySQL / 系统设置都必须有模块内容区和 Inspector。
- 左侧 LibrarySidebar 只承载模块导航和系统入口，不再渲染旧素材库列表。
- 复杂页面必须继续拆分组件，避免 `App.tsx` 继续扩大内联 JSX。

## 视觉标准

- 字体必须使用 `--apple-font`，代码内容使用 `--apple-mono`。
- 普通控件高度使用 `--apple-control-height`，主操作和触控目标使用 `--apple-touch-height`。
- 常规控件、内容面板和浮层分别使用 `--apple-radius-control` / `--apple-radius-panel` / `--apple-radius-overlay`，不得用单一圆角抹平层级。
- Liquid Glass 只用于导航、工具组、浮动控制等功能层，不得覆盖正文、卡片或结果内容层；同一视口应尽量只保留一个主要玻璃层。
- toolbar 默认透明，相关操作应组成单一、克制的功能玻璃组；不得为了材质感让整条顶栏持续模糊内容。
- 常规界面禁止装饰渐变、白色内高光、环境光和强调色光晕；普通面板不投影，浮层阴影统一使用 token。渐变只允许用于用户主动配置的全屏背景。
- 品牌色、普通操作、焦点、选中、阅读强调和危险操作必须使用不同的语义 token；系统红只表达危险或不可逆操作。
- hover、active、selected、focus-visible、disabled、loading 状态必须完整。
- 深色模式必须通过 token 和媒体查询覆盖，不允许在业务代码写死浅色前景/背景。
- 移动端必须覆盖 safe-area，不能出现横向滚动、底部 tab 遮挡和旧三栏叠加；底部主导航默认不超过五项且不得依赖横向滚动发现入口。
- 全屏结果默认只保留内容、复制、更多和关闭；外观、密度、导出及诊断能力按需显现，不能与结果正文争夺首屏。

## 动效、密度和图标

- 动效时长只使用 `--apple-motion-fast`、`--apple-motion-standard`、`--apple-motion-slow`。
- easing 只使用 `--apple-ease` / `--apple-spring`。
- hover 位移、sheet 进入、dialog pop、backdrop 进入必须支持 `prefers-reduced-motion`。
- 页面 padding、panel gap、toolbar gap、list row height、inspector section spacing 必须来自现有 apple 样式模块，不允许业务局部硬编码。
- 图标统一使用 `lucide-react` 或项目内合法图标；不得使用 Apple 商标、Apple 图标资产或专有素材。

## macOS 原生集成

- 桌面窗口使用统一标题栏、系统交通灯和 `data-tauri-drag-region`，不得重新绘制或仿制系统窗口控件。
- 应用菜单使用 Tauri 原生菜单；编辑、窗口、服务、隐藏和退出使用系统预定义菜单项，自定义命令统一桥接到现有页面动作。
- 窗口尺寸、位置和最大化状态由 `tauri-plugin-window-state` 统一持久化，业务组件不得另写第二套存储。
- 触感只在生成完成、范围/档位切换和危险确认等关键时刻触发；macOS 使用公开的 `NSHapticFeedbackManager`，其他平台静默或短促降级并尊重减少动态效果。
- 素材、结果等对象型内容必须提供右键入口；右键菜单须支持方向键、Home/End、Escape 和焦点恢复。
- 禁止为了窗口毛玻璃启用 `macos-private-api`；原生质感不能以失去 App Store 上架资格为代价。

## 弹层与可访问性

- 每个弹层必须包含 `role="dialog"` 和 `aria-modal="true"`。
- 弹层必须注册统一 focus trap，打开后焦点进入弹层，Tab 不得跑到背景。
- Escape 必须关闭可关闭弹层，busy 状态必须阻断关闭。
- 关闭后焦点必须回到触发按钮。
- 背景内容必须通过 inert / aria-hidden 隔离。
- 错误信息使用 `role="alert"`，状态提示使用 `role="status"` 或统一 live region。
- 可确定的长任务必须显示阶段或进度，并提供取消或安全离开路径；不可确定进度时也必须说明当前阶段与下一步。

## 自动门禁

本地、CI / GitHub Actions、构建都必须执行：

- `npm run check:ui-system`
- `npm run check:visual-acceptance`
- `npm run check:structure`
- `npx tsc -b --noEmit --pretty false`
- 涉及 UI 页面、弹层、移动端、深色模式或布局时执行 `npm run test:native-visual`
- 涉及结果区展示时执行 `npm run test:visual`

`npm run build` 必须继续接入 UI 合约、视觉合约和结构预算。CI 必须在 pull_request 和 push 上强制执行，不得只保留 workflow_dispatch。

## 页面级视觉验收

Playwright 必须覆盖：

- 桌面端
- 移动端
- 深色模式
- 生成页
- 素材库
- 历史
- 记忆
- 导入 Sheet
- 背景库
- MySQL / 系统设置
- 所有通用弹层

验收内容包括系统字体、控件高度、分层语义圆角、内容层平面材质、功能层克制玻璃、无装饰渐变和光晕、hover / active / selected / focus、safe-area、横向溢出、底部导航完整可见、全屏默认工具数量、dialog aria、Escape、focus trap、busy 阻断、关闭后焦点恢复。

## 视觉预算

- 页面级 Playwright 需要检查 DOM 数量，防止列表和卡片无限渲染造成卡顿。
- 需要检查横向滚动溢出、过多 blur/backdrop-filter 层、卡片高度异常和移动端 viewport 溢出。
- 大数据列表继续使用虚拟滚动或分页，不允许一次性渲染所有行。
- `App.tsx` 新增状态、副作用或直接后端调用前，应先判断能否进入 `src/modules`、领域 hook 或 repository，避免入口文件继续承接业务细节。

## PR / Commit 要求

每次 UI 改动必须在 PR 或 git log 中写清楚：

- 影响页面
- 使用的 Native primitives
- 是否通过视觉验收
- 是否覆盖移动端 / 深色模式 / 弹层 a11y
- 是否涉及 token、动效、密度、图标或可访问性规则变更
- 是否通过结构预算检查，新增 UI 是否已进入模块或 Native primitive

如果有视觉差异，必须说明是通过 token 调整还是新增 Native primitive，不允许在业务页面局部硬编码。
