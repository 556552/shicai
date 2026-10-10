import { boundedInteger, objectArray, plainObject, requiredString } from './commandSchemaUtils.mjs'

export const CLIPBOARD_COLLECTOR_PROTOCOL_VERSION = 1
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
function uuid(value, label) {
  const result = requiredString(value, label, 36).toLowerCase()
  if (!uuidPattern.test(result)) throw new Error(`${label}格式不正确`)
  return result
}
function protocol(source) {
  if (source.protocolVersion !== CLIPBOARD_COLLECTOR_PROTOCOL_VERSION) throw new Error('剪贴板助手协议版本不支持，请更新助手')
  return CLIPBOARD_COLLECTOR_PROTOCOL_VERSION
}
function devicePayload(payload) {
  const source = plainObject(payload)
  return { protocolVersion: protocol(source), deviceId: uuid(source.deviceId, '设备编号'), scope: requiredString(source.scope, '工作区标识', 64) }
}
function secret(value, label) {
  const result = requiredString(value, label, 200)
  if (!/^[A-Za-z0-9_-]{43,200}$/.test(result)) throw new Error(`${label}格式不正确`)
  return result
}
export const CLIPBOARD_COLLECTOR_COMMAND_PAYLOAD_SCHEMAS = {
  create_clipboard_collector_pairing(payload) {
    const source = plainObject(payload)
    const platform = requiredString(source.platform, '设备平台', 40)
    if (!['macos', 'windows', 'linux'].includes(platform)) throw new Error('设备平台不支持')
    return { deviceLabel: requiredString(source.deviceLabel, '设备名称', 160), platform, expiresInMinutes: boundedInteger(source.expiresInMinutes, '配对有效分钟', 1, 30, 5) }
  },
  list_clipboard_collector_devices: () => ({}),
  revoke_clipboard_collector_device: (payload) => ({ deviceId: uuid(plainObject(payload).deviceId, '设备编号') }),
  claim_clipboard_collector_pairing(payload) {
    const source = plainObject(payload)
    return {
      protocolVersion: protocol(source), pairingId: uuid(source.pairingId, '配对编号'),
      pairingCode: requiredString(source.pairingCode, '配对码', 80).replaceAll('-', '').toUpperCase(),
      deviceId: uuid(source.deviceId, '设备编号'), refreshToken: secret(source.refreshToken, '设备刷新令牌'),
      agentVersion: requiredString(source.agentVersion, '助手版本', 80),
    }
  },
  refresh_clipboard_collector_token(payload) {
    const source = plainObject(payload)
    return { ...devicePayload(source), refreshToken: secret(source.refreshToken, '设备刷新令牌') }
  },
  clipboard_collector_status(payload) {
    const source = plainObject(payload)
    return { ...devicePayload(source), ...(source.agentVersion === undefined ? {} : { agentVersion: requiredString(source.agentVersion, '助手版本', 80) }) }
  },
  append_clipboard_captures(payload) {
    const source = plainObject(payload)
    const ids = new Set()
    const captures = objectArray(source.captures, '采集内容', 50).map((value) => {
      const item = plainObject(value)
      const eventId = uuid(item.eventId, '采集事件编号')
      if (ids.has(eventId)) throw new Error('采集事件编号重复')
      ids.add(eventId)
      const captureHash = requiredString(item.captureHash, '采集摘要', 64).toLowerCase()
      if (!/^[a-f0-9]{64}$/.test(captureHash)) throw new Error('采集摘要格式不正确')
      const recordJsonBase64 = requiredString(item.recordJsonBase64, '采集原始数据', 32 * 1024 * 1024)
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(recordJsonBase64) || recordJsonBase64.length % 4 !== 0) throw new Error('采集原始数据编码不正确')
      return { eventId, captureHash, recordJsonBase64 }
    })
    if (!captures.length) throw new Error('请选择采集内容')
    return { ...devicePayload(source), batchId: uuid(source.batchId, '上传批次编号'), captures }
  },
}