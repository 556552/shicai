# 本机自动化连接器

`scripts/local-automation-connector.mjs` 是 macOS 上的受控执行端。它只领取并执行已批准的 Apple Music 受管播放列表任务；不开放监听端口，不接受任意 Shell、URL、JavaScript 或 AppleScript。

## 前提

- Node.js 22.12 或更高版本。
- macOS，已登录 Music App，且目标曲目可由本机资料库解析。
- 应用首次控制 Music 时，在“系统设置 → 隐私与安全性 → 自动化”允许连接器控制 Music。
- 远程服务必须使用 HTTPS；仅 `127.0.0.1`、`::1` 或 `localhost` 可使用 HTTP。

## 配对

先在蓍蔡的本机自动化界面创建一个 macOS 设备配对，取得一次性的“配对编号”和“配对码”，然后在目标 Mac 执行：

```bash
node scripts/local-automation-connector.mjs pair \
  --server https://automation.example.com \
  --pairing-id <配对编号> \
  --pairing-code <一次性配对码>
```

默认配置文件为 `~/Library/Application Support/Shicai/local-automation-connector.json`，权限为仅当前用户可读写。文件只保存服务器地址、设备编号和代理版本；设备令牌只保存在 macOS Keychain，连接器不会在配置、标准输出或日志中打印它。

受管理环境可通过 `--config /绝对路径/connector.json` 使用专用配置位置。不要把令牌或配对码写入环境变量、启动参数、配置管理系统或日志。

## 运行

常驻执行端使用有界轮询和指数退避；它仅向已配对服务器发起出站 HTTPS 请求：

```bash
node scripts/local-automation-connector.mjs run
```

部署服务前可先执行一次健康检查和最多一个任务：

```bash
node scripts/local-automation-connector.mjs run --once
```

可按部署网络调整轮询边界，最小值默认 2 秒、最大值默认 60 秒：

```bash
node scripts/local-automation-connector.mjs run --poll-min-ms 3000 --poll-max-ms 30000
```

建议由已签名的应用安装器、LaunchAgent 或设备管理工具启动常驻进程；启动项只传递 `run` 和可选的 `--config`，不传递任何凭据。

## 执行范围与撤销

连接器只允许 `apple_music.playlist` 的 `managed_playlist` 目标。实际写入的播放列表名称必须在 `蓍蔡自动播放` 受管前缀空间内；服务端会把用户标签规范化为该名称，连接器也会拒绝任何未带前缀的任务，避免 replace 误清空普通 Music 播放列表。它会把每个受批准任务的歌曲结果回报为成功、未匹配、未应用或失败；当前播放队列和其他动作会被明确拒绝，而不会尝试 UI 点击或键盘模拟。

目录 ID 和浏览器预览只用于提供候选信息，不能证明目标 Mac 的 Music 资料库中存在该曲目。严格匹配要求每首歌曲同时提供歌手和专辑；手动复核要求用户逐首确认目录候选，但连接器仍会在本机资料库中进行唯一匹配。

`replace` 任务先只读预检整批歌曲。只要有歌曲缺失、歧义或无法解析，连接器不会创建或清空受管播放列表，也不会开始播放；已唯一匹配但未写入的歌曲会以“未应用”结果回报。仅当整批都唯一匹配时，才会清空受管播放列表并写入歌曲。`append` 保持逐曲追加和部分成功的语义。

在蓍蔡中撤销设备后，连接器下次心跳或领取任务时会失去权限。随后可停止进程并删除本机配置文件；Keychain 中的对应凭据不再可用于服务端访问。
