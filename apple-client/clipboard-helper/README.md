# macOS 剪贴板采集助手

此包为可选的独立菜单栏应用，最低 macOS 13。网页保留自动识别、当前剪贴板读取和粘贴、历史多选、分块编辑、素材库选择与锁定。助手只补充本机桌面软件的新复制记录，不包含完整 Apple 客户端、Node、本地数据库或 WebView。

## 使用

1. 将 `ShicaiClipboardHelper.app` 放到 Applications 并打开，点击菜单栏剪贴板图标，再打开「连接、设置与本机队列」。
2. 在网页剪贴板窗口的「Mac 采集助手」中创建设备配对，下载配对 JSON。助手导入文件后点击「连接工作区」。也可手动填写服务地址、配对编号和配对码。地址可配置，生产只接受 HTTPS；开发仅允许 localhost/127.0.0.1/::1 HTTP。服务路径前缀会保留。
3. 首次运行不会读取正文，配对不会自动打开采集。勾选「配对完成后收录当前内容一次」是明确的单次读取动作。开启「收录新复制内容」后，从后续新复制开始；已有当前内容可用「主动收录当前内容」。
4. 较新 macOS 若显示剪贴板读取提示，请根据需要授权，并在系统剪贴板隐私设置中允许持续读取。macOS 15.4+ 默认不进行未授权的后台正文读取，也不会轮询反复触发系统提示；始终拒绝时显示明确错误。
5. 助手确认上传后的内容进入网页待整理列表，仍需在网页选择素材库并保存。它不会替您自动创建素材，也不会改变网页识别开关。网页关闭时助手可继续运行并暂存；网页重开后通过实时失效通知或兜底轮询更新。

采集和上传是两个开关；暂停上传仍可本机暂存，暂停采集仍可上传旧队列。登录启动使用系统 SMAppService，由用户主动开启并完成系统批准。退出助手后不再收录。断开连接删除当前连接凭据；若需要继续使用，重新网页配对。旧队列保留且不会自动迁移到新设备或新工作区，可用「导出旧工作区原文」从存储目录选择原始名称的 `.sealed` 队列或 `.snapshot.sealed` 原始快照文件导出。

## 采集类型与原文

支持原始 UTF-8/UTF-16 文本、HTML、RTF、RTFD，以及 PNG/JPEG/GIF/WebP/TIFF/HEIC 的系统剪贴板表示。每个项目的顺序和原生 UTI 类型分别保存在 schemaVersion 2 来源工件的 `itemIndex`、`nativeType` 中；原始字节、字节长度与 SHA-256 保留。原文二进制不会被错误解释为 UTF-16 文本。

HTML 原文交给网页现有安全格式整理；助手不会通过 AppKit 导入任意 HTML 或访问其外部资源。RTF/RTFD 使用系统富文本转换，内嵌图片转为受像素与尺寸限制的 PNG 预览；原容器字节另外完整保留。TIFF/HEIC 采用 PNG 阅读预览并保留原图。转换失败时保留原始来源并显示提示，不能保证仅复制纯文本时恢复原 AI 页面的全部外观。正文星号与代码内容保持原文，由网页渲染 Markdown，而非全局删除星号。单独文件、音视频、任意私有剪贴板类型与 OCR 不在本助手采集范围，可继续使用网页文件导入。

纯文本、富文本与独立图片可分别关闭。关闭独立图片并不剥离原始 RTFD 容器已有的图片字节；该容器保持原文，图片阅读转换会提示未完成。密码管理器常见 transient/concealed/auto-generated 标记会跳过，并默认排除常见密码管理应用 Bundle ID，可自行配置；不承诺识别所有密码。来源应用由读取时前台应用推测，切换应用可能使来源名称或排除条件不准确。

NSPasteboard 仅提供当下内容。本助手逐次检测 changeCount，默认 1 秒，可调 0.5–10 秒；读取前后检查快照一致性，读取中变化作为瞬态在下一轮重试，不会关闭采集。转换期间出现的新复制不会丢掉已一致的旧快照，下一轮会读取最新内容。极快复制、采集暂停/关闭期间、系统拒绝读取或未提供支持格式的内容，仍可能无法取得；不会伪称恢复所有系统历史。

## 本机持久化、错误与恢复

本机文件目录为 `~/Library/Application Support/ShicaiClipboardHelper`，目录 0700、文件 0600。凭据和 AES-256-GCM 密钥存入本机钥匙串，队列和转换前原始快照使用身份绑定的认证加密并原子落盘、fsync；没有明文 MIME 暂存文件。

稳定原始快照先暂存，再转换、入队；已入队快照的提交标记与入队同次持久化，即使随后收到 ACK 后遗留快照恢复，也不会重新编码或重放此事件。转换失败、容量满或意外退出时可「恢复原始快照」「导出原始快照」或明确删除，不会覆盖待恢复快照。入队事件和批次 UUID 小写且保持稳定；重启、断网、丢失回执后重试使用相同字节与 SHA-256。只有工作区、设备、批次、条数、每条事件/摘要/完整记录编号和终止状态全部匹配才删除对应本机记录。重试失败不会清空队列。容量和不可重试错误会明确显示；可重试网络/429/5xx 采用有界退避。

服务端只授予持久设备的采集权限；配对码不会变成网站登录密码。刷新凭据被持久化，服务重启不依赖内存登录 token；设备撤销和工作区重置会阻止继续上传。旧工作区队列不会偷偷投递到新工作区。未知内容超过服务器允许的队列年龄会被拒绝，可导出或明确删除旧条后继续；已经接收过的事件或精确批次仍由服务端核对回执，不会因为本机预检而卡住确认。

队列默认 100 条、16 MiB，可调至 1,000 条、32 MiB；单条默认 6 MiB、最大 12 MiB，且不超过队列容量。容量按编码后记录 JSON 字节计，网络还含 Base64 开销；服务器自己的单条、总历史和批次限额可能更低。全量 JSON 加密快照和待重试批次有额外内存复制，此实现不是逐文件惰性加载；图片解码也会暂时占用额外内存。默认图片 1,600 万像素、预览最长边 4,096，安全硬上限 4,000 万像素。不能将容量限制当成实测内存峰值保证。

队列满不会静默删掉待上传记录。原始读取前无法预知 NSPasteboard 提供的数据大小；若系统返回的内容超过单条原始容量，显示拒绝并保留已有队列，此条未完成暂存，需要在原软件重新复制较小范围，或主动调整类型/限额后重读。已经暂存的原文可手动导出。每条待上传记录可明确删除，首条过期或批次过大时可先导出队列并删除该条，让后面继续。

加密备份只能由同一 Mac 钥匙串密钥、同一设备/工作区恢复；合并不会覆盖现有事件；同事件但摘要/原文不一致时拒绝并保留两边文件，不自动恢复已经换身份的队列。导出禁止覆盖本机队列或原始快照；合并容量按实际记录 JSON 计算，不会把备份中用于重试的 Base64 副本重复计入容量。可读原文/原始快照导出为未加密 JSON，包含敏感内容，保存前会说明。坏文件或钥匙串不可用会保留原文件并停用采集/上传，解锁钥匙串后可重新打开存储；主队列损坏时，有效原始快照仍可独立导出，不必覆盖或删除坏队列。没有原密钥不能解密旧队列。清除本机数据会清理登录启动、配置、本机队列及本助手钥匙串，然后退出；云端素材保留。把应用移到废纸篓可完成应用卸载，网页设备另行撤销。

## 轻量测试与打包

```bash
swift test --package-path apple-client/clipboard-helper --scratch-path /tmp/shicai-clipboard-helper-tests
node scripts/check-clipboard-helper-wire.mjs
# 可选 MySQL 验证：只创建并清理本次随机命名的测试数据库，需要测试账号有建库权限。
CLIPBOARD_HELPER_TEST_DRIVER=mysql MYSQL_TEST_HOST=127.0.0.1 MYSQL_TEST_PORT=3306 node scripts/check-clipboard-helper-wire.mjs
bash scripts/build-clipboard-helper.sh --arch arm64
# 同一独立目标的 Apple Silicon + Intel universal 构建：
bash scripts/build-clipboard-helper.sh
```

可为网页提供仅带公共服务地址的安装包：

```bash
bash scripts/build-clipboard-helper.sh --server-url 'https://YOUR-SERVICE-HOST/prefix'
```

`--server-url` 使用 Core 相同的地址校验规则，生产仅允许 HTTPS，开发可用 loopback HTTP；服务路径前缀保留，不能包含用户名、密码、查询或片段。配置写入 Info.plist 后再签名，不把配对码、网站登录密码或设备凭据放进 ZIP。首次未连接时预填该地址；已有工作区连接不会因升级改写，预填地址可手动调整，仍需用户主动配对和开启采集。配置 CLI 只校验地址，不启动菜单助手或读取剪贴板。

脚本同时输出 `release-metadata.json`，包含协议版本、实际 ZIP 文件名/长度/SHA-256、版本、架构、最低 macOS、归一服务地址和发行状态，供网页部署读取。未指定 `--server-url` 时 `serverURL` 为 null，网页不能将它显示为已配置地址的下载。只有 Developer ID 签名、公证 Accepted、staple 和 Gatekeeper 验证全部完成才标记 `notarized`；其余标记 `development`，不代表已经完成公开发行。元数据不包含证书标识或密钥。现有 `update-manifest.template.json` 保持兼容。

脚本输出 `build/clipboard-helper/ShicaiClipboardHelper.app` 和版本化 ZIP；不会运行 Node、完整 Apple 客户端构建或全部平台矩阵。`apple-client/project.yml` 也提供 `ShicaiClipboardHelper` 独立 Xcode target，只依赖此 Core 包。Core 测试使用命名测试剪贴板，不读取真实 general 剪贴板，不激活已安装监控。测试额外写出 `/tmp/shicai-helper-wire.json`（可通过 CLIPBOARD_HELPER_FIXTURE_PATH 配置）供实际 Swift 编码与服务端协议交叉校验。

本地默认包采用 ad-hoc 签名，只作为开发测试产物。公开发行需真实 Developer ID、Hardened Runtime 和 Apple 公证成功：

```bash
bash scripts/build-clipboard-helper.sh \
  --sign 'Developer ID Application: YOUR ORGANIZATION (TEAMID)' \
  --notary-profile 'your-keychain-profile' --version 0.1.0
```

脚本完成 codesign 验证、notarytool 等待、stapler 与 Gatekeeper 检查后重打 ZIP。此工作区没有有效 Developer ID 签名身份，因此本地测试包不代表已完成可公开安装的签名/公证。凭据通过本机钥匙串配置，不写入仓库。

更新为用户主动检查与下载，不会后台替换或执行程序。只提供严格按语义版本比较后的较新版本，旧版或相同版本不能触发下载；更换地址或检查失败会清除之前的下载清单。发布者可将生成的 `update-manifest.template.json` 中 downloadURL 改为已发布 ZIP 的 HTTPS 地址，连同清单发布；助手配置清单 HTTPS URL 后，可检查版本并下载 SHA-256 校验通过的 ZIP。清单和更新流在接收每个数据块、写盘前分别限制 32 KiB 和 128 MiB，不等到完整读入后才拒绝。下载不自动执行或安装；退出并手动解压替换 Applications 的应用，原队列与钥匙串保留。SHA-256 来自 HTTPS 清单，不能代替 Apple 的开发者签名、公证及 Gatekeeper。未配置发布地址时会明确提示，服务地址没有产品私有硬编码。

本次完成实际 arm64/x86_64 Release 编译及合成架构验证；没有宣称在 Intel 真机、各版本 macOS、Word/微信真实复制、签名发行流程或高负载真实内存上全部实测通过。