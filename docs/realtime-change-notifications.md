# 实时变更通知

## 可选方案

### 1. 缩短定时轮询

实现最简单，也天然兼容多实例，但空闲时仍持续访问数据库。数据域越多，请求数和无效渲染越明显，实时性与服务器压力只能二选一。适合作为故障兜底，不适合作为主链路。

### 2. SSE 资源失效通知

浏览器保持一个单向 HTTP 长连接，服务端只推送资源名、版本和可选作用域，不推送完整业务数据。客户端收到通知后按需调用现有读取接口。它复用现有 HTTP、鉴权和反向代理，对当前“服务端通知客户端”的场景足够，也是本项目采用的方案。

### 3. WebSocket

支持全双工消息、房间和高频协作，但需要单独处理协议鉴权、心跳、背压、重连和代理升级。当前没有客户端持续向服务端发送实时消息的需求，复杂度收益比不合适；将来出现多人协作编辑时再评估。

### 4. 数据库通知或消息队列

MySQL binlog、Redis Pub/Sub、NATS 等可把跨进程变更分发给各 SSE 节点，适合数据库被其他系统直接写入或更高吞吐的部署，但会增加基础设施和运维成本。当前采用数据库共享轻量事件表完成应用实例间传播，不额外引入消息中间件。

## 已采用的架构

```text
写命令 / 后台任务
       │
       ▼
资源映射与版本递增
       │
       ├── SSE /api/events ──► 共享前端连接
       │                          │
       │                          ├── materials/history/... ─► 批量资源读取与局部合并
       │                          ├── imports ───────────────► 导入任务刷新
       │                          ├── automation ────────────► 自动化状态刷新
       │                          └── 独立面板资源 ──────────► 对应面板刷新
       │
       ├── 最近事件内存环形缓冲 ◄── Last-Event-ID 断线重放
       │
       └── 数据库共享事件表 ──► 其他实例轮询 ──► 各自 SSE 客户端
```

服务端成功完成写命令后，根据命令所属业务域发布一个 `invalidate` 事件。后台导入和自动化任务也走同一发布入口。事件会写入共享事件表，由其他实例增量读取后发布到各自 SSE 客户端。事件只表示“某资源的服务端版本已变化”，业务数据仍由已有 API 返回，避免把权限逻辑和大型响应复制进推送层。

前端所有页面共享一个 SSE 连接。各功能只订阅自己关心的资源；同一事件影响多个资源时会先短暂合并，避免重复读取。应用启动数据域通过 `load_app_resources` 一次读取所需资源并局部合并，素材作用域未覆盖当前素材库时只更新目录和统计，不读取当前素材页。历史、素材、记忆、语录、设置和标签的小范围变化不再重复执行完整 `load_app_data`。

写命令的 HTTP 响应会携带同一失效事件，使发起页面在 SSE 尚未连接时也能刷新；随后收到的同版本 SSE 事件会被版本表去重。其他标签页、手机和后台任务仍通过 SSE 收到更新。

## 事件协议

连接建立或重连后，服务端首先发送版本快照：

```text
event: snapshot
data: {"type":"snapshot","instanceId":"...","eventId":12,"versions":{"materials":8,"imports":4}}
```

资源失效事件示例：

```text
id: 13
event: invalidate
data: {"type":"invalidate","eventId":13,"command":"add_items","sourceClientId":"...","resources":[{"name":"materials","version":9,"scope":{"groupIds":[3]}}]}
```

- `id` / `eventId`：当前服务进程内单调递增，用于 `Last-Event-ID` 重放。
- `instanceId`：区分服务重启；发生变化时客户端执行一次安全的全域失效。
- `resources[].version`：资源域版本，客户端只处理比本地更新的版本。
- `scope.groupIds`：可选提示，为后续更细的分组缓存预留；不作为安全边界。
- `sourceClientId`：用于抑制发起页面收到的重复 SSE 事件；HTTP 写响应携带的本地失效事件仍会执行，不包含用户身份。

事件不携带素材内容、访问令牌或其他敏感业务数据。

## 可靠性边界

- 服务端保留最近 200 条事件，客户端重连时携带 `Last-Event-ID`。
- 超出重放窗口时，版本快照会触发对应资源失效。
- 服务重启后 `instanceId` 改变，客户端执行一次全域失效。
- 局部协议不可用、读取失败或响应不符合契约时，客户端自动回退到完整 `load_app_data`；并发中的旧资源版本不会覆盖新状态。
- 默认 20 秒发送注释心跳，避免空闲连接被代理回收。
- 慢客户端写缓冲满时主动断开，由重连快照恢复，避免服务端无限积压。
- 默认每 5 分钟检查主工作区。心跳 checkpoint 携带实例内事件号，首次检查、事件号变化、漏报、断线或旧版服务均执行完整刷新。连续确认同一版本时最多跳过两轮，剪贴板也保留每个全局周期一次的校准。导入任务仍采用专用兜底间隔。
- 每个实例仍保留本地版本和短重放缓冲；跨实例事件通过数据库共享表增量传播，默认保留 7 天。
- 共享表短暂写入失败时保留队首并自动重试；待写队列达到上限时合并尾部失效范围，避免静默漏刷新和无界占用内存。

## 接入新资源

1. 在 `server/runtime/change-events.mjs` 的命令资源规则中登记新业务域；未登记的新写命令至少会失效 `operations`。
2. 应用启动数据域登记到 `load_app_resources` 和 `useAppResourceRefresh`；独立功能模块使用 `subscribeServerChanges` 或 `useServerChangeRefresh` 完成合并和兜底刷新。
3. 写操作必须在事务完成后发布，失败或回滚不能递增版本。
4. 推送只用于失效通知，不在事件中加入完整业务对象。

## 配置

服务端运行时：

- `RTS_CHANGE_EVENTS_ENABLED=1`
- `RTS_CHANGE_EVENTS_HEARTBEAT_MS=20000`
- `RTS_CHANGE_EVENTS_REPLAY_LIMIT=200`
- `RTS_CHANGE_EVENTS_MAX_CLIENTS=200`
- `RTS_CHANGE_EVENTS_SHARED_ENABLED=1`
- `RTS_CHANGE_EVENTS_SHARED_POLL_MS=750`
- `RTS_CHANGE_EVENTS_SHARED_IDLE_MAX_POLL_MS=5000`
- `RTS_CHANGE_EVENTS_SHARED_RETENTION_DAYS=7`

前端构建时：

- `VITE_CHANGE_EVENTS_ENABLED=1`
- `VITE_CHANGE_EVENTS_FALLBACK_POLL_MS=300000`
