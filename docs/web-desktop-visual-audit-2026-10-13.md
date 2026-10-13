# 电脑 Web 视觉与可操作性验收（2026-10-13）

本轮按用户最终确认的电脑 Web 范围完成检查，基线为 main 的 `ebd91c9`。使用项目真实组件、Vite 开发服务器与隔离 API 样例，覆盖 Chromium 和桌面 WebKit 的浅色、深色展示。没有官方设计稿或 Apple 像素基准，因此结论是已检查状态中的具体缺陷得到修复，不代表 Apple 认证或所有内容、系统和浏览器绝对无误。iPhone 真机和生产部署不在本轮范围。

参考 [Apple 配色原则](https://developer.apple.com/design/human-interface-guidelines/color?changes=_5_2)、[布局原则](https://developer.apple.com/design/human-interface-guidelines/layout?changes=lat_3__1_2)、[可访问性原则](https://developer.apple.com/design/human-interface-guidelines/accessibility)，沿用公共语义色、系统控件和用户外观配置；必要控件的边界参考 [WCAG 非文本对比度](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)。

## 修复内容

- 应试分类选中计数取消重复柔和底色，沿用标签前景。修复深色 `232` 小字的 4.23:1 对比度，并验证默认、自选及极端颜色和增强对比度。
- 剪贴板选中标签、库锁图标、文件资源选中与悬停文字复用可读的 `--apple-link`，避免把按钮填充色直接当小字颜色。真实页面四个复验均通过；文字最低 5.100:1，锁图标 4.431:1。
- 高亮代码恢复主题自带背景，复用配色算法校准语法前景与特殊 token 背景的对比度，保留色相、语言懒加载、Worker 与纯文本回退。修复原灰底上关键字 4.05:1 的问题。
- 功能性强边界独立于装饰分隔线。普通输入和自定义字段下拉保留可辨识边界，默认、八个 RGB 极端色及两套预设的内外两侧 704 次采样最低 3.017:1。
- 标签规则勾选标签保留固有宽度与 44px 高度，修复窄栏中标签宽度为零、文字与空白区域无法点击的问题。实际标签两侧点击四次均正确切换，邻近输入值保持稳定。
- 文档导入标题栏复用公共布局，关闭按钮在右侧；补齐预览筛选名称、空状态与载入期间 PDF 工作区、缩放工具条以及已加载 PDF 页面的键盘访问。
- 代码、Markdown 表格、PDF 预览与流程图画布复用方向键滚动逻辑，软换行后的纵向浏览交给外层正文；嵌套按钮、编辑控件和组合键保留原行为。代码焦点环向内收，避免被圆角容器裁掉。
- 图片查看器补齐图片区名称与焦点。放大且焦点在图片区时四向键平移，`0` 重置；工具栏的左右方向键继续翻页。保留原有鼠标拖动、触摸滑动和关闭行为。
- 给开放能力的只读示例、语录启用开关、取色预览及主页面命名分组补齐语义。空分类不再声明没有节点的树。

## 验证结果

| 检查 | 结果 |
| --- | --- |
| 初始主页面检查 | 七模块，1024 / 1280 / 1920 宽度，两个引擎与两种主题，共 70 个状态 |
| 最终主页面复验 | 七模块 × 两主题 × 两引擎，共 28 个状态；0 整页横向溢出、0 页面异常、0 Axe 违规 |
| 设置复验 | 8 个场景、4 次标签点击；0 页面异常、0 Axe 违规 |
| 导入复验 | 空内容、已解析文档、已加载 PDF，共 9 个场景和 6 项交互；0 页面异常、0 Axe 违规 |
| 图片与代码复验 | 1024 / 1440 / 1920、浅深色、两个引擎，共 12 个状态；图片键盘平移、代码滚动与换行后正文滚动通过 |
| 富文本展示复验 | 12 个状态；宽表格、代码、流程图全屏/原始字号、正文图片、附件图片和空正文无违规；表格/画布方向键与退出全屏焦点恢复通过 |
| 持久浏览器回归 | 8 项通过：新增分类计数、代码/表格对比度与键盘检查，既有行号/换行和图片详情导航回归 |
| 相关单元测试 | 8 个文件、66 项通过，包括配色、存储恢复、视觉契约、代码与空分类 |
| 轻量预编译与静态检查 | TypeScript、改动文件 ESLint、视觉契约、性能守卫、原生 UI 契约通过 |
| CSS 原预算 | 19,037 / 19,061 声明；gzip 117,999 / 118,000 字节；未提高预算 |

最终主页面剩余的四条 Axe 待人工确认记录均来自学习列表装饰伪元素。实际文字与按钮 16 个采样最低 4.964:1，文字不与侧边装饰条重叠。查看器因叠层与图片背景产生的待确认文字，单独测量 36 个可见目标，按黑白背景合成的最低值为 11.617:1；缩略图编号另以照片可能为白色的情形校验。素材标题元信息 16 个采样最低 14.230:1。流程图 SVG 节点文字另按实际前景/填充采样 288 次，最低 14.230:1；原始 SVG 与叠层待确认记录仍保留。待确认结果保留在原始 JSON 中，没有删除后算作自动通过。

初始 32 项展示回归有 4 项失败：两项来自宽屏隐藏搜索按钮仍计入 DOM 总数，已改为统计真实可见的顶栏操作且阈值不变；另两项同一语录用例最终检查 390px 移动排序宽度，按本轮范围保留为未处理的移动端结果，未计入电脑端通过数量。语录样例补齐接口必需的 revision / clickCount；真实桌面语录四个独立复验通过。

## 复验入口与证据

执行最小预编译及已保存的浏览器回归，无需完整构建：

```sh
npx tsc -b --noEmit
node scripts/check-native-ui-contract.mjs
node scripts/check-performance-guardrails.mjs
node scripts/check-visual-acceptance.mjs
npx vitest run --dir src src/CodeBlock.test.tsx src/MarkdownDisplay.test.tsx src/appearancePalette.test.ts src/appearanceStorageRecovery.test.ts src/systemSettingsDialog.test.ts src/visualSystemContract.test.ts src/displayRegression.test.ts src/ui/CategoryOutline.test.tsx
E2E_DEV_SERVER=1 npx playwright test tests/e2e/native-visual-acceptance.spec.ts tests/e2e/material-detail.spec.ts --project=chromium --project=webkit --grep 'desktop code and tables|desktop category counts|Markdown code wraps|material detail closes from keyboard and overlay'
```

本机原始证据在仓库外的 `../web-full-visual-audit-2026-10-13/`：主页面 final-report.json、设置/导入 report.json、viewer-code-complete.json、submission-regression.json、detailed-display-submission.json、boundary-after.json、人工颜色复核和原始截图，以及 final 下的编译记录与源码 SHA-256。原始失败、测试工具问题及较早的复验记录均保留，避免混淆版本或把工具故障算作产品结果。截图只覆盖记录中的样例和视口，未做生产完整构建或发布。
