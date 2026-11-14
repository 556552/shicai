# Apple UI 清晰度与界面细节审查（2026-10-01）

审查基线：`main / a71f84b`。本轮继续完成此前已授权的专注阅读修复；下述新发现作为审查结果记录，尚未批量修改。使用本机 Vite、隔离 API fixture、Chromium/WebKit 截图和 DOM 测量，不访问生产数据，不运行完整构建。

## 2026-11-14 复核：Web 端 14 项已收口

本轮在 Chromium 实机上逐项复核，F01–F10、F13、F14 已全部修复；F11、F12 属 Apple 原生端，按 [维护范围约束](maintenance-scope.md) 停止维护，仅作历史记录保留。

复核方法不依赖主观打分，而是按证据重新测量：分段控件底板用 `getBoundingClientRect` 对齐度实测，深色对比度用「实际渲染前景色 × 逐层合成背景色」重新计算（419 个文本节点、三个页面 × 明暗双主题、零失败），字号与溢出用计算样式实测。修复项已各自补上回归门禁：

- F01 分段控件底板：`native-visual-acceptance.spec.ts` 的分段控件几何用例（对齐 ≤1px、缩放为 1、圆角真实绘制）。
- F13 运维标题：新增 `ops panel keeps its title readable beside the action row`，按实际矩形交集断言标题不被操作条压住。
- 整体布局漂移：新增页面级像素基线（生成/素材/历史 × 明暗），守住间距、换行与层级错位。

F11、F12 保持「原生端、停止维护」状态，Web 端不因此新增功能。

## 结论与处理顺序

当前有 **14 项证据明确的待处理问题**：12 项通过网页实际渲染确认，2 项由原生 Swift 源码及资源链确认。没有发现需要将整个界面重写的问题。清晰度不足主要来自图片采样、过小中文、深色低对比和局部布局缺失；不能把正常抗锯齿、所有毛玻璃或所有分数像素位置统称为“模糊”。

优先顺序：公共选中控件 → 图片/PDF清晰度与可见操作 → 深色对比及中文字号 → 编辑器与平板布局 → 设计一致性。先修可复用控件和语义 token，再处理页面专有布局，避免大量局部覆盖。

| 编号 | 优先级 | 问题 | 证据性质 | 当前状态 |
| --- | --- | --- | --- | --- |
| F01 | P2 | 分段选择控件的选中底板实际只有1px | 双引擎、桌面/手机/平板实测 | 已修复（底板按真实宽度绘制，几何用例守住） |
| F02 | P2 | 白底图片上，默认收起状态的关闭和图片信息按钮几乎不可辨 | WebKit 深浅色实际截图、样式链 | 已修复（收起态改用沉浸式表面与前景 token） |
| F03 | P2 | Retina下PDF适宽预览源像素不足 | 标准纸张尺寸、DPR与位图尺寸实测 | 已修复（预览倍率改由 renderScale 驱动） |
| F04 | P2 | iPad PDF全屏残留空网格轨道，浪费大量高度 | 820×1180深浅色实测 | 已修复（全屏主体重置为单行网格） |
| F05 | P2 | 深色选中项/徽标对比度不足 | axe与最终合成色测量 | 已修复（深色选中改为语义令牌，实测达标） |
| F06 | P2 | 深色链接误用按钮填充色，文字发暗 | axe实测 | 已修复（文字链接与按钮填充色分角色） |
| F07 | P2 | 中文说明、证据正文误用10px微型字号 | 1×/2×及手机计算样式、截图 | 已修复（全项目无 10px 正文残留） |
| F08 | P2 | 素材编辑器标签粘连、上传区缺少布局、页脚贴边 | 双引擎深浅色截图及布局测量 | 已修复（上传区与页脚改为共享布局） |
| F09 | P2 | 触控平板PDF工具的实际点击区只有28/38px | 含伪元素的真实命中测量 | 已修复（触控尺寸按 coarse pointer 覆盖） |
| F10 | P3 | 中文字数摘要仍被合成斜体 | 手机和编辑器截图、计算样式 | 已修复（公共元信息排版显式 normal） |
| F11 | P2 | 原生结果图片持续使用360px缩略图，没有升级原图 | 源码链确认；未运行原生UI | 原生端停止维护，历史记录保留 |
| F12 | P2 | 原生“原文”固定字号，不随系统大字体缩放 | 源码确认；未运行原生UI | 原生端停止维护，历史记录保留 |
| F13 | P2 | 服务器运维操作条挤压并覆盖标题 | 双引擎、1280/1440桌面实测 | 已修复（标题与操作组改为纵向排列，几何用例守住） |
| F14 | P2 | 深色危险文字按钮对比度不足 | 双引擎深色实际合成色测量 | 已修复（危险前景改用深色软底验证过的令牌） |

P2表示需要修复的展示/可用性缺陷，P3表示较低优先级的视觉细节。本文没有用主观“苹果级评分”代替证据。

## 已确认问题的复现、原因与修复方向

### F01：分段选择器失去选中底板

学习“今天/练习/进展/方法”、知识库分类、设置主题、素材详情和历法输入方式均受影响。选中项仅余文字颜色差，轨道左侧出现细线。

- `src/ui/NativeSegmentedControl.tsx:96` 将宽度写成带 `px` 的字符串；`src/styles/apple-primitives.css:540` 将它传给只接受无单位数的 `scaleX()`，使整个 transform 失效。
- 学习选中按钮101px、设置主题按钮380px，底板实际宽均为1px，计算 transform 为 `none`；同时 `.has-thumb` 清除了选中按钮的后备背景。
- 建议按真实宽度与位移绘制底板，避免把1px背景、圆角和阴影一起横向拉伸。选中项/容器尺寸变化后更新几何；补选中底板位置、宽度与切换状态断言。
- 证据：`desktop/focused.json`、`desktop/focus-chromium-light-segment.png`、`mobile/segmented.json`。

### F02：白底图片遮住默认的白色操作按钮

打开白底文档截图或测试图，图片查看器默认收起工具栏。390×844下图片从y=14开始，右上“图片信息”和关闭按钮直接叠在白色图片上，缺少稳定的深色衬底。展开工具栏后的对比度合格，不能覆盖默认状态的问题。

- `src/styles/apple-dialogs.css:1317` 给关闭按钮白色前景与半透明白填充；`:2038` 给图片信息按钮白色前景，但未给收起工具组统一的深色表面。
- 根因是前景/衬底没有成对定义，不是图片本身被模糊。Web查看器仍成功载入完整1600×1000测试原图，没有误取缩略图。
- 建议复用沉浸式深色功能表面与前景 token，覆盖白图、黑图、复杂照片；同时检查默认与展开状态。需要按实际图片背景验收，不能仅计算工具栏自身颜色。
- 证据：`root/image-390-light.png`、`root/image-390-dark.png`、`root/images.json`。截图中服务错误通知来自fixture缺少非目标接口，不计为产品错误。

### F03：PDF适宽只放大旧位图，Retina预览偏软

820×1180、DPR2导入612×792pt测试PDF后点“适宽”：原图949×1228，显示794×1027.42 CSS px，目标约1588×2055物理像素。源采样仅约目标60%，适宽前后位图尺寸不变。

- `src/DocumentImportDialog.tsx:199` 默认renderScale为1.55；`:3674` 按该倍率绘制位图；`:2996` 的适宽只改变viewScale。`src/DocumentImportPdfSourcePane.tsx:81,132`继续缩放既有图片。
- 建议显示尺寸×DPR驱动可见页的惰性重渲染，缩放结束后替换更清晰预览，并保留像素/内存预算与用户清晰度配置。预览分辨率和导出配置要分开考虑。
- 不能据此断言所有PDF导出模糊，当前证据仅指高DPI适宽预览。
- 证据：`mobile/followup-a4.json`、`mobile/ipad-a4-pdf-fit.png`；文件生成脚本保留在证据目录。

### F04：平板PDF全屏空轨道

820×1180下，常规纸张PDF全屏工作台仅高557.47px，下方622.53px空白；切换适宽后仍有420px空白。底部工具条也提前结束，因此不是PDF纵横比造成的正常留白。

- `src/styles/apple-document-import.css:39` 全屏只重置grid areas/columns；`:1444` 的≤1120px三行堆叠规则继续生效。`:1482`的补丁只覆盖≤780px或短横屏。
- 建议在公共全屏主体规则重置为单行 `minmax(0, 1fr)`，让画布获得剩余高度，避免按机型逐个补断点。
- 证据：`mobile/followup.json`、`mobile/followup-a4.json`、`mobile/ipad-a4-pdf-default.png`。

### F05：深色选中项对比度不足

普通15px侧栏当前入口，前景 `#e8705f`、实际底色 `#49312b`，对比度3.93:1。素材“当前”徽标3.92:1，当前分类4.44:1，应试分类计数3.05:1。这些并非禁用态。

- 来源：`src/styles/apple-tokens.css:54`，使用点 `apple-shell.css:1285`、`apple-identity.css:333`、`apple-exam.css:158`。
- 选中软底嵌套叠加进一步降低对比。建议分别调整深色selected前景/背景，避免嵌套徽标再次叠同色半透明底。
- 对普通小字使用4.5:1验收线，参见[WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)。图标与大字号另按相应条件判断，不把所有元素统一套一个阈值。
- 证据：`desktop/details.json` violations、`desktop/detail-dark-materials.png`、`desktop/detail-dark-exam.png`。

### F06：深色链接复用填充色

知识库“查看知识”和应试DOI链接使用 `#3573b0`，在 `#26231f`内容面上只有3.15:1。文字实际13px/10px，明显比周围正文发暗。

- `src/styles/apple-knowledge.css:202`、`src/styles/apple-exam.css:705` 使用 `--apple-accent`，这是按钮填充角色；反馈历史的“进行中”徽标（`src/styles/apple-feedback.css:524–531`）和更多页“机制/设置”（`:352–354`）也复用了同一填充色。现有 `--apple-link` 已映射适合文字的语义色。
- 建议统一文字链接及hover的token职责，保留按钮填充色，不在每页写一个亮蓝常量。
- 证据：`desktop/details.json`、`desktop/extra.json`、`desktop/detail-dark-knowledge.png`。

### F07：10px微型字号进入中文说明和正文

顶栏语录元信息、计时器/点击计数说明、侧栏最近打开说明，以及应试证据正文/局限/书目使用10px。在1×普通屏上更难辨，并非整个文字层使用了blur。

- `src/styles/apple-exam.css:666`、`apple-shell.css:279,862`、`apple-timer.css:46`、`apple-action-counter.css:62`。
- `apple-tokens.css:265`明确micro用于数字/全大写计量标签，中文正文不应落入此档；项目规范要求界面文字不低于11px。反馈历史左侧“进行中”（`src/styles/apple-feedback.css:836–843`）同样为10px，步骤数字仍属于合理的计量标签例外。
- 建议说明文字至少caption-2，连续阅读正文用caption/subheadline；不粗暴放大全部角标，保留合理的计量标签密度。
- 证据：`desktop/metrics.json` smallText、`desktop/webkit-1x-light-exam.png`、`mobile/report.json`。

### F08：复杂素材编辑器缺少共享布局

素材详情→编辑：“参与随机”与“权重”连在一起，上传区“添加图片拖拽图片…”同排粘连，保存按钮与右边框相贴，底部提示贴左边框。

- `src/modules/complexMaterialEditorDialog.tsx:161,385,415`。
- `.material-editor-options`计算display为block、gap为normal；上传区padding为0。上传布局只定义在 `src/styles/apple-dialogs.css:1703` 的素材库弹窗后代，Portal中的独立编辑器匹配不到。`:312`的共享页脚规则也没有inset。
- 建议把上传区作为复用布局供新增/编辑共用；为字段行和页脚补统一间距，避免复制两套样式。
- 证据：`desktop/focused.json`、`desktop/focus-chromium-light-editor.png`、`desktop/focus-webkit-dark-editor.png`。

### F09：触控平板仍使用桌面PDF操作尺寸

820×1180触控模式中，缩放预设实际有效高度28px；移除来源28px按钮虽有向外扩5px的伪元素，实际有效高度也仅38px。手机对应入口已经44px，平板遗漏。

- `src/styles/apple-document-import.css:818,868`；44px覆盖集中在`:1482,1547`的手机/短横屏规则。公共补偿在 `apple-controls.css:71`。
- 已以elementFromPoint沿按钮中心纵线测试命中，包含伪元素，不是仅凭按钮box误报。
- 建议把触控尺寸按coarse pointer处理，把页面密度断点独立保留；检查扩大后的相邻删除/来源入口不重叠。
- 44px是本项目已选用的触控目标，不声称所有28px都违反同一条通用标准。Apple的[无障碍指导](https://developer.apple.com/design/human-interface-guidelines/accessibility)也区分推荐和最低目标。
- 证据：`mobile/followup.json` hits。

### F10：中文字数摘要合成斜体

复杂素材“0 行 / 0 字符”、编辑器统计与同排标签字形不一致，中文笔画被倾斜。

- `src/modules/materialComposerPanel.tsx:186`的em，`src/styles/apple-panels.css:1603`没有覆盖font-style；编辑器同类元信息也可见。
- 建议保留语义，在共同元信息排版规则中设置normal。项目的中文禁斜体规则当前没有覆盖所有业务位置。
- 证据：`mobile/small-light-complex.png`、`desktop/focus-chromium-light-editor.png`。

### F13：服务器运维操作条覆盖标题

设置→高级→服务器运维在 1440×900 和 1280×900 的双引擎桌面视口都复现。标题右边的操作条为了保持单行被压出可用列，刷新按钮与“运维与恢复”标题发生覆盖；1440px重叠约748 CSS px，1280px约636 CSS px。页面仍可滚动，但标题与操作入口的视觉层级已经不可接受。

- `src/modules/opsPanel.tsx:834–857`把标题与操作入口放在同一行；`src/styles/apple-shell.css:3396–3401`和`src/styles/apple-panels.css:1514–1523`允许按钮收缩，却没有为标题和操作组提供换行/菜单状态。
- 同一面板的`.ops-grid`在计算样式中仍是block，声明的列间距没有生效；运维说明文字也沿用了合成斜体。这些是同一组件的关联细节，不能用加大页面宽度掩盖。
- 建议让标题和操作组在可用宽度不足时换行，或把次级操作收进稳定的菜单入口；保留标题可读宽度和键盘/触控顺序，补1280/1440、双主题、双引擎回归。
- 证据：`desktop/ops-geometry.json`、`desktop/ops-overlap-1440.png`、`desktop/ops-overlap-1280.png`及`desktop/extra-*-ops.png`。

### F14：深色危险文字按钮对比度不足

反馈历史删除、更多→设置→清空反馈等启用状态的危险文字按钮，合成前景`#ff6b63`与深色软底`#513631`仅3.92:1，字号约14px；这不是禁用态，也不是截图压缩造成的颜色变化。

- `src/styles/apple-controls.css:212–217`的`.danger-text`和`src/styles/apple-tokens.css:57,70–72`共同产生该组合。它与F05的选中朱砂问题同属深色主题配色族，但危险操作与当前选中必须保留独立语义和独立验收。
- 建议使用经过深色软底验证的危险前景，或降低软底透明度；同时保留危险操作与品牌朱砂的可区分性，不在业务页面写死替代色。
- 证据：`desktop/extra.json`、`desktop/extra-chromium-dark-feedback-history.png`、`desktop/extra-webkit-dark-feedback-archive.png`。

### F11：原生结果展示始终优先低分辨率缩略图

`apple-client/Sources/ShicaiAppleUI/GenerationPresentationMedia.swift:55`有thumbnailPath就优先选缩略图，无显示尺寸/DPR参数或升级原图流程。Web上传的缩略图最长边360px、质量0.72（`src/modules/appSupport.ts:1292,2038`）。

原生结果标准/演示图片高190pt（`ResultPresentationView.swift:415`），2×/3×屏仅高度就需380/570px，横图短边更少；单图还随卡片宽度扩大。源像素不足由源码链确认，具体视觉程度依图片而异，本次没有原生截图。

建议缩略图只做快速占位，按目标物理像素加载/解码原图并缓存；保留并发、取消、离屏释放和预算，不把所有列表一律改成原图。

### F12：原生原文模式忽略Dynamic Type

`apple-client/Sources/ShicaiAppleUI/ResultPresentationView.swift:189,292`使用固定14/18/24pt的`.system(size:)`，没有ScaledMetric；其他布局使用语义字号。系统大字体下原文模式不跟随，会造成同一产品阅读尺寸不一致。

建议保留密度档位，但使用语义等宽字体或[ScaledMetric](https://developer.apple.com/documentation/swiftui/scaledmetric)缩放，覆盖长中文、代码和最大辅助字号。本项是源码确认，仍需原生运行验收。

## 独立的精细化建议（不混算为功能缺陷）

1. **统一历史/学习页面外边距。** 1440px下侧栏边界x272，历史/学习标题x274，仅2px间距；生成/素材x294、知识x298。`apple-shell.css:3026`将公共padding覆盖为0。建议外层恢复公共gutter，列表内部独立处理行间距。
2. **移除知识首页与规范分叉的装饰色团。** `apple-knowledge.css:59`的径向渐变在正文hero右上形成紫色雾面。它不是文字滤镜故障，但与既定平面纸面规范不一致。
3. **PDF首次显示不要只给20%宽度。** 320px手机默认页面仅约58.8px宽；适宽入口在横滚工具行末端。建议默认适页/适宽并记住偏好，把入口放到稳定可见位置。
4. **压缩导入任务Sheet的空页头。** `importTasksSheet.tsx:23`没有传可见title，NativeSheet仍因关闭按钮保留约66px头部，下面又有主操作和列表标题。可合成一个紧凑页头。
5. **图表默认缩放区分总览与阅读。** 390px下时序图适配到30%，15px标签等效仅约4.5px；超宽流程图更小。当前缩放/全屏可用、SVG保持矢量，属于默认体验取舍。建议提供清晰的“适页/原始字号/全屏”路径，避免把总览当阅读尺寸。证据`root/sequence-390-light.png`及`root/metrics.json`。
6. **统一跨端操作色职责。** 原生AccentColor为红色，普通borderedProminent操作继承它；Web规范是墨蓝操作、朱砂身份、危险单独语义。应统一角色资源，不将“红色按钮”武断说成Apple禁止。
7. **原生正文材质再收敛。** ResultPresentationView多个正文布局使用regularMaterial，背后有动态背景；建议以稳定内容面承载长文，把玻璃集中在功能工具组。需要原生截图决定程度，不能宣称系统材质必然模糊字形。

## 验收链的盲区

- Web `native-visual-acceptance.spec.ts`主要是DOM/样式契约，没有自己的像素截图比较。已有结果区12张基线只覆盖结果区组合，不能覆盖设置、编辑器、全部状态。F01、F05、F07、F13、F14均说明“token合法/门禁通过”不等于实际视觉正确。
- 原生 `apple-client/UITests/Baselines`当前只有README，批准PNG为0，approval manifest不存在。`PixelBaseline.swift:29`在未强制基线时缺图直接返回；正式发布脚本会强制并失败，不能声称正式发布也绕过。
- 原生九页截图没有覆盖反馈与结果演示内部；演示测试只验元素存在。iPad紧凑测试注入size class，不等于实际缩窄分屏窗口。
- 本轮现有40项网页视觉验收/截图测试中38通过、2失败；两失败均是844×390导入页脚旧断言。实际两引擎滚动41px后页脚bottom389.5，按钮命中正常，点击取消可关闭。应将断言改为可滚动到达和可点击，不把这两项重复报为产品缺陷。证据`mobile/footer.json`。
- 原生待运行风险另有：演示卡片最小列宽320/440pt与窄容器的组合；反馈页HStack在最大辅助字号下是否挤压。没有运行证据，未计入12项确认问题。

## 前次已授权的阅读修复，本轮已完成

只修改 `src/styles/apple-reading-workspace.css` 与 `tests/e2e/material-detail.spec.ts`：专注选区摘要单行省略，操作按内容宽度同排，正文去掉45vh底部硬留白，短横屏使用现有间距与安全区token。

- 320×568长选区：正文可见高度约46px → 179.9px。
- 667×375长选区：约77px → 136.8px。
- 390×844：正文高465.7px；三个选区控件均为44px高。
- 新测试先在旧CSS下失败，再在最终CSS下通过；验证正文四边在视口内、可读高度、滚动后最后文字可见、触摸退出。原生选区拖拽仍需实体设备验证。
- Chromium/WebKit共4项针对性回归通过（长选区测试在各引擎内遍历三尺寸，另含既有批注保存回归）。
- 轻量TypeScript预编译、ESLint、UI/视觉/结构/性能护栏、SQL方言和diff检查通过。未提高预算、未新增依赖、未执行完整构建或部署。

## 覆盖、证据与限制

- 桌面：1440×900，Chromium/WebKit，1×/2×，深浅色；6个主页面共48组合，设置三页/素材库/详情/编辑共24二级组合，38次对比度扫描；另补查11个命令、工作流、反馈和运维状态×双引擎×深浅色共44次。
- 移动：WebKit触控320×568/DPR2浅色、390×844/DPR3深色、667×375/DPR2浅色、820×1180/DPR2深色；覆盖生成/更多/素材/添加/历史/学习/导入/PDF，补各尺寸反向主题设置及平板适宽。初轮76张截图，后续字体偏好/方向切换另列在移动分报告。
- 主任务补充：WebKit桌面与390px手机、深浅主题，历法首屏、五类Mermaid、真实尺寸图像查看器；阅读修复单独三尺寸测量。普通图像测试完整1600×1000源仍保留，未发现Web大图误取thumbnail；不能据此承诺任意用户图片放大都锐利。
- 公共搜索框/placeholder的检查未发现对比度问题；截图中非目标接口缺失的错误通知、个性化fixture缺资源导致的破图不列为产品缺陷。没有发现正文整体被CSS filter blur。
- 原生：审查43份Swift源码及资产/测试链，43个AppIcon尺寸和alpha检查通过。检查期间Xcode从未安装状态变为已安装并选中；最终 `xcrun simctl list devices available`因许可未确认退出69。没有接受协议、没有原生模拟器/真机截图，不能宣称原生像素验收完成。
- 不覆盖实体面板的系统缩放、色彩管理、真实iOS键盘/选区菜单、所有生产长数据/图片/视频组合。以上证据可定位当前缺陷，不能证明所有可能状态零遗漏。

持久证据目录位于仓库同级 `apple-ui-audit-2026-10-01/`，包含截图索引、原始截图、JSON测量、分报告及脚本。临时运行原址为 `/tmp/shicai-pixel-20261001-{desktop,mobile,native,root}`；应以持久目录为准。
