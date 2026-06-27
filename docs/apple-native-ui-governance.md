# Apple Native UI Governance

本项目界面以 Apple 原生应用体验为目标，但不得复制 Apple 商标、图标资产、专有素材或品牌内容。所有业务界面必须通过本项目的 native primitives、设计 token 和 `src/styles/apple-*.css` 实现，不允许重新引入旧式全局 UI 体系。

## 唯一入口

- `src/App.tsx` 只能引入 `src/styles/apple-system.css` 作为业务界面样式入口。
- `src/App.css` 只允许作为历史迁移档案存在，不能被入口或 `apple-system.css` 引入。
- 新增样式必须放入 `src/styles/apple-*.css`，按职责拆到 shell、controls、primitives、panels、dialogs、results、mobile、motion、accessibility。

## 组件约束

- 业务页面不得新增裸 `button`、`select`、`input`、`textarea`、旧 `text-button`、旧 `icon-button`、旧 `toggle`、旧 `switch`。
- 交互控件必须优先使用 `src/ui` 下的 Native primitives：Button、IconButton、TextField、SearchField、SelectField、SegmentedControl、Switch、Checkbox、Menu、Popover、List、Table、Dialog、Sheet、Toolbar、Sidebar、InspectorSection。
- 如确实需要新增控件，先扩展 native primitive，再在业务页面使用。

## 视觉标准

- 字体必须使用 `--apple-font`，代码内容使用 `--apple-mono`。
- 普通控件高度使用 `--apple-control-height`，主操作和触控目标使用 `--apple-touch-height`。
- 常规控件和面板圆角使用 `--apple-radius-control` / `--apple-radius-panel`。
- toolbar、sidebar、sheet、dialog、result header 等材质必须使用 blur + saturate。
- hover、active、selected、focus-visible、disabled、loading 状态必须完整。
- 深色模式必须通过 token 和媒体查询覆盖，不允许写死浅色前景/背景。
- 移动端必须覆盖 safe-area，不能出现横向滚动、底部 tab 遮挡和旧三栏叠加。

## 结构标准

- AppShell 固定为 LibrarySidebar + ContentPane + InspectorPane。
- 生成、素材库、背景库、导入、历史、记忆、MySQL / 系统设置都必须有对应模块内容区和 Inspector。
- 左侧 LibrarySidebar 只承载模块导航和系统入口，不再渲染旧素材库列表。
- 复杂页面需要继续拆为可复用组件，避免在 `App.tsx` 继续扩大内联 JSX。

## 弹层与可访问性

- 每个弹层必须包含 `role="dialog"` 和 `aria-modal="true"`。
- 弹层必须注册统一 focus trap，Escape 关闭，关闭后焦点回到触发按钮。
- busy 状态必须阻断关闭，错误信息使用 `role="alert"`，状态提示使用 `role="status"`。
- 背景内容必须通过 inert / aria-hidden 隔离，Tab 不得进入背景。

## 验收门禁

- 本地提交前至少运行：
  - `npm run check:ui-system`
  - `npm run check:visual-acceptance`
  - `npx tsc -b --noEmit --pretty false`
- 涉及布局、弹层、移动端、深色模式时，需要运行 Playwright 原生视觉验收。
- CI 必须保留 native UI governance 检查，禁止绕过。
