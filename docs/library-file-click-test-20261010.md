# 文件保存功能前端点击验收（2026-10-10）

本次按实际页面操作检查文件保存、完整文档目录、资源层级、查看、下载、失败恢复与原有素材入口。2026-10-07 完成主要检查，2026-10-10 完成最后真实后端复测、轻量预编译与验收收尾。发现的问题均已修复，并针对对应操作复测通过。

结果：独立 MySQL 8 + 真实 HTTP 服务下 **33/33 个复合点击案例通过**；跨浏览器与既有功能回归覆盖 **142 个不同的“案例 × 浏览器”组合，全部通过**；相关单元测试 **173/173 通过**。142 是分批及增量复测的去重覆盖，33 是复合案例数，均不是点击次数或一次完整全系统测试。未运行完整构建、未部署生产。

## 检查方式与覆盖

| 检查层 | 有效覆盖 | 验证方式 |
| --- | ---: | --- |
| 真实持久化与实际页面点击 | 33/33 | macOS Chromium；独立 MySQL 8 数据库、真实 Node HTTP 服务；原件和关联资源逐字节/SHA-256 校验 |
| 文件正常功能矩阵 | 14 场景 × 4 = 56 | Chromium、Chromium 移动模拟、WebKit、WebKit 移动模拟；原 13 场景 52 条及新增 PDF 导航 4 条 |
| 查看器恢复矩阵 | 8 场景 × 4 = 32 | 源码切换、读取重试、同路径等长替换、重复选择/片段、预览格式切换 |
| 上传与搜索异常矩阵 | 10 场景 × 4 = 40 | 上传取消、等待项、文件包重试、资源失败/部分成功、超限、队列清理、拖放、主文档切换、搜索 Esc |
| 原有素材/弹层功能回归 | 14 | 按行保存失败恢复、图文粘贴、库创建、随机生成/选择来源、详情关闭与命令搜索弹层 |
| 单元检查 | 173/173，15 个测试文件 | Markdown 展示/公式处理、完整目录、正文预算、下载与后端请求/恢复 |

业务 API 的跨浏览器场景采用受控夹具，便于稳定验证故障、权限预算和票据续期；WebKit 上传流由真实本地 HTTP 接收器读取并断言原始字节。它们与真实 MySQL 验证分别记录，不能互相替代。真实后端场景中仅故障恢复检查一次注入 503 或延迟，后续重试直接使用真实接口。

## 本轮修复

| 问题 | 修复后行为 | 证据 |
| --- | --- | --- |
| 关联 Markdown 源码按钮未作用于当前资源，其他主文件格式下缺少按钮 | 按当前查看的文件格式显示按钮，主文档和关联文档均可切换源码/阅读，返回主文档恢复阅读 | 查看器恢复两种主格式及返回动作 |
| 主正文/关联正文请求失败后，刷新详情未重新读取正文 | 用户明确刷新/重试触发读取；关联正文有局部重试按钮；自动续期保留阅读状态 | 503 修复前失败与修复后恢复 |
| 同 ID、同路径、同大小资源替换后仍显示旧内容 | SHA-256 参与内容身份，刷新更新正文、目录及预览；短期票据变更不会重建内容 | 纯 HEAD 修复前证据、夹具与真实后端替换 |
| 重复点击当前资源或本章片段会清空目录 | 当前资源重复选择保留完整目录，内部片段直接跳转 | 目录消失的修复前证据及四浏览器复测 |
| 添加资源失败信息被查看器遮挡，部分成功只提示保存数量 | 当前查看器显示具体失败与未完成数量，保留可重试队列；部分成功仍更新已保存资源 | 单项/部分失败、客户端超限与真实恢复 |
| 切换到 HTML/PDF 快照仍保留旧正文读取错误 | 真实内容身份变化时清除旧正文错误，同内容续期不静默清除失败 | 正文 503 → HTML 快照的四浏览器回归 |
| PDF 上一页后重新选择曾访问过的书签停在旧页 | 内部翻页与父级目标同步，2 → 1 → 书签 2 正确跳转，直接页码及边界正常 | 修复前失败、四浏览器及真实 PDF |
| 非空搜索框按 Esc 提前关闭整个素材库弹层 | 第一次 Esc 清空搜索并恢复列表，空值后 Esc 关闭弹层并恢复焦点 | 四浏览器文件搜索与既有弹层回归 |
| 中文/空格/#/?/% 编码图片地址被公式规范化改写 | 公式修复保护链接地址、代码及 HTML 属性，已保存图片按原目录解析加载 | 完整渲染链修复前单元失败与真实资源加载 |
| 未上传的图片渲染空 src，引发 React 警告 | 缺失地址显示占位，补充原目录资源后自动显示，不请求当前页面 | 单元检查及真实补充资源操作 |

附件错误提示保留在原工具栏行，限制其最小宽度，防止占用阅读区或撑开手机布局。失败、部分成功及超限的 12 项几何增量复测通过；正常 390px 布局实际检查通过。源码返回、同资源片段和 PDF 续期也另作增量复测；这些重复检查未重复计入 142。

## 真实 MySQL 验收逐项结果

| # | 复合点击案例 | 最终结果 | 证据报告 |
|---:|---|---|---|
| 1 | 真实登录与保留 6 个原文件、2 条旧文本 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 2 | 逐个点击下载 6 种原件并校验原始字节与 SHA-256 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 3 | Markdown 1–6 级完整目录、目录收起/展开、表格代码列表与结尾 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 4 | Markdown 原文/阅读切换完整保留内容 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 5 | 真实添加资源目录保留中文/空格/#/?/% 路径并加载图片 | 通过 | [verified-images-media/report.json](../test-results/library-real-click/verified-images-media/report.json) |
| 6 | 真实添加关联 Markdown，内部链接与 6 级锚点导航 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 7 | 关联资源下载字节/hash 与原文件独立 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 8 | 同路径等长替换已选资源即时显示新正文，刷新保持目录 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 9 | 关联资源一次 503 明确报错，点击重试重新真实读取 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 10 | PDF 两页真实文字层、书签切页、上一页/下一页禁用边界 | 通过 | [verified-final/report.json](../test-results/library-real-click/verified-final/report.json) |
| 11 | PDF 页码 0/负数/超页数/非数字/Enter/失焦归一 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 12 | PDF 缩放 50–300% 边界与适宽复位、单画布保留 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 13 | 图片实际解码、缩放上限/复位、双击与 Esc 关闭顶层 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 14 | HTML 完整目录/原布局/沙箱脚本隔离/目录锚点 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 15 | Word Office 不可用提示、真实原文目录/完整阅读副本及重试 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 16 | 未知 BIN 快照支持 HTML 查看且原始字节仍完整 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 17 | 真实文件上传/完成记录/清除记录保持文件可查看下载 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 18 | 拖放文件走真实上传通路 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 19 | 上传一次 503 显示错误、点击重试真实保存原始字节 | 通过 | [verified-fixtures/report.json](../test-results/library-real-click/verified-fixtures/report.json) |
| 20 | 上传取消明确提示、取消未提交、原队列重试成功 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 21 | 真实 ZIP 目录包空目录/中文全层级/多 Markdown 与原 ZIP 下载 | 通过 | [verified-extra/report.json](../test-results/library-real-click/verified-extra/report.json) |
| 22 | 搜索名称/路径、无结果、清空立即恢复全部文件 | 通过 | [verified-search-final/report.json](../test-results/library-real-click/verified-search-final/report.json) |
| 23 | 回收/恢复真实文件与空回收站提示，资源原件保持 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 24 | 移动取消不改变文件，确认移动仅改变目标库，移回恢复 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 25 | 保存文件进入既有解析为素材预览且关闭查看器 | 通过 | [verified/report.json](../test-results/library-real-click/verified/report.json) |
| 26 | 旧按行素材入口保持 2 条旧素材与真实随机生成结果 | 通过 | [report.json](../test-results/library-real-click/report.json) |
| 27 | 窄屏真实目录/资源/正文可见无页面横向溢出 | 通过 | [verified-final/report.json](../test-results/library-real-click/verified-final/report.json) |
| 28 | 初始所有文件原始 SHA-256/字节保留，旧文本未改变 | 通过 | [verified-final/report.json](../test-results/library-real-click/verified-final/report.json) |
| 29 | 真实音频保存/原件下载/播放定位与 10 分钟读取续期 | 通过 | [verified-images-media/report.json](../test-results/library-real-click/verified-images-media/report.json) |
| 30 | 真实视频保存/播放定位/暂停与刷新保持位置 | 通过 | [verified-extra/report.json](../test-results/library-real-click/verified-extra/report.json) |
| 31 | 真实 DOCX 九级完整目录/表格标题原行锚点与完整结尾 | 通过 | [verified-extra/report.json](../test-results/library-real-click/verified-extra/report.json) |
| 32 | 真实目录 Handle 选择/主文档切换取消/空目录与完整层级保存 | 通过 | [verified-extra/report.json](../test-results/library-real-click/verified-extra/report.json) |
| 33 | 缺失图片清晰占位无空 src，补充原目录后自动完整显示 | 通过 | [verified-images-media/report.json](../test-results/library-real-click/verified-images-media/report.json) |

## 轻量预编译与质量检查

2026-10-10 在最终工作区运行：TypeScript app 预编译、所改文件 ESLint、MySQL SQL 方言门禁、性能源码护栏、Native UI 契约、git diff --check 均通过。ESLint 无错误，有 1 条既有 warning（dialogA11y.ts 的原有 Map 类型，未在本轮改动行），未整理无关代码。代码文件保持原有结尾换行状态，新测试文件不追加末尾换行。

本地证据：正常矩阵在 test-results/library-click-final；查看器各阶段日志/trace 在 /tmp/library-viewer-*；PDF 在 /tmp/library-pdf-navigation-*；上传在 test-results/library-upload-recovery-fixed；最终错误布局在 test-results/library-error-layout-final；既有入口在 test-results/library-compatibility-click；真实逐项归并、截图、下载哈希和 trace 在 test-results/library-real-click/final-summary.md 与 final-summary.json。测试产物为 Git 忽略项，产品修复及可重复运行的 E2E/单元测试代码进入提交。

修复前的实际失败、环境抖动及夹具选择器/流读取差异均保留原始记录；最终结果按每项最后有效复测归并。所有真实检查的 pageerror 为 0。Console 中保留 Playwright 禁用 Service Worker、HTML 沙箱拒绝执行脚本的预期消息；Safari 移动媒体图标消息已在空白页原生 audio 控件复现，属于模拟环境能力差异。没有把这些记录统称为“控制台零错误”。

## 验收边界

- 本次涵盖文件保存及相关既有前端功能，不能证明所有平台、所有文件内容与未来故障均不存在问题。
- 真机 iOS/iPadOS、Tauri 原生入口、Quick Look 和生产环境部署未在本轮点击验收；WebKit/手机项目是浏览器与设备模拟。
- Office 转换器在真实测试中明确不可用：已验证 DOCX 原件、九级目录、表格标题、完整阅读副本及错误提示；实际 Office 字体/复杂版式转换须在目标环境验收。需要与本地软件一致的版式仍采用 PDF/HTML 查看快照。
- 目录遍历使用浏览器 FileSystemDirectoryHandle；系统原生选择器由自动化提供句柄，未验收操作系统授权对话框。
- 10 分钟续期通过浏览器时钟推进检查状态保持，不代表经过数月的实际存储或磁盘灾难恢复测试。
- 已清理本任务自建后端、Vite、MySQL 容器与临时目录；业务数据和用户原有服务未触碰。真实报告与 trace 已扫描并移除测试密码，原件校验与测试证据保留。
