# 本系统浏览器扩展

使用桌面 Chrome / Edge 的全局组合键推进已连接的结果预览。浏览器保持运行、预览页面保持打开时，即使在另一屏操作其他应用，也无需切回浏览器。扩展与网页在本机浏览器内通信，不上传按键、预览正文或登录凭据，不需要本机助手、系统辅助功能权限、配对服务器或额外端口。

## 安装与使用

1. 点击本系统右上角“下载安装浏览器扩展”（窄屏位于“更多操作”），下载 ZIP 并解压。
2. 在浏览器地址栏打开 `chrome://extensions`；Edge 使用 `edge://extensions`。开启开发者模式，点击“加载已解压的扩展程序”，选择包含 `manifest.json` 的文件夹。保留该文件夹，不要加载后删除。
3. 在本系统打开结果全屏预览，再点击浏览器工具栏中的“本系统预览控制”扩展，选择“连接当前预览”。默认暂停，需要明确启用控制。
4. 打开 `chrome://extensions/shortcuts`（Edge 使用 `edge://extensions/shortcuts`），确认三个命令有快捷键且作用范围为“全局”。扩展弹窗可查看实际绑定；冲突时通过浏览器设置修改。
5. 切换到右屏应用，使用下列组合键控制左屏。

| 操作 | Windows / Linux | macOS |
| --- | --- | --- |
| 推进下一条 | Ctrl+Shift+1 | ⌘⇧1 |
| 撤销最近一次标记 | Ctrl+Shift+2 | ⌘⇧2 |
| 暂停 / 继续 | Ctrl+Shift+0 | ⌘⇧0 |

普通数字单键不被扩展全局拦截。网页获得焦点时原有单键 1 推进仍保留。浏览器或系统保留的快捷键可能优先占用，无法由扩展强行覆盖。ChromeOS 不支持全局命令；Safari、手机浏览器不属于此扩展支持范围。

当前交付可加载的 ZIP，未发布至 Chrome Web Store / Edge Add-ons。网页不能自行把扩展安装进浏览器；公开分发到商店需要维护者另外提交审核。不需要管理员预填某个客户域名。

## 连接边界

- 只有用户点击扩展操作后授予当前标签页 `activeTab` 访问，扩展使用 `scripting` 在该页注入桥接；不申请所有网站访问、浏览历史、剪贴板或原生通信权限。
- 同一浏览器配置一次只连接一个预览，绑定包含标签页、文档和预览身份。连接其他预览时先停止旧连接，不自动寻找、激活或切换到其他标签页。
- 关闭、刷新、导航或更换结果后旧连接失效，请在新预览重新连接。状态只保存在浏览器会话内存中，浏览器重启后重新连接。
- 使用明确的请求 ID、期限、结果回执及当前预览校验；暂停拒绝推进，重复请求不会重复标记，失败不会自动重放按键。
- 扩展仅传输推进、撤销、暂停、连接命令和已标记数量，不读取或发送正文。页面与内容脚本检查同窗口、同来源及协议字段。
- Manifest 声明全局命令，不代表系统一定成功分配所有建议快捷键。弹窗显示实际快捷键；作用范围和系统冲突需在浏览器快捷键页确认。浏览器退出后不工作。

## 源码、打包和服务器下载

扩展源码位于 `browser-extension/preview-control`。Manifest V3 service worker 接收 commands 事件，内容脚本桥接当前网页的 `previewExtensionBridge`；此控制链路不经过线上 Node 服务。

```sh
npm run test:preview-extension
npm run build:preview-extension
```

打包生成 `build/preview-extension` 下的 ZIP 与可加载目录。网站下载接口 `/api/preview-extension/download` 复用现有 `load_app_data` 访问权限，从固定源码白名单构建 ZIP，不包含测试、开发缓存或凭据。Docker 运行镜像复制该扩展目录，因此服务更新后即可提供与网页对应的包，不再要求单独上传 Mac 安装包或配置 KEYBOARD_HELPER 环境变量。

日常验证使用 TypeScript 无输出预编译、定向 Node/Vitest 测试和独立扩展浏览器回归，避免运行耗时的完整构建。正式部署仍遵守 DEPLOYMENT.md 的生产预检流程。自动化测试可验证真实扩展消息链路，不能替代操作系统级全局快捷键的现场验证。

## 旧方案清理

旧 macOS 键盘助手源码、打包脚本及本次工作区生成的开发包已移除；旧配对/SSE/命令转发接口、原生助手下载路由和专用安装界面一并移除。通用预览标记、撤销、逐项更新与滚动能力保留。已有剪贴板助手与其他客户端不受影响。

本次工作未安装过原生键盘助手；如果曾自行复制到“应用程序”并运行，请退出并删除自己安装的该应用。不要误删既有剪贴板助手。

## 官方依据

- [Chrome Commands API](https://developer.chrome.com/docs/extensions/reference/api/commands)：全局范围、默认 Ctrl+Shift+数字、Mac 映射、冲突及 ChromeOS 限制。
- [Chrome 内容脚本](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)：隔离环境、activeTab 注入与消息桥接。