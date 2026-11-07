# 蓍蔡键盘助手（macOS 13+）

这是为 Web 全屏预览提供全局按键的独立菜单栏工具。网页仍运行在线上服务器，Mac 助手只接收用户明确开启的按键并发送预览控制命令；不嵌入网页，不运行 Node，不恢复完整 Apple 客户端维护。适用于一副键盘、两块屏幕，右屏应用保持焦点、左屏预览继续推进的场景。

## 使用

1. 打开网页全屏结果预览，进入「键盘助手」并创建一次性配对。
2. 安装并打开 `ShicaiKeyboardHelper.app`。从菜单栏键盘图标进入「配对与设置」。
3. 网页「复制连接信息」后，在助手点击「从剪贴板粘贴配对」；也可下载 JSON 后选择「导入配对文件」，或手填服务地址、会话 ID、一次性配对码。
4. 核对服务地址，点击「连接预览」。配对成功仍为暂停状态，不监听键盘。
5. 在 macOS「隐私与安全性」中允许本助手使用「辅助功能」及「输入监控」。设置页有请求权限和系统设置入口；系统要求时退出、重新打开助手，再配对。
6. 点击「开启单键推进」。把焦点留在右屏应用，按 `1` 推进左屏，按 `⌘⇧2` 撤销，按 `⌘⇧0` 暂停 / 继续。

| 操作 | 结果 |
| --- | --- |
| 普通 `1`（默认，支持顶行及数字小键盘） | 开启期间推进一次，并阻止该字符输入到当前应用 |
| `⌘⇧1` | 推进一次 |
| `⌘⇧2` | 撤销上一条标记 |
| `⌘⇧0` | 暂停 / 继续；暂停立即恢复普通数字输入 |
| 菜单「推进」「撤销」 | 与快捷键相同 |
| 菜单「断开连接」或「退出」 | 停止监听，清除内存配对凭据 |

推进数字可以选择 `0` 到 `9`；修改前先暂停。组合快捷键保持固定，界面中始终可见。按住数字不连续推进；配对后须至少手动开启一次，才注册组合快捷键。全部标记完成后，数字键恢复输入，菜单显示「已完成 · 数字恢复输入」，`⌘⇧2` 仍可撤销；撤销后继续已开启的推进模式。

开启期间选定数字属于预览控制，包括中文输入法候选数字。因此正常输入数字或用数字选择中文候选时，先按 `⌘⇧0` 暂停。助手按物理键位判断，只识别配置的数字与精确组合键，不读取输入法文本、不存储键入内容，不依赖切换焦点。`⌘` / `⇧` / `⌥` / `⌃` / Fn 修饰的普通数字不会误触发裸数字推进。

## 连接与故障行为

- 仅支持 HTTPS 服务地址；本机开发额外允许 `http://localhost`、`http://127.0.0.1`、`http://[::1]`。保留 `/studio` 等路径前缀；禁止 URL 内账号密码、查询参数、片段、路径跳转。所有 HTTP 重定向均拒绝。
- 只保存公开的服务地址与数字键偏好。配对码不持久化；配对成功即清空；设备 token 仅在内存中保存，退出后须重新配对。显式点击粘贴按钮才读取剪贴板。
- 命令使用 UUID，按顺序等待网页确认；最多缓存 8 次快速按键，等待超过 1.5 秒的普通推进 / 撤销会丢弃。暂停优先清空队列，立即恢复普通输入，再等待当前命令结束后通知网页。
- 不离线排队，不自动重试。失败的请求可能已到达网页，因此失联后应确认显示的进度，再手动恢复；不会补推旧按键。
- 连接后每 2 秒查询一次状态；请求有超时。网页关闭、网络失败、服务器重启、系统关闭事件监听、权限撤销或安全输入开启时，停止接管并提示。故障恢复不会自动重新吞键。
- 安全输入或系统撤销监听可能同时使全局快捷键不可用，此时使用菜单恢复。助手不会绕过安全输入，也不会自动授权或修改系统隐私设置。
- macOS 权限属于本机，线上服务器不能替用户授予。应用重签名或迁移路径后可能需要重新授权。该包不提供 Windows / Linux 系统级监听。

## 协议 v1

网页导出的配对 JSON：

```json
{"protocolVersion":1,"serverURL":"https://example.com/studio","sessionId":"…","pairingCode":"…","expiresAt":2000000000000}
```

`expiresAt` 是 Unix 毫秒整数。所有请求均 POST JSON 到 `serverURL + /api/preview-control/<route>`；凭据只在请求体中。

| 路由 | 请求 | 响应 |
| --- | --- | --- |
| `pair` | `{sessionId,pairingCode}` | `{protocolVersion:1,sessionId,deviceToken,expiresAt}` |
| `status` | `{sessionId,deviceToken}` | `{connected,paused,markedCount,totalCount,expiresAt,...}` |
| `command` | `{sessionId,deviceToken,commandId,action}` | `{ok,status:{paused,markedCount,totalCount},error?,code?,...}` |

`action` 为 `next`、`undo`、`pause`、`resume`。服务器向当前预览转发并等待确认，最多 3 秒；助手请求超时为 5 秒。配对时网页须保持在线，初始暂停，一次配对码只使用一次。

`complete` / `nothing_to_undo` 是正常语义拒绝，不解除配对；暂停、超时或其他失败会停止单键接管。配对只允许控制这次预览，不授予素材、账号或管理权限。网页关闭会撤销 token；助手「断开」仅停止本机监听、清除 token，再次连接须在网页重新创建配对。服务器会话仅内存保存；多实例部署需要会话粘性路由。

## 轻量验证

```sh
swift test --package-path apple-client/keyboard-helper --scratch-path /tmp/shicai-keyboard-helper-tests
```

测试包含 URL / 路径前缀、配对有效期、按键 / key-up / 自动重复、暂停下组合快捷键、内存队列失效与上限、网络请求体和 ACK / 语义拒绝 / 超时不重试。编译覆盖菜单栏应用，只构建这个独立包。

单元测试不会申请隐私权限、安装应用或启用真实键盘监听。实际双屏使用仍须在授权的 Mac 上确认：右屏数字不被输入、左屏每次推进一条、长按只推进一次、快捷暂停恢复输入、断网和关闭网页恢复输入、授权撤销与密码输入暂停、中文候选选择前暂停。

## 打包、签名与线上下载

默认只构建当前 Mac 架构，并进行本机开发签名：

```sh
scripts/build-keyboard-helper.sh --output build/keyboard-helper
```

产出 `ShicaiKeyboardHelper.app`、`ShicaiKeyboardHelper-1.0.0-<arch>.zip` 与 `release-metadata.json`。构建缓存放在独立 `/tmp/shicai-keyboard-package.*` 目录，不触发完整原生客户端或 Web 构建。

正式分发应使用 Developer ID 签名、公证并装订票据；本机开发签名包不是公证发行版，不应向公众宣称可以无警告安装：

```sh
scripts/build-keyboard-helper.sh \
  --arch universal \
  --version 1.0.0 \
  --server-url https://example.com/studio \
  --sign 'Developer ID Application: Your Organization (TEAMID)' \
  --notary-profile your-existing-keychain-profile \
  --output build/keyboard-helper-release
```

支持 `--arch arm64|x86_64|universal`、`--output`、`--version`、`--server-url`、`--sign`、`--notary-profile`。公证凭据使用维护者已有钥匙串配置，不把证书、密码写入仓库。仅在 Apple 返回 `Accepted` 且装订、验证通过后，元数据 `distribution` 才设置为 `notarized`；未公证均为 `development`。

把 ZIP 与元数据一起部署到服务器 `KEYBOARD_HELPER_RELEASE_DIR`，并配置公开地址 `KEYBOARD_HELPER_SERVER_URL`。服务使用 `/api/keyboard-helper/release` 展示有效发行信息、`/api/keyboard-helper/download` 提供安装包；缺少可分发的包时网页应显示尚未配置，不能假装已安装或可下载。元数据包含协议版本、版本号、文件名、字节数、SHA-256、默认服务 URL、最低 macOS 版本、架构与分发类型。

## Apple API 依据

- [CGEvent.tapCreate](https://developer.apple.com/documentation/coregraphics/cgevent/tapcreate(tap:place:options:eventsofinterest:callback:userinfo:))：建立会话级事件监听，添加到主运行循环；键盘事件访问需要系统许可。
- [CGEventTapCallBack](https://developer.apple.com/documentation/coregraphics/cgeventtapcallback)：主动过滤器返回 `nil` 才能删除事件，纯监听模式不能阻止数字输入。
- [CGPreflightListenEventAccess](https://developer.apple.com/documentation/coregraphics/cgpreflightlisteneventaccess())：查询键盘事件访问许可；本助手同时检查辅助功能许可后才允许开启。