# 本系统预览控制

Chrome / Edge 桌面版的 Manifest V3 扩展。连接一个明确选定的全屏预览后，在右屏其他应用中按全局组合键，即可推进左屏预览；不需要切换焦点，也不需要安装本机助手。

## 安装与使用

1. 从本系统右上角「下载安装浏览器扩展」入口下载 ZIP（全屏预览内的「浏览器扩展」也可下载），解压到一个固定文件夹。
2. Chrome 打开 `chrome://extensions`，Edge 打开 `edge://extensions`；开启「开发者模式」，选择「加载已解压的扩展程序」，选中包含 `manifest.json` 的目录。
3. 保持本系统全屏预览打开，在这个标签页点击工具栏扩展图标，再点击「一键连接并启用」，无需第二次确认。出现 `ON` 后即可继续操作右屏其他应用。
4. 首次使用在扩展面板点击「修改」，确认真实按键绑定，并将作用范围设为「全局」。浏览器必须保持运行。
5. 更新已有解压扩展时，将新版文件替换到原安装目录，再在扩展管理页点击「重新加载」，刷新网站页面后重新打开预览并连接，清除旧版注入脚本。使用相同目录以保留扩展身份及用户的快捷键配置；网站升级不会自动更新本机解压扩展。

| 操作 | Windows / Linux 默认 | macOS 默认 |
| --- | --- | --- |
| 推进一条 | `Ctrl+Shift+1` | `Command+Shift+1` |
| 撤销上一操作 | `Ctrl+Shift+2` | `Command+Shift+2` |
| 暂停 / 继续 | `Ctrl+Shift+0` | `Command+Shift+0` |

需要两键推进时，可在浏览器快捷键设置中将「推进已连接的预览」改成 `Control+Z`，macOS 显示为 `⌃Z`（不是 `⌘Z`），范围仍选「全局」。该组合会占用其他应用相同的快捷键；暂停或断开只停止业务操作，释放组合键需取消绑定或停用扩展。只按 `Command+Shift` 等修饰键不构成有效命令。

Chrome 限制扩展预设的全局快捷键为 `Ctrl+Shift+数字`，也不提供修改绑定的扩展 API，所以安装包保留上表的合法初始值，用户首次在浏览器设置中自选按键，升级不强改已有绑定。

扩展面板使用 `chrome.commands.getAll()` 显示浏览器实际绑定；空绑定会提示「未绑定」，系统保留键与其他扩展冲突需要用户在快捷键管理页更换。API 不报告当前是否被用户设为「全局」，因此面板不会把已绑定等同于已经获得跨应用控制能力。

浏览器扩展不支持普通数字单键作为全局命令，也不能在浏览器完全退出后工作。ChromeOS 不提供这里使用的全局扩展命令；本扩展面向支持全局命令的 Chrome / Edge 桌面版。扩展不会捕获普通数字输入、绕过系统快捷键冲突或接管键盘设备。最低 Chromium 版本为 110。

加载已解压扩展用于当前发布方式，并不表示已经发布 Chrome Web Store / Edge Add-ons。正式商店安装需要维护者另行完成审核与发布；不要把 ZIP 当成已签署的商店安装包。

## 权限与生命周期

只请求 `activeTab`、`scripting`、`storage`，没有固定域名、所有网站权限、后台服务器轮询、原生消息通道或本地监听服务。

- 只有用户在工具栏打开扩展并点击连接时，才向当前标签页的顶层文档注入桥接脚本。页面必须实际挂载本系统全屏预览并完成握手。
- 单次只连接一个 `tabId + documentId + previewId + bridgeId`。切换目标前先断开旧目标；命令不自动查找其他标签页、不激活窗口、不改变当前焦点。
- 目标与进度存储在 `chrome.storage.session`，扩展 worker 正常休眠重启后可以继续使用。浏览器退出后记录消失，下次须重新连接；尚未确认的在途命令不会重放。
- 页面关闭、导航、更换预览、主动断开或响应超时都会撤销绑定。前进 / 后退恢复页面后也须显式重新连接。
- 快捷键操作串行发送，等待队列最多 8 条，原始有效期为 2.5 秒；过期操作直接丢弃，暂停优先取消等待按键。没有自动重试或离线补发。
- 不读取预览正文、素材、账号或密码，不向服务器上传按键。面板只显示已连接站点与已标记 / 总数量。
- 退出全屏 / 断开后快捷键仍属于浏览器注册的组合命令，但不会再控制任何预览；可以在浏览器扩展页停用扩展或取消绑定。

## 网页协议 v1

桥接通信只使用当前顶层文档的 `window.postMessage`，发送到 `window.location.origin`，接收端验证相同 `event.source` 和 `event.origin`。`bridgeId` 在每个注入的文档中随机生成；它用于隔离预览身份，并非账号凭据。网页自身可访问同一窗口消息，因此这里不提供跨来源身份认证或账号授权能力。

请求：

```js
{
  channel: 'shicai.preview-control.v1', source: 'extension', kind: 'request',
  requestId, bridgeId, action, previewId, expiresAt
}
```

`action` 为 `status | connect | next | undo | pause | resume | disconnect`。`status` 可以省略 `previewId`，其他操作必须带握手得到的 ID。`expiresAt` 是 Unix 毫秒整数，未来有效期不能超过 3 秒。

回执使用相同 channel / requestId / bridgeId，`source:'page'`、`kind:'response'`，附 `ok`、可选 `error` 和 `state:{previewId,connected,paused,markedCount,totalCount}`。网页主动发送 `kind:'state'` 或 `kind:'closed'`，均附 bridgeId / previewId / state。扩展再通过 Chrome 内部消息校验发送者 tab / document / frame 身份。

协议的 connect 仍先建立暂停会话，兼容旧网页和旧扩展；新版扩展在用户点击「一键连接并启用」后自动发送 resume，只有收到有效回执才显示启用成功。打开扩展面板本身不会自动连接或启用。`complete` 和 `nothing_to_undo` 是正常语义提示；身份错误、关闭、超时等会断开并清空队列。

## 维护与验证

```sh
node --test browser-extension/preview-control/*.test.mjs
node --check browser-extension/preview-control/service-worker.js
node --check browser-extension/preview-control/content-script.js
node --check browser-extension/preview-control/popup.js
npm run build:preview-extension
```

测试覆盖权限清单、一键连接及启用失败保护、单目标绑定、worker 会话恢复、在途失效、串行操作、暂停清队列、超时不重试、页面状态更新、导航、来源隔离、过期请求和 BFCache 重新连接。打包只包含 manifest、service worker、controller、content script 与 popup 三个文件，不包含测试、文档或敏感配置。

真实系统全局快捷键是否被操作系统 / 浏览器占用，仍需用户在本机双屏环境确认；模拟命令或页面集成测试不能代替这一点。测试和打包不自动安装扩展、不改用户的快捷键范围。

官方依据：[Commands API](https://developer.chrome.com/docs/extensions/reference/api/commands)、[activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)、[Scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting)、[session storage](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)。