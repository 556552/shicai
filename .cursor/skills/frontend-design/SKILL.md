---
name: frontend-design
description: >-
  Applies this project's locked Apple-native visual language (纸/墨蓝/朱砂) when
  building or restyling UI. Forces a short design plan before CSS, blocks
  generic AI aesthetics, and requires apple-tokens, Native primitives, and
  apple-*.css. Use when creating or changing React UI, CSS, layouts, dialogs,
  inspectors, toolbars, empty states, or visual polish.
---

# Frontend Design（本项目适配版）

方法来自 [Anthropic frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design)：先定审美方向，再写代码，写完自检「AI 味」。

**本仓库已经定过方向。禁止再另选一套。** 官方 skill 面向「更有个性的专业站」；这里面向克制的 Apple 系统应用。把大胆用在执行精度上，不要用在换身份上。

权威合约：`docs/apple-native-ui-governance.md`。令牌单源：`src/styles/apple-tokens.css`。

## 已锁定的方向

产品是中文长文的阅读、生成与记忆工具。界面像一张宣纸放在暖桌上，不是 SaaS 着陆页。

三种角色各干一件事，越界就是错：

| 角色 | Token | 只允许出现的地方 |
| --- | --- | --- |
| **纸** | `--semantic-canvas` / `--semantic-surface` / `--semantic-surface-muted` | 全部中性底。暖灰，不是冷灰。 |
| **墨蓝** | `--semantic-action-*` / `--semantic-focus-ring` | 主按钮、链接、焦点、信息态。 |
| **朱砂** | `--semantic-brand` / `--semantic-selected` | 品牌、选中、模块身份、关键数值。只上文字、图标、指示条和淡底，**永不填充按钮**。填充红只留给 `--semantic-destructive`。 |

签名元素已经定了：**标题衬线 + 朱砂印**。不要再发明第二个签名（大数字 hero、紫渐变条、装饰编号 01/02/03、氛围粒子）。

字体不得另选：界面 `--apple-font`，代码 `--apple-mono`，**衬线只给标题**（`--apple-serif-font`）。禁止 Inter、Arial、自托管展示字体、正文斜体。

结构已经定了：`LibrarySidebar + ContentPane + InspectorPane`。新页面先按这三栏拆，不要改成着陆页式单栏 hero。

## 写代码前：短计划

在思考里完成，不要向用户展示一堆方案。只确认这四项仍落在已锁定方向上：

1. **这一屏的单一工作**是什么（读、选、改、确认）。
2. **签名**用已有的标题衬线 / 朱砂印，还是这一屏应当完全安静、没有任何签名。
3. **结构**如何映射到三栏 / Sheet / Dialog，而不是新的页面骨架。
4. **对照下面的 AI 味清单**。任何一条像「随便一个后台都会长这样」——改掉再写代码。

颜色、字号、圆角、阴影、间距、时长全部从现有 token 推导。需要新值时加到 `apple-tokens.css`，不要在业务样式里写 hex / 裸 px / 字面量 `blur()`。

## 本项目的「AI 味」清单

官方 skill 点名的三种通用套版，这里也要避开；但暖纸本身是**本项目的选择**，不要为了避套版改成冷灰。

- Inter / 系统外展示字体 / 正文斜体。
- 紫渐变、装饰渐变、白色内高光、强调色光晕。渐变只允许用户配置的全屏背景。
- 奶油底 + 陶土填充按钮 + 满屏衬线（官方套版 1）。本项目的暖纸 + 朱砂**印**不是这一套——差别就在「印」和「填」。
- 近黑底 + 酸绿 / 朱红点缀（官方套版 2）。深色是暖黑 `#1a1917`，点缀仍是墨蓝与朱砂。
- 报纸排版、零圆角、细线分栏（官方套版 3）。圆角走 `--apple-radius-control/panel/overlay` 三档。
- 模块色染进标题、面板边框或内容区。`--semantic-module-*` 只给侧栏图标底。
- 内容层、卡片、结果区上的 Liquid Glass。玻璃只给导航 / 工具组，同一视口尽量一层。
- 不透明底上叠 `backdrop-filter`（模糊看不见，仍付合成成本）。
- 为了「有设计感」加编号标记、eyebrow、粒子、滚动揭示。结构装置必须编码真实信息。
- 在业务页新增裸 `button` / `input` / `select` / `textarea`，或扩散旧类名 `panel`、`button`、`empty-state`。

## 实现约束

- 控件走 `src/ui` 的 Native primitives；缺了先补 primitive，再给业务用。关闭弹层走统一退场（`.closing` / `useDismissTransition`），不要卸载瞬间消失。
- 新增样式进 `src/styles/apple-*.css`。组件样式由组件自己 `import`，**不要加进** `apple-system.css`（首屏聚合入口，预算几乎没有余量）。
- 动效只用 `--apple-motion-fast/standard/slow` 与 `--apple-ease` / `--apple-spring`。优先接现成 token：`--apple-material-*`、`--apple-spring-real`、`--apple-active-scale`、`--apple-space-*`。`@keyframes` 只插值 `transform` 与 `opacity`。
- hover / active / selected / focus-visible / disabled / loading 必须齐。尊重 `prefers-reduced-motion` 与 safe-area。
- 文案是设计材料：按用户能控制的东西命名，不用系统内部名；按钮与结果用同一动词；空态和错误给出下一步，不道歉、不卖弄。

## 写完自检

对照 Chanel 规则：去掉一件多余的装饰。然后用浏览器走一遍主路径，并核对这些门禁是否仍适用：`check:ui-system`、`check:visual-acceptance`、`check:perf-guardrails`。

UI 提交说明里写清：影响页面、用了哪些 Native primitive、是否动了 token / 动效 / 密度、是否覆盖移动端与深色。
