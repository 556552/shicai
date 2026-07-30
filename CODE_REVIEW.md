# 代码审查报告(random-token-studio / 蓍蔡)

> **架构闭环（2026-07-30）**：第 5 条已采用 A1 完成。Rust 数据命令与 MySQL 依赖已退役，Node 成为唯一业务实现源；第 8 条 sidecar 端口竞态也已改为动态端口握手，并补充单实例、持久日志、原生通知、父进程监控和限流重启。
>
> **修复状态(2026-07-26 随审查后提交)**:第 1、2、3、4 条与第 7、9、10、11、13(响应校验除外)条已修复,双端(Rust/Node)保持一致;
> 第 5(双后端架构去留)、6(App.tsx 拆分)属架构决策,第 12、14、15、16 条为记录在案的已知取舍,未在本次提交处理。

审查日期:2026-07-26。范围:Rust 后端(src-tauri,约 2.07 万行)、Node 双后端(server/)、前端(src,非测试代码约 5.1 万行)、构建与配置。方法:lib.rs 全量通读,命令模块、鉴权链路、随机引擎双端逐行比对,其余按风险抽查;并实际运行了 `tsc -b`(通过)、`node --test server/runtime`(24/24 通过)、eslint 抽查(0 error / 90 warning)。vitest 因沙箱缺少 darwin 原生二进制无法在审查环境运行,建议在本机自行 `npm test` 确认。

总体评价:这是纪律性极强的代码库。全库几乎无 `unwrap`/`panic`、无 `any`;SQL 全参数化且 LIKE 转义一致;输入长度/数量/权重全部 clamp;图片有 magic-byte 嗅探、base64 预算、路径穿越防护、原子写入;迁移带 `GET_LOCK` 与防篡改校验;写操作有幂等 request id;mermaid 用 strict + DOMPurify 双保险;甚至有手写 ReDoS 守卫。随机引擎 Rust/TS 双端算法(Mulberry32、FNV-1a、Efraimidis-Sampling、UTF-16 hash 路径)逐位一致。以下问题按严重程度排列。

---

## 一、逻辑 Bug(建议修复)

### 1. 记忆统计 completionRate 恒为 100%
`src-tauri/src/lib.rs:8043-8044` 与 `server/runtime/memory-helpers.mjs:513-514` 中,`total_reviews` 和 `reviewed_count` 是**完全相同的子查询**(都数 `memory_review_logs WHERE undone=0`):

```sql
(SELECT COUNT(*) FROM memory_review_logs l ... WHERE l.undone = 0 ...) AS total_reviews,
(SELECT COUNT(*) FROM memory_review_logs l ... WHERE l.undone = 0 ...) AS reviewed_count,
```

于是 `completion_rate = reviewed/total` 只要有记录就是 100%。`total_reviews` 疑似本意是统计 `memory_reviews`(计划节点)。双端 parity 把同一个错误同步到了两边。若该指标 UI 未使用,建议删字段;若使用,修正口径。

### 2. 记忆提醒时间校验接受非法值,提醒静默失效
`lib.rs:4723 normalize_notify_time` 和 `server/db/settings.mjs:79 normalizeNotifyTime` 只校验"两位数字:两位数字",`"99:99"` 能通过。之后 `STR_TO_DATE(CONCAT(CURDATE(),' 99:99'))` 返回 NULL,`NOW() >= NULL` 为 NULL → `should_notify` 永远为 false,**通知功能静默失效且无任何报错**。应校验 hour<24、minute<60。

### 3. 磁盘水位检查在 Windows 上静默失效
`lib.rs:2445 disk_available_bytes` 通过 `Command::new("df")` 取剩余空间。Windows 无 `df`,返回 None → `free_bytes == 0` → `disk_ok = true`,导入磁盘保护整体跳过(target 目录显示项目曾做 Windows 构建)。建议用 `sysinfo` crate 或平台分支实现,并把"检测不到"与"空间为 0"区分开。

### 4. MySQL 密码明文落盘且未收紧文件权限(仅 Rust 端)
`lib.rs:1460 write_db_config` 用 `fs::write` 把含明文密码的 `mysql-config.json` 写进 app config 目录,未设置 0600。对照 Node 端专门写了 `writePrivateTextFileAtomic`/`ensurePrivateFileMode`(0600)——两端标准不一致。桌面单用户场景风险有限,但建议至少对齐权限,理想是入系统钥匙串。

## 二、架构问题(建议决策)

### 5. 约 2 万行 Rust MySQL 后端在当前接线下不可达
`src/backend.ts` 中 `NATIVE_TAURI_COMMANDS` 仅含 `export_text_file`/`import_text_file`(另有 `desktopService.ts` 调 `local_service_status`)。**其余 130+ 个已注册的 Rust 命令,桌面端全部改走 sidecar HTTP(Node + SQLite/MySQL),没有任何前端路径会 invoke 它们**。而 `check-backend-parity`/`generate-command-types` 脚本又强制 Rust 与 Node 两套实现保持命令面一致——意味着每个功能都要写两遍、修两遍(第 1 条 bug 就是"两遍都错"的实例)。如果 Rust 直连 MySQL 模式已无用户路径,建议明确淘汰其一;若是迁移过渡,建议在 README 写清目标状态与时间点。附:README 仍写"基于 Tauri + React + MySQL",与实际(桌面默认 sidecar + SQLite)不符。

### 6. App.tsx 单文件 8300 行、单组件 107 个 useState
hooks 纪律很好(exhaustive-deps 0 违规、计时器 14 处创建/14 处清理成对),但所有状态集中在一个 `App()` 里,任何改动的回归面都是全局。modules/ 已经拆出了很多面板,建议继续把状态按 workspace 下放(或引入 reducer/store),把 App.tsx 压到千行以内。

## 三、低危 / 健壮性

7. **后台统计缓存跨库串数据**:`BACKGROUND_SUMMARY_CACHE`(lib.rs:83)是进程级单例,key 不含数据库身份。切换 MySQL 连接配置后,背景图库统计短暂返回旧库数据,直到下一次 mutation 调 `clear_background_summary_cache`。缓存 key 应含 host/db。
8. **sidecar 端口 TOCTOU**:`desktop_service.rs:104` bind 端口 0 → drop → 再让 sidecar 绑定,存在被抢占窗口。前端有 60 次健康检查重试兜底,可接受,但失败报错是"启动超时"而非"端口被占",排障不直观。
9. **文本导入仅支持 UTF-8**:`file_commands.rs:20 read_to_string` 对 GBK 文件报"无法读取文件",不提示编码问题。建议报错文案指明"请转为 UTF-8",或引入编码探测。
10. **备份恢复对时间字符串零容错**:`restore_backup_data` 把备份里的 `created_at` 原样插入 DATETIME 列,格式不合法时整个恢复回滚,错误不指向具体哪条记录。建议逐条校验并把坏记录列入 warnings。
11. **模板输出的占位符二次替换**:`random.ts:207 formatResult` 链式 `replaceAll`,素材内容若含字面量 `{index}`/`{value}`,会在后续 pass 被再次替换。先替换成不可能出现的哨兵或用单次正则可解。
12. **响应体无运行时校验**:请求侧有 `validateCommandPayload`,但 `callBackend` 的 `body as T` 直接断言。eslint 的 90 条 warning 大多源于此(response.json() 的 any 边界)。配置注释说明是"存量渐进治理",建议优先给 `load_app_data` 这类核心响应加轻量 schema。
13. **render 期写 ref**:`App.tsx` 中 `offlinePendingRef.current = offlineEditStats.pending` 在渲染期赋值,严格模式下无害,但违反纯渲染约定,放进 useEffect 更稳。
14. **CSP 放开任意 https 图源**:`tauri.conf.json` `img-src ... https:`。个人工具可接受,若素材含第三方 URL 图片,存在加载外链被追踪的可能,知情即可。
15. **`load_random_items` 候选窗为连续 id 段**:超过候选上限(默认 count×8,最少 5000)时按随机 offset 取连续 id 窗口 + 环绕,窗口内加权正确、无重复(已验证环绕不重叠),但**不是全库均匀子采样**,同一轮内窗口外素材必然落选。对超大素材库的"公平性"语义有细微影响,建议在文档注明。
16. **同类小问题**:`parseResultForFullscreen` 对值内含分隔符(如 ", ")的旧纯文本历史会拆错(新数据有 payload sequence 兜底);`logAudit` 只记成功请求,失败的写操作只进 error log,审计视角少半边;`import_commands` 提交阶段逐图 `fs::read` 全量入内存,单条多图素材峰值内存 = 图数×10MB,量大时可考虑流式。

## 四、安全面结论

专门检查过、**未发现问题**的面:SQL 注入(全参数化,动态拼接只用白名单运算符/数字 id/静态列名,已逐处核对 `format!` 进 SQL 的 17 处)、路径穿越(材料/暂存/静态服务三处都有 ParentDir/isPathInside 防护)、XSS(3 处 dangerouslySetInnerHTML:mermaid 走 strict+DOMPurify+禁 foreignObject/style,shiki 自生成,QR 自生成)、LAN 鉴权(pbkdf2 10 万级迭代+timingSafeEqual+失败锁定+会话上限+只读模式+审计+HttpOnly cookie)、桌面 sidecar(每次启动随机 64 hex 密钥、HMAC challenge 互认、仅 127.0.0.1、CORS 白名单)、Tauri capability(仅 core:default,面最小)、上传(魔数嗅探+大小预算+扩展名白名单+原子写)。`TRUST_PROXY_HEADERS` 开启且不在代理后时 x-forwarded-for 可伪造绕过限流/IP 白名单——属配置项固有语义,文档已提示局域网使用。

## 五、验证记录

| 检查 | 结果 |
|---|---|
| `npx tsc -b --noEmit` | ✅ 通过 |
| `node --test server/runtime/*.test.mjs` | ✅ 24/24 |
| eslint(抽查 5 个核心文件) | ✅ 0 error(90 warning,均为配置内已知的 any 边界渐进项) |
| react-hooks/exhaustive-deps(App.tsx) | ✅ 0 违规 |
| 随机引擎 Rust↔TS parity 人工比对 | ✅ RNG/hash/采样逐位一致 |
| vitest / playwright | ⚠️ 审查沙箱无 darwin 二进制,未运行,请本机 `npm test` |

建议修复顺序:1 → 2 → 4 → 3 → 5(决策)→ 7 → 其余酌情。
