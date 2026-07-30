# 可靠 Webhook

开放能力 Webhook 使用数据库持久化队列，命令成功后先生成事件并入队，再由后台 worker 投递。进程重启后，未完成事件会继续处理；worker 在请求已被接收、但尚未来得及提交成功状态时退出，事件可能再次投递，因此接收端必须按 `eventId` 幂等。

## 事件与签名

请求体在入队时生成，所有重试保持完全一致：

```json
{
  "eventId": "4aa62f32-0cac-4ef8-b3e9-848f54b45b3c",
  "event": "add_items",
  "sentAt": "2026-07-30T08:00:00.000Z",
  "signatureVersion": "v1",
  "payload": {
    "actor": "mobile",
    "command": "add_items",
    "requestId": "..."
  }
}
```

请求头：

- `x-rts-event`：事件名称。
- `x-rts-event-id`：稳定 UUID，同一事件的所有尝试保持不变。
- `x-rts-signature-version: v1`：签名协议版本。
- `x-rts-delivery-attempt`：从 1 开始的投递次数。
- `x-rts-signature: sha256=<hex>`：配置密钥后存在；`v1` 对原始 UTF-8 请求体计算 HMAC-SHA256，格式兼容原有签名。

接收端应先检查签名版本，用恒定时间比较校验签名，再以事件 ID 做唯一键或幂等键。`sentAt` 是事件创建时间，不会因重试变化。

## 重试与死信

网络错误、超时、HTTP `408`、`425`、`429` 和 `5xx` 会重试。默认最多投递 8 次，按 5 秒、10 秒、20 秒逐级指数退避，最长 1 小时。重定向、安全校验失败和其他 `4xx` 视为永久失败并直接进入死信。

执行中的事件带数据库租约。服务异常退出后，默认超过 2 分钟的租约会恢复为待重试；这保证至少一次投递，不保证恰好一次。

成功投递日志默认保留 90 天。死信不会被成功日志清理任务自动删除，可在排除接收端故障后手动重新入队。所有时间、次数和批量参数均可通过 `RTS_WEBHOOK_DELIVERY_*` 环境变量配置，详见 `docs/operations.md`。

## 查询日志与重投

查询最近投递及每次尝试：

```bash
curl -X POST "http://127.0.0.1:4174/api/load_webhook_deliveries" \
  -H "content-type: application/json" \
  -H "x-access-token: <API_TOKEN>" \
  -d '{"status":"dead_letter","limit":50}'
```

`status` 可省略，或使用 `pending`、`processing`、`retry`、`delivered`、`dead_letter`。响应不会返回事件请求体和签名。

重新投递一条死信：

```bash
curl -X POST "http://127.0.0.1:4174/api/retry_webhook_delivery" \
  -H "content-type: application/json" \
  -H "x-access-token: <API_TOKEN>" \
  -d '{"eventId":"4aa62f32-0cac-4ef8-b3e9-848f54b45b3c"}'
```
