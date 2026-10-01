# 移动 Web / 平板像素与精细展示复核

日期：2026-10-01。基线 main a71f84b；只读检查，没有改动仓库代码。所有截图、探针与数据保存在本目录。下列证据来自隔离 API fixture，不代表生产真实数据。

## 已确认问题

### 1. P2：781–1120px 平板宽度下，PDF 全屏保留两条空网格轨道

复现：820×1180，打开素材 → 导入任务 → 新建导入 → 选择 PDF → 全屏编辑。浅色、深色均复现。

- 320×600pt PDF：整个弹窗高1180px，工作台仅649.734px，下方530.266px空白；`grid-template-rows` 为 `649.734375px 530.265625px 0px`。
- 常规612×792pt PDF：工作台557.469px，下方622.531px空白。
- 切换“适宽”后工作台760px，下方仍空420px；PDF可滚动画布只有408px高。
- 这不是PDF纵横比留白：空白属于 `.document-import-body` 的无内容网格轨道，连工作台底部工具条都提前结束。

源码：`src/styles/apple-document-import.css:39–43` 全屏仅重置areas/columns，未重置rows；`:1444–1452` ≤1120px单列布局仍生成三行；`:1482–1496` 只有≤780px手机或短横屏补了单行，平板缺失。

建议：统一在全屏主体规则重置 `grid-template-rows: minmax(0, 1fr)`，不要只给手机断点补丁。按实际可用尺寸保留画布。

证据：`ipad-pdf-default.png`、`ipad-a4-pdf-default.png`、`ipad-a4-pdf-fit.png`、`followup.json`、`followup-a4.json`。

### 2. P2：高DPI适宽PDF预览没有随显示尺寸提高渲染分辨率

复现：820×1180 / DPR2，导入612×792pt测试PDF，进入全屏后点击“适宽”。

- `img.naturalWidth/Height = 949×1228`。
- 显示尺寸 `794×1027.421875 CSS px`；DPR2需要约`1588×2055`物理像素。
- 实际采样仅约目标的60%；适宽前后natural尺寸不变，浏览器放大已有位图，细字边缘会变软。
- 默认20%时图片没有被放大，不能把默认20%的小字与此处上采样混为一谈。

源码：`src/DocumentImportDialog.tsx:199` 默认渲染倍率1.55；`:3674–3686` 基于该倍率一次绘制并编码WebP；`:2996–2997` 适宽只调整viewScale；`src/DocumentImportPdfSourcePane.tsx:81,132–140` 仅按容器百分比缩放既有img。

建议：按当前显示宽度×DPR，结合像素预算惰性重渲染可见页，拖动缩放时先低清、稳定后替换清晰预览；保留已有用户配置与内存上限。不要因此断言所有PDF导出有缺陷，当前证据针对预览显示。

证据：`ipad-a4-pdf-fit.png`、`followup-a4.json`；612×792pt文件由 `pdf-a4.mjs` 生成。

### 3. P2：触屏平板的PDF全屏工具仍存在28px有效点击区

复现：820×1180触控模式，PDF全屏，缩放预设与移除来源。

- 缩放预设按钮高28px，无 `::before` 扩大，`elementFromPoint`沿按钮中心纵线连续命中28px。
- 移除来源按钮28×28px，确有`::before { inset:-5px }`，但实际有效高度38px，仍小于项目44px触控目标。
- 手机320px对应按钮已44px，这是一处平板遗漏，不能按按钮box把所有34px图标都误报；普通34px图标往往已有44px伪元素补偿。

源码：`src/styles/apple-document-import.css:818–822`来源关闭28px；`:868–872`缩放预设28px；`:1482,1547–1553`44px覆盖只在手机/短横屏断点；`src/styles/apple-controls.css:71–74`伪元素固定扩展5px。

建议：按`pointer:coarse`覆盖触控目标，布局断点仍独立负责密度；确保移除与相邻来源按钮点击区不相互重叠。

证据：`ipad-pdf-default.png`、`followup.json`中的`hits`（实际命中数据，含伪元素），`ipad-dark-pdf-fullscreen.png`。

### 4. P3：复杂素材编辑器中文字数摘要仍使用合成斜体

复现：素材库 → 进入任意素材库 → 添加素材 → 复杂素材。“0 行 / 0 字符”中的中文字呈斜体，视觉笔画与同排“文本内容”不一致。

源码：`src/modules/materialComposerPanel.tsx:184–186`使用em；`src/styles/apple-panels.css:1603–1607`未覆盖font-style。项目规范明确中文不合成斜体。

建议：在这类元信息组件或现有排版规则中统一`font-style:normal`，保留em语义即可。

证据：`small-light-complex.png`。

### 5. 共享问题补证：SegmentedControl选中滑块退化为1px细线

桌面审查已独立确认，主报告应合并，勿重复计数。手机设置“基础/个性化/高级”和“跟随系统/浅色/深色”同样只见左侧细线，选中项缺少可识别背景。

源码：`src/ui/NativeSegmentedControl.tsx`将`--segment-thumb-width`写为带px值，`src/styles/apple-primitives.css:541`用于仅接受数值的`scaleX()`，使transform无效。thumb本身width仅1px，active背景又被has-thumb清空。

证据：`small-dark-settings.png`、`ipad-light-settings.png`，补充DOM数据 `segmented.json`。

### 6. 共享问题补证：10px微型中文副标签

桌面审查已覆盖，主报告合并即可。语录的“默认语录库/今日语录”、iPad最近打开副标实际10px，低于项目11px下限。

源码：`src/styles/apple-tokens.css:269` micro最小0.625rem。证据：`report.json`中smallText；`small-light-generator.png`、`ipad-dark-history.png`。

## 精细化建议，单独列为设计优化

1. PDF默认倍率20%直接按容器宽度计算，在320px手机只有58.797px页宽，正文几乎只能当缩略图；“适宽”位于横向工具行最右边，用户需横滚发现。对应`DocumentImportDialog.tsx:211`、`DocumentImportPdfSourcePane.tsx:81,132`。这是当前明确的默认设计，不是容器错误。建议首次打开按可见区域适页/适宽，保留用户上次偏好；把适宽设为稳定可见入口。证据`small-pdf-default.png`对照`small-pdf-fit.png`。
2. 导入任务Sheet没有可见标题，顶部约66px只放关闭按钮，“新建导入”和列表标题又另占两行。`src/modules/importTasksSheet.tsx:23–27`仅传label、没有title；`src/ui/NativeSheet.tsx:79–87`仍因onClose生成header。可以把“导入任务”和“新建导入”纳入一个紧凑页头，减少空白层级。证据`small-light-import-tasks.png`、`small-import-steady.png`。此为密度建议，非不可操作缺陷。

## 已排除的误报：844×390导入页脚初始超出可视区

父任务视觉测试的旧断言要求footer静态bottom始终在panel内，但当前设计已允许外层弹窗滚动。

- WebKit、Chromium初始footer y365.5 / bottom430.5，面板390px。
- 面板`overflow:auto`；正常滚41px后footer bottom389.5，按钮中心均可命中。
- 两引擎都实际点击“取消”成功关闭弹窗，没有force click。

因此不把该测试失败列为产品新缺陷。应把契约改为保留正文空间、页脚可滚动到达和可点击。

证据：`footer.json`、`footer.log`、`webkit-footer-initial.png`、`webkit-footer-scrolled.png`、对应chromium截图。

## 覆盖与边界

- WebKit触控：320×568 DPR2浅色、390×844 DPR3深色、667×375 DPR2浅色、820×1180 DPR2深色。
- 以上每档实际走过生成、更多、素材库、素材库内容、按行添加、复杂素材、历史、学习、导入任务、空文档导入、PDF加载、PDF全屏。
- 补充设置基础/个性化/高级：320深色、390浅色、667横屏深色、820平板浅色。
- PDF增加820浅色常规纸张适宽与320适宽尺寸测量；点击命中计入伪元素。
- 844×390导入footer以WebKit/Chromium双引擎实际滚动/关闭验证。
- 本轮没有重新检查父任务正修的长选区阅读问题，没有运行全构建，没有接触生产数据。
- 浏览器移动模拟不能代替实体iOS键盘、安全区、系统字号、原生SwiftUI与真实显示面板验收。

## 补充：真实产品偏好与旋转保持（2026-10-01）

按父任务追加要求，补查手机390×844↔844×390、平板820×1180↔1180×820，同一个打开中的界面横竖切换再切回，不通过重载隐藏状态问题。

- 未发现产品提供全局UI字号或全局UI密度选择器；`--apple-type-adjustment`只是token，不能把手工修改它当作用户偏好验收。
- 使用实际存在的“阅读字号=大”“阅读行距=舒展”，在生成检查器高级页通过真实select选择；结果密度采用持久化偏好“演示”。这些偏好分别控制阅读内容/结果，并不放大全部系统菜单。
- 手机检查器、移动更多Sheet、系统设置高级页、已填入长标题与198字正文的复杂素材编辑器，在打开时旋转并切回。
- 平板检查器、系统设置高级页、同样已填入内容的复杂素材编辑器，在跨越桌面布局断点时旋转并切回。
- 记录的13个界面状态均`documentElement.scrollWidth === innerWidth`；输入值在切换后保留，关闭检查器/设置/素材库入口均通过正常点击完成；手机更多Sheet旋转后“设置”入口正常进入。
- 本补充未确认新的、独立于前文已报问题的裁切或重叠缺陷。页面内容超过短横屏高度时仍需正常滚动，不把首屏未展示全部内容当成裁切。
- 这不是实体iOS动态字体或真实键盘验收；只验证了产品公开偏好和浏览器视口旋转。未对DOM注入字号、缩放或额外CSS。

证据：`rotation.json`、`rotation.mjs`，`phone-large-reader-preference*.png`、`phone-rotated-*.png`、`ipad-large-reader-preference*.png`、`ipad-rotated-*.png`。初次探针因label精确匹配包含option文本而留下的`*-rotation-error.png`是定位器问题，已改为正常label匹配后全流程完成，不作为产品证据。
