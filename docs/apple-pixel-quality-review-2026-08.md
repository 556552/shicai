# 前端苹果级像素质量审查报告（2026-08）

## 审查方法与口径

审查对象：蓍蔡（random-token-studio）前端，React 19 + TypeScript + Vite，45 个样式文件、约 28.5k 行 CSS、486 个 TS 文件。

审查方式：通读 `src/styles/` 全部样式文件、`src/ui/` 全部 38 个 primitive、`src/modules/` 全目录、`index.html`、全部治理门禁脚本（`scripts/check-*.mjs`）与 E2E 契约（`tests/e2e/`），并对量化项逐条统计。审查阶段全程只读，未改动任何代码；随后按方案分阶段实施，实施进度见文末「已落地进展」。

量化口径统一说明：

- 「引用次数」指在 `src/` 全目录下对该 token 的 `var(--x)` 出现次数，不含定义处。
- 「裸 px」指 `padding` / `margin` / `gap` 声明中直接书写的 px 字面量，不含 `calc(var(…))` 与 1px 描边。
- 样式文件字节与行数口径为 `wc -lc src/styles/apple-*.css`。
- 首屏 CSS 体积取 `dist/assets/AuthenticatedApp-*.css` 的构建产物实测值。

## 一句话结论

这个项目的问题不是「没有设计系统」——它的令牌架构与门禁基建比多数 Web 产品都强。真正的差距在于**大量令牌定义好了却没被组件引用**：材质令牌 0 引用、真弹簧曲线 0 引用、弹层退场动画 0 接线、间距令牌采用率 4.6%。

规范与现实分叉了。分叉的根因不是团队不自觉，而是**这些规范没有对应的自动检查**：治理文档明确要求只用 token，但门禁只拦得住「用了非法类名」，拦不住「该用 token 的地方写了字面量」。同一根因还造成了一起更严重的事故——项目最核心的视觉验收门禁在主干上已 16/17 失败、长期等于没有生效（详见文末附录）。

综合得分 6.0 / 10。

## 各维度评分

10 分制主观评分，锚定在下文的量化证据上。9 分为「苹果官方级」基准。

| 维度 | 得分 | 主要失分原因 |
| --- | --- | --- |
| 令牌架构 | 8.5 | 单源 + 语义/组件双层别名，架构本身优秀；失分在大量令牌零引用 |
| 排版系统 | 7.5 | 21 种 px 字号与 9 级 type scale 双轨并行 |
| 色彩与主题 | 7.0 | 深色令牌重复定义约 70 行；沉浸式层 49 hex + 105 rgba 脱离系统 |
| 无障碍 | 7.0 | 焦点陷阱与 inert 已制度化；缺 Toast / Tooltip 导致读屏拿不到反馈 |
| 性能基建 | 6.5 | 有字节预算与懒加载门禁；缺 Core Web Vitals，首屏 CSS 近上限 |
| 材质 / 玻璃 | 6.0 | 材质令牌 0 引用，90 处 blur 字面量厚度在 18–32px 间漂移 |
| 动效体系 | 5.5 | 退场动画 0 接线；真弹簧曲线 0 引用；按压 scale 有 6 种取值 |
| 组件工程 | 5.0 | 3,786 行单文件；三套焦点体系并行；缺两个基础 primitive |
| 间距网格 | 4.5 | space token 采用率 4.6%，4pt 栅格实际未生效 |
| 像素级验收 | 3.0 | 核心验收 spec 的截图基线为 0 张，且该 spec 本身已失效 |

## 量化总览

| 指标 | 数值 | 说明 |
| --- | --- | --- |
| 综合得分 | 6.0 / 10 | 见上表 |
| 弹层退场动画接线数 | 0 → 已修复 | CSS 写好 20 个选择器，JS 从未切换 `.closing` |
| 间距令牌采用率 | 4.6% | 96 处 token 引用 vs 1,973 处裸 px |
| 材质令牌引用数 | 0 | 实际是 90 处 `blur()` 字面量 |
| 真弹簧曲线引用数 | 0 | `--apple-spring-real` 定义完整但无人使用 |
| CSS 行数预算余量 | 8 行 → 口径已重构 | 28,492 / 28,500，且该指标本身可被压缩绕过 |
| 像素基线截图 | 0 张 | 核心验收 spec 一张都没有 |
| 视觉验收门禁通过率 | 1/17 → 已修复 17/17 | 审查之外发现，详见附录 |

## P0：阻断性问题（5 项）

这五项要么直接阻断后续所有改造，要么是用户第一眼就能感知的落差。

### P0-1　弹层退出动画从未接线

证据：`src/styles/apple-motion.css:201-230`

`apple-motion.css` 为 20 个弹层选择器写好了完整的 `.closing` 退场动画（`apple-pop-exit`、`apple-sheet-exit`、`apple-backdrop-exit`），但这些规则要求元素卸载前先挂上 `.closing` 才会播放，而全 `src/` 中 0 处切换该类。结果是所有弹窗「进场有动画、退场瞬间消失」，违反 HIG 要求的对称转场。

这是「规范写对了、代码没跟上」的最典型一例，也是单项收益最大的修复点。

### P0-2　CSS 行数预算只剩 8 行

证据：`scripts/check-native-ui-contract.mjs:75`

28,492 / 28,500 物理行。任何新增样式的改动提交上去都会当场构建失败。这意味着在腾出空间之前，本报告的其余所有改造都无法落地——这是整份方案的前置约束。

### P0-3　行数指标可被压缩 CSS 绕过

证据：`src/styles/apple-spider-verse*.css`

| 样式文件 | 字节 | 占用行数 | 字节/行 |
| --- | --- | --- | --- |
| `apple-spider-verse*.css`（6 个） | 134,968 | 5 | 26,994 |
| `apple-shell.css` | 82,249 | 4,179 | 20 |
| `apple-panels.css` | 34,989 | 1,616 | 22 |

漫画特效以 135 KB 只占 5 行预算，而 `apple-shell.css` 每行仅 20 字节，两者相差 1,350 倍。门禁按物理行计费，压缩成单行的 CSS 几乎不花钱——治理规则在**奖励不可读的压缩样式、惩罚格式化良好的样式**。

同时这说明那 8 行余量是「虚假的紧张」：真正吃掉体积的东西根本没计入。

### P0-4　间距令牌形同虚设

证据：`src/styles/apple-tokens.css:174-186`

space token 仅 96 处引用，而 `padding` / `margin` / `gap` 中有 1,973 处裸 px，采用率 4.6%。其中 10px / 6px / 14px 三个非栅格值占比约 56%——4pt 栅格实际上没有生效，控件与列表的「差一点」会逐层累积。

### P0-5　首帧主题闪色（FOUC）

证据：`src/modules/useExperiencePreferences.ts:36`

`data-theme` 在 React `useEffect` 里才设置，`index.html` 无内联脚本。存了深色偏好的用户每次打开都会先看到一帧浅色。这是打开 App 的第一印象。

注：此项实施时受项目 CSP（`script-src 'self'`）与关键请求预算（上限 4）双重限制，内联脚本方案需先确认口径，故排在阶段 1 后段。

## P1：全站一致性问题（7 项）

### P1-1　材质令牌零引用

证据：`src/styles/apple-tokens.css:203-206`

`--apple-material-thin/regular/thick` 定义完整但组件引用 0 次。实际使用的是 90 处 `blur()` 字面量，厚度在 18 / 22 / 24 / 26 / 32px 之间漂移——毛玻璃没有层级概念。

### P1-2　按压手感 scale 有 6 种取值

证据：`src/styles/apple-controls.css:172` 覆盖了同文件 `:106`

token 值是 0.975，实际并存 0.96 / 0.975 / 0.98 / 0.985 / 0.99 / 0.995。同一选择器被后写的规则覆盖，破坏了原设计里非对称 spring 释放的意图。

### P1-3　backdrop 动的是 background 而非 opacity

证据：`src/styles/apple-motion.css:163-167, 195-199`

关键帧从 `transparent` 过渡 `background`，走全屏重绘而不是合成层。iOS 原生遮罩是纯 opacity 淡入。

### P1-4　真弹簧曲线定义了却没用

证据：`src/styles/apple-tokens.css:168`

`--apple-spring-real` 是用 CSS `linear()` 映射的欠阻尼弹簧，引用 0 次。所有转场仍在用 `cubic-bezier` 近似。

### P1-5　沉浸式层脱离设计系统

证据：`src/styles/apple-effects.css:1-25`

全屏模式与背景库直接写 `#050507`、`rgba(18,18,22,.86)` 等，共 49 个 hex + 105 个 rgba，像是另一个独立 App 的样式表。

### P1-6　主题切换无过渡

证据：`:root` / `body` 上 0 处 `transition`

明暗切换是瞬时跳变，缺少 apple.com 的 cross-fade 质感。

### P1-7　深色令牌重复定义约 70 行

证据：`src/styles/apple-tokens.css:231+`

`@media (prefers-color-scheme: dark)` 与 `[data-theme="dark"]` 两段几乎逐行重复，且 `panels` / `results` 等 4+ 文件另有散落的深色硬编码。

注：此项实施时发现 `check-visual-acceptance.mjs` 与 `visualSystemContract.test.ts` 都用字符串断言锁定了这两个块必须同时存在，直接合并会撞上现有契约；改用 CSS `light-dark()` 又牵涉浏览器支持口径。需先确认口径再动。

## P2：工程质量问题（7 项）

### P2-1　缺 Toast 与 Tooltip 原子组件

证据：`src/ui/`（38 个文件）

通知靠 banner 字符串、提示靠原生 `title=`，键盘与读屏用户拿不到这些信息。这两个是 HIG 反馈层的基础件。

### P2-2　三套焦点体系并行

证据：`src/ui/NativeDialog.tsx:22-78`、`src/ui/NativeSheet.tsx:21-75`

两个 `useFocusTrap` 逐行重复，另有全局 `dialogA11y` 与遗留的 `confirm-overlay` 路径。Escape 与焦点恢复行为难以保证全局一致。

### P2-3　巨型组件文件

证据：`src/DocumentImportDialog.tsx`

3,786 行单文件承担了完整的导入子产品。另有 `opsPanel` 1,525 行、`feedbackCenter` 1,385 行、`materialDetailDialog` 1,142 行。

### P2-4　无连续圆角

证据：38 种 `border-radius` 取值

没有 squircle / corner-smoothing，浮层在大圆角处能看出与 iOS 控件的差别。且有 12px / 5px / 11px / 22px 等硬编码绕过了 token。

### P2-5　移动端视口欠账

证据：7 个文件仍有 `100vh`

`dvh` 与 `100vh` 混用；全项目 0 处 `visualViewport` 或 `interactive-widget`，iOS 软键盘顶起未做处理。

### P2-6　首屏 CSS 单文件 246 KB

证据：`dist/assets/AuthenticatedApp-*.css`

gzip 后 39.4 KB，预算上限 46 KB，已近见底。`index.html` 无字体与 CSS 的 preload，也没有关键 CSS 内联。

### P2-7　四个重复的 spin 关键帧

证据：`apple-primitives.css:80`、`apple-markdown.css:441`、`apple-results.css:1024`、`apple-workflow-launcher.css:359`

同一个旋转效果写了 4 遍。这是 196 个 `@keyframes` 里可直接合并的一类。

## 改造方案

五个阶段按依赖顺序排列。阶段 0 是硬前置；阶段 1 性价比最高；阶段 2 是「像素级」的分水岭；阶段 3 负责焊死成果；阶段 4 需要设计方向决策。

### 阶段 0 · 腾预算与修指标

必须最先做。当前只剩 8 行余量，不先腾出空间，后面所有阶段都无法落地。本阶段是净删减，不新增任何视觉特性。

| 动作 | 位置 / 现状 | 收益 | 工作量 |
| --- | --- | --- | --- |
| 合并深色令牌重复块：`@media dark` 与 `[data-theme=dark]` 收敛为一组 `:where()` 选择器 | `apple-tokens.css:231+` | 省约 70 行，深色值回归单一真相源 | 0.5 天 |
| 4 个 spin 关键帧合并为 1 个 | `primitives:80` / `markdown:441` / `results:1024` / `workflow-launcher:359` | 省约 12 行 | 0.5 天 |
| 门禁口径从「物理行」改为「声明数 + gzip 字节」双轨 | `check-native-ui-contract.mjs:73-77` | 预算变可信，不再奖励压缩、惩罚可读 | 1 天 |
| 把散落在 panels / results / shell 的深色硬编码收回 token | `apple-panels.css:1576-1588` 等 4+ 文件 | 同时回收裸色预算（现 63/65） | 1 天 |

### 阶段 1 · 可感知度最高的一批

投入最小、观感提升最大。这一阶段拿下用户能立刻感觉到的「苹果味」的大部分。

| 动作 | 位置 / 现状 | 收益 | 工作量 |
| --- | --- | --- | --- |
| 接线弹层退出动画：抽一个 `useDismissTransition`，统一在卸载前加 `.closing` 并延迟至动画播完 | `apple-motion.css:201-230`（CSS 已就绪，只差 JS） | 20 个弹层一次性获得苹果式退场，单项收益最大 | 2-3 天 |
| backdrop 进出场改为 opacity 关键帧 | `apple-motion.css:163-167, 195-199` | 进合成层，去掉全屏重绘 | 0.5 天 |
| 按压 scale 全量收敛到 `--apple-active-scale`，删掉 `controls.css:172` 的覆盖 | 6 处不同取值 | 全站按压手感统一，恢复非对称 spring 释放 | 1 天 |
| `index.html` 加内联主题脚本，首帧即写入 `data-theme` | `index.html` / `useExperiencePreferences.ts:36` | 消除首帧闪色，这是打开 App 的第一印象 | 0.5 天 |
| `:root` 加 200ms 主题 cross-fade（`background` / `color` / `border-color`） | 当前 0 处 | 明暗切换不再跳变 | 0.5 天 |
| 启用 `--apple-spring-real` 于 sheet 进场、dialog pop、segmented thumb | `apple-tokens.css:168` | 从「近似弹簧」升级到真实物理感 | 1 天 |

### 阶段 2 · 像素级一致性收敛

把「定义了但没落地」的令牌全部灌进组件。这是从「像苹果」到「像素级一致」的分水岭。

| 动作 | 位置 / 现状 | 收益 | 工作量 |
| --- | --- | --- | --- |
| 材质令牌落地：90 处 `blur()+saturate()` 字面量改为 `var(--apple-material-*)`，补 ultraThin 档 | 组件引用 0 次 vs 90 处字面量 | 毛玻璃厚度全站统一，材质有层级 | 2-3 天 |
| 间距令牌迁移：1,973 处裸 px 按 primitives → controls → shell → panels 分批换成 space token | 采用率 4.6% | 4pt 栅格真正生效，控件与列表的「差一点」累积消失 | 5-8 天 |
| 字号双轨收敛：21 种 px 字号并入 9 级 type scale | 12px×201、11px×121、13px×74 | 中文 UI 密度整齐，行高不再互相错位 | 3 天 |
| 沉浸式色板收编为 `--semantic-immersive-*` | `apple-effects.css`（49 hex + 105 rgba） | 全屏与背景库回到同一设计系统 | 2 天 |
| 硬编码时长与曲线回收到三档 token | `dialogs:459`、`workflow-launcher:90`、`learning-workspace:388`、`effects:481/930`、`results:20`、`document-import:521` | 动效节奏统一 | 1 天 |
| 关键浮层引入连续圆角（squircle 近似） | 当前 0 处 | 大圆角处不再露出 Web 味 | 2 天 |
| 为所有玻璃层补统一 `@supports backdrop-filter` 降级 | 现仅 2 处 | 不支持的环境不会糊成一片 | 0.5 天 |
| 清理布局触发属性过渡：`width` 进度条、`box-shadow` / `background` hover 改为 `transform` / `opacity` | width×3、box-shadow×8、background×15 | 长列表 hover 不掉帧 | 1-2 天 |

### 阶段 3 · 工程与验收基建

把成果焊死，防止下一次迭代又漂回去。也补上目前完全没人守的维度。

| 动作 | 位置 / 现状 | 收益 | 工作量 |
| --- | --- | --- | --- |
| 补 Toast + Tooltip primitive，替换散落的 `title=` 与 notice 字符串 | `src/ui` 缺这两个 | 反馈层达到 HIG 标准，同时补上读屏可达性 | 3 天 |
| `native-visual-acceptance` 补真实截图基线（现 0 张） | 全项目 19 张 PNG 都在别的 spec | 像素回归第一次真正被守住 | 2-3 天 |
| 焦点体系合一：两个重复的 `useFocusTrap` 抽成单一 hook，收敛遗留 overlay | `NativeDialog.tsx:22-78` / `NativeSheet.tsx:21-75` | Escape、焦点恢复、背景隔离行为全局一致 | 1-2 天 |
| 首屏 CSS 拆分：246 KB 单文件改为关键 CSS 内联 + 其余异步 | gzip 39.4 / 46 KB 已近上限 | 首屏更快，且给后续样式腾出字节预算 | 2 天 |
| 清 `100vh` 残留并接入 `visualViewport` 处理 iOS 软键盘 | 7 个文件残留；`visualViewport` 0 处 | 移动端输入不再被键盘遮挡 | 1-2 天 |
| 拆 `DocumentImportDialog`（3,786 行）为向导 / 预览 / OCR / 保存四个模块 | 最大单体技术债 | 让导入流程可被单独设计与验收 | 5 天 |
| 加 Lighthouse CI，把 LCP / INP / CLS 纳入门禁 | 现有预算只管字节 | 补上唯一还靠人工清单的性能维度 | 2 天 |

### 阶段 4 · 品牌取舍（需决策）

这一步是设计方向决策，不是技术问题。

| 动作 | 位置 / 现状 | 收益 | 工作量 |
| --- | --- | --- | --- |
| Spider-Verse 漫画特效降为 opt-in 或开发者彩蛋，默认关闭 | 6 个文件 135 KB；196 个 `@keyframes` 中约 75% 服务于它 | 主 shell 的动效气质回到苹果的克制；点击时的 filter / blend / steps 开销也一并消失 | 1 天（配置化） |

决策结果：保留漫画特效，本阶段不执行。

## 建议新增的门禁

项目已有的门禁很强——`check:ui-system` 与 `check:visual-acceptance` 确实做到了「不符合设计系统就无法构建」。缺的是下面这几条，它们对应的正是本次发现的、目前完全没人守住的维度。

| 新增门禁 | 拦什么 | 落点 |
| --- | --- | --- |
| 间距令牌 lint | `padding` / `margin` / `gap` 出现裸 px 即失败（放行 `calc(var(…))` 与 1px 描边） | `check-native-ui-contract.mjs` |
| 材质 lint | `backdrop-filter` 里出现 `blur()` 字面量即失败 | `check-native-ui-contract.mjs` |
| 动效 lint | `transition` / `animation` 出现非 token 的时长或曲线即失败 | `check-native-ui-contract.mjs` |
| 退场契约 | 每个已注册弹层在关闭时必须能观测到 `.closing` 类 | `native-visual-acceptance.spec.ts` |
| 预算口径换算 | 物理行 → 声明数 + gzip 字节，消除压缩绕过 | `check-native-ui-contract.mjs:73-77` |
| 像素基线 | 9 个页面 × 明暗 × 3 设备的 `toHaveScreenshot` | playwright（新增基线） |
| 首帧主题 | 断言首帧 `data-theme` 已就位，无 FOUC | e2e 新增断言 |
| Core Web Vitals | LCP / INP / CLS 与长任务预算 | 新增 lighthouse job |

为什么必须靠门禁而不是靠自觉：本次发现的问题里，至少四项（材质令牌零引用、真弹簧零引用、退场动画零接线、间距令牌 4.6% 采用率）都是「规范写对了、代码没跟上」。治理文档已经明确要求只用 token，但没有对应的自动检查，所以规范和现实分叉了。补齐这几条 lint 之后，这类分叉不会再发生。

## 已落地进展

截至 2026-08-19：

| 项目 | 提交 | 状态 |
| --- | --- | --- |
| 阶段 0 · 4 个 spin 关键帧合并为 1 | `b8155e1` | 已完成 |
| 阶段 0 · 门禁口径改为声明数 + 字节双轨 | `b8155e1` | 已完成 |
| 阶段 1 · 弹层退场动画接线 | `e7f5203` | 已完成 |
| 附录事故 · 修复失效的视觉验收门禁 | `e7f5203` | 已完成 |
| 阶段 0 · 合并深色令牌重复块 | — | 阻塞，待确认口径（见 P1-7 注） |
| 阶段 1 · 消除首帧闪色 | — | 阻塞，受 CSP 与关键请求预算限制（见 P0-5 注） |
| 其余各项 | — | 未开始 |

弹层退场动画的实现要点（`src/ui/useDismissTransition.ts`）：`requestClose()` 先置 `closing` 让退出动画播完，再通知父级卸载；时长从 `--apple-motion-standard` 读取，不在 TS 里另写一份常量与 token 分叉；`prefers-reduced-motion` 下直接关闭（此时 `.closing` 规则本身也不生效）；对退场中的重复触发做幂等保护。`NativeDialog` 与 `NativeSheet` 的遮罩点击、关闭按钮、Escape 三条关闭路径统一走 `requestClose`。

配套防回归为双侧断言：静态门禁检查退场关键帧存在、关键帧绑在 `.closing` 上、两个组件确实使用了该 hook；E2E 用 `MutationObserver` 记录 `closing` 是否出现过（300ms 的退场窗口用轮询容易抓空）。两处断言均已用探针反验——移除接线后确实转红，不是永真断言。

## 附录：审查之外发现的门禁失效事故

这起事故不在原审查范围内，是在实施阶段 1 时发现的，但它与本报告主题同源，且严重程度高于报告中任何一项。

**现象**：项目最核心的 UI 门禁 `native-visual-acceptance`（CI 中每次改动 UI 都会跑）在主干上 17 条测试有 16 条失败，长期等于没有拦住任何东西。已在干净基线上跑全量对照确认，与本轮改动无关。

**根因**：`32c9c62`（2026-08-11 引入检索能力）新增了两个后端命令，但 E2E fixture 没有同步补 mock，请求落进测试的兜底响应后返回了形状不符的数据。

- `load_search_index_status` 缺失，导致侧栏读取 `globalSearchIndex.counts.embeddings` 时抛异常，整个工作台被错误边界接走——应用启动阶段即白屏，测试连第一个断言都到不了。
- `load_app_resources` 缺失，导致顶部弹出「缺少有效的 resources 字段」的全局报错。

**修复**：补齐两条 mock，按请求的资源名返回对应切片。该 spec 17 条全部恢复通过。

**待决策的衍生问题**：`src/modules/workspaceShell.tsx:198` 的 `globalSearchIndex.counts.embeddings` 在类型上 `counts` 是必填，所以生产环境后端总会返回、不会崩。但只要负载形状有偏差（例如桌面版配了旧的 sidecar），一个角落里的统计文字就能让整个工作台白屏。加可选链兜底成本极低，建议评估。

**这起事故的启示**：本报告反复强调「规范与现实分叉」，而门禁本身也会分叉——一道长期不看结果的门禁，比没有门禁更危险，因为它提供了虚假的安全感。建议为 CI 关键 job 增加失败告警，不要只依赖 PR 页面的红叉。