# 桌面 Apple UI 视觉审查（2026-10-01）

基于 main a71f84b。只读审查，未修改仓库。使用 Vite 开发服务 47221 与既有 native-visual-acceptance fixture；未访问生产。桌面1440×900，Chromium/WebKit，各1×/2×，浅/深主题。

## 确认缺陷

### D1 · P2 · 通用分段控件的选中滑块没有渲染

- 复现：学习页面切换“今天/练习/进展/方法”，然后移开鼠标；知识库、应试、设置、素材详情同类控件均可见。浅深主题与双引擎一致。
- 测量：学习选中按钮101px宽，thumb实宽1px；设置主题模式选中按钮380px宽，thumb实宽1px；computed transform均为none，选中按钮背景透明。
- 源码：`src/ui/NativeSegmentedControl.tsx:96` 将width写为`101px`，`src/styles/apple-primitives.css:540`传给scaleX（要求无单位数），整条transform失效；551清空选中按钮背景，导致失去明确的选中块。
- 建议：用真实width与translateX描述几何，避免1px底片拉伸阴影/圆角；补选中块几何断言和窗口缩放更新，控件级一次修复全部消费者。
- 证据：`focused.json`；`focus-chromium-light-segment.png`、`focus-webkit-dark-segment.png`；`detail-light-settings.png`。

### D2 · P2 · 深色选中朱砂文字及徽标未达到普通文字对比度

- 复现：切到深色主题，查看任何模块左侧当前入口；素材“当前”徽标和应试当前分类/计数同样受到影响。
- axe实测：侧栏15px当前模块文字 #e8705f / #49312b 为3.93:1；素材当前徽标3.92；素材当前分类4.44；应试分类计数3.05。均低于普通文本4.5:1，不是disabled。
- 源码：`src/styles/apple-tokens.css:54-55`；使用端 `src/styles/apple-shell.css:1285-1288`、`src/styles/apple-identity.css:333-339`、`src/styles/apple-exam.css:158-175`。软底在选中卡片/徽标嵌套叠加后对比度进一步下降。
- 建议：分别提供深色selected前景与selected背景，验证实际叠加底色；嵌套徽标避免再次叠加同色半透明底。
- 证据：`details.json` violations；`detail-dark-materials.png`、`detail-dark-exam.png`。

### D3 · P2 · 深色文字链接错误使用按钮填充色，文字发暗

- 复现：深色→AI知识库首页→核心条目的“查看知识”；深色→应试知识库→证据卡DOI链接。
- axe实测：#3573b0文字 / #26231f纸面仅3.15:1；知识链接13px，应试DOI10px，均低于4.5:1。
- 源码：`src/styles/apple-knowledge.css:202`、`src/styles/apple-exam.css:705`使用`--apple-accent`；token `src/styles/apple-tokens.css:182`映射填充primary，而已有`--apple-link`在187映射`--semantic-action-on-soft`。
- 建议：文字链接统一使用现成--apple-link（并审查hover），保留按钮填充primary。不要为个别页面加固定亮蓝。
- 证据：`details.json` violations；`detail-dark-knowledge.png`、`detail-dark-exam.png`。

### D4 · P2 · 中文说明/正文误用10px micro档，1×屏幕细小难辨

- 复现：顶栏语录元信息、计时器/点击计数标签、最近打开说明；应试证据卡说明段落/局限/书目信息。
- computedStyle实际均10px，双引擎、1×/2×一致；不是整体filter blur。应试中文说明的行高仅15.5px。项目规范明确11px下限，token注释也限定micro仅用于数字/全大写标签。
- 源码：`src/styles/apple-exam.css:666-670`（中文正文最直接）；`src/styles/apple-shell.css:279`、`:862`；`src/styles/apple-timer.css:46`；`src/styles/apple-action-counter.css:62`；micro定义和用途注释`src/styles/apple-tokens.css:265-269`。
- 建议：中文说明至少caption-2，连续阅读正文用caption/subheadline；保留数字计量标签的micro，不全局粗暴扩大所有角标。
- 证据：`metrics.json` smallText；`webkit-1x-light-exam.png`、`chromium-1x-light-generator.png`。

### D5 · P2 · 素材编辑器局部布局样式缺失，标签粘连、上传区与页脚贴边

- 复现：素材库→打开任一文字素材→详情→编辑。双引擎、深浅主题均复现。
- 测量：`.material-editor-options`为block、gap normal，显示“参与随机权重”连排；`.image-drop-zone`和`.image-drop-copy`为block、padding0/gap normal，“添加图片拖拽图片…”挤在同一行；footer padding0，保存按钮与右边框相贴、提示与左边框相贴。数字统计em同时保持浏览器默认斜体。
- 源码：`src/modules/complexMaterialEditorDialog.tsx:161`、`:385`、`:415`；上传布局仅定义在`src/styles/apple-dialogs.css:1703-1742`的`.material-library-dialog`后代，编辑器通过portal成为独立弹窗，吃不到这些规则；options无布局声明；footer共享规则`:312-322`只有flex/gap没有padding。
- 建议：抽出通用上传区布局供新增/编辑复用；给options明确网格与字段间距、页脚统一inset；避免为两个界面复制整套规则。
- 证据：`focused.json` editor；`focus-chromium-light-editor.png`、`focus-webkit-dark-editor.png`。

## 确认存在、但属于视觉一致性优化

### D6 · P3 · 历史/学习标题贴侧栏，页面内边距不一致

- 1440px桌面，侧栏边界x=272；生成/素材h1 x=294，知识x=298；历史/学习h1 x=274（仅2px间隔），卡片/工具条也贴住模块左右边缘。
- 源码`src/styles/apple-shell.css:3026-3029`把公共workspace-module-page的12px 20px 20px padding覆盖为0。公共规则在2273-2281。
- 建议：历史/学习外层恢复公共页面gutter，由列表自行管理内部row padding；保留应试文档式工作区的刻意结构差异。
- 证据`details.json` headings；`detail-light-history.png`、`detail-light-memory.png`对照`chromium-1x-light-generator.png`。

### D7 · P3 · 知识首页保留装饰径向渐变，与现行材质规范不一致

- `src/styles/apple-knowledge.css:54-60`在正文hero上增加紫色径向渐变；截图右上角可见雾状色团。不是文字滤镜模糊，但会强化用户“灰/糊”的主观感受。项目治理禁止非用户全屏背景的装饰渐变。
- 建议：按现有平面纸面token归一；不把它描述成性能故障或P1。
- 证据`chromium-1x-light-knowledge.png`。

## 验证与边界

- 首屏矩阵：6页面×2引擎×2 DPR×2主题=48次截图/几何采样（生成、素材库、历史、学习、AI知识、应试）。无横向文档溢出、无页面JS错误，未发现正文整体filter blur。
- 二级界面：设置基础/高级/个性化、素材库弹窗/详情/编辑×2引擎×2主题=24次2×截图及axe color-contrast扫描，全部无自动对比度违规；布局问题仍需视觉/几何检查。
- 主页面另作14次axe扫描：浅色7界面无违规；深色6主页面存在D2/D3，设置基础无违规。
- 公共搜索输入：15px，浅色placeholder #6b6459 / #fffefc；深色 #a9a196 / #302c27；axe通过。不能把全部辅助文字或placeholder泛称为低对比。
- 历法、全屏图片/PDF/图表、导入交由主任务/其他agent检查；当前未覆盖大量真实图片、视频、超长业务数据与实体显示器。
- fixture背景thumbnail没有资源路由，所以设置个性化截图有损坏图片占位；这是fixture限制，不作真实缺陷。fixture关系数字亦非生产数据，不作缺陷。
- 细节probe第一次详情入口定位错误，未执行的两项已在surfaces probe用正确选择器补齐。`details.json`两条error仅为probe定位失败，非产品问题。

可浏览索引`index.html`，重点联系表`contact-priority.png`，所有截图/脚本/JSON均保存在本目录。请以原图判断清晰度，联系表仅用于定位。

## 补充审查：命令、工作流、反馈与运维

按主任务要求补查11状态×双引擎×深浅主题=44次1×截图/几何/对比度扫描，全部流程正常打开；未访问生产。状态：命令面板、工作流选择/抽签详情、设置高级下部/服务器运维、反馈训练/历史/更多/机制/设置/归档。脚本`extra.mjs`、数据`extra.json`、截图`extra-{engine}-{theme}-{state}.png`。

### D8 · P2 · 运维工具条从收缩容器向左溢出，覆盖标题

- 复现：桌面设置→高级→右侧“运维与恢复”滚动到“服务器运维”。1440×900、1280×900均复现，双引擎深浅主题截图一致。
- 测量：1440下标题区x=890..938.719；button-row盒x=948.719..1254，实际刷新按钮却绘制在x=878..912，“刷新治理”在x=920..1012；与标题区分别重叠748、636.44平方CSS像素。不是阴影错觉；操作区收缩但5个按钮不换行，justify-content:flex-end使内容向左溢出。
- 源码：`src/modules/opsPanel.tsx:834-857`；`src/styles/apple-shell.css:3396-3401`；公共flex/min-width规则`src/styles/apple-panels.css:1514-1523`。
- 建议：该窄列的标题与动作分行；工具行按空间折行或收纳次要动作，不能只让标题继续缩窄。
- 同面板的附加P3：`.ops-grid`仅设grid-template-columns但computed display:block，实际卡片全为单列且gap不生效（`apple-shell.css:3404-3406`）；状态em保留italic（3424缺font-style），中文“剩余/已用”倾斜。按组件布局一起校正即可。
- 证据：`ops-geometry.json`；`ops-overlap-1440.png`、`ops-overlap-1280.png`；双引擎原图`extra-*-ops.png`。

### D9 · P2 · 深色危险文字按钮的前景/软底组合仍低对比

- 复现：反馈→“卡住”保存一条fixture记录→历史→删除；或更多→设置→数据管理→清空反馈。按钮enabled。
- axe双引擎实测：#ff6b63 / #513631 =3.92:1，14px文字，低于4.5:1。危险含义保留，但字色本身偏暗。
- 源码：`src/styles/apple-controls.css:212-217`公共danger-text组合；`src/styles/apple-tokens.css:57,70-72`危险前景和半透明背景。与D2是同类主题配色问题，但应分别验证selected与danger，不共用语义token。
- 建议：提供经过深色软底验证的danger前景或调低背景透明度，保留危险与朱砂身份两种语义。
- 证据：`extra.json`中的feedback-history/feedback-archive violations；`extra-chromium-dark-feedback-history.png`、`extra-webkit-dark-feedback-archive.png`。

### 对既有发现的新增影响范围（不重复计数）

- D1：反馈顶部导航同样失去选中块。
- D2：命令面板当前“快速生成”3.93:1，截图`extra-chromium-dark-command.png`。
- D3：反馈历史右侧“进行中”状态 #3573b0 / #313a42 =2.33:1（`apple-feedback.css:524-531`）；更多页当前“机制/设置”入口 #3573b0 / #302c27 =2.79:1（352-354）。都用semantic-action-primary文字，修复应覆盖状态/导航，不只a标签。
- D4：反馈历史左侧中文“进行中”10px（`apple-feedback.css:836-843`），应改caption-2；步骤数字1–6属于合法micro用途，不算问题。

命令/工作流首屏及抽签详情没有发现新增裁切、斜体或10px中文问题；反馈主区域亦没有新增横向溢出/文字裁切。归档表单可达，未执行导出/清空等破坏操作。Web设置没有本机端同步连接编辑器入口，本轮只验证已能打开的浏览器表单；不冒充完成原生端同步表单验收。
