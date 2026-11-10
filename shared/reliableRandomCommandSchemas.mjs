import { plainObject, requiredString } from './commandSchemaUtils.mjs'

function positiveInteger(value, label, max = Number.MAX_SAFE_INTEGER) {
  if ((typeof value !== 'number' && typeof value !== 'string') || value === '') throw new Error(`${label}必须是整数`)
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 1 || number > max) throw new Error(`${label}不正确`)
  return number
}

function identity(payload) {
  return { id: positiveInteger(plainObject(payload).id, '记录编号') }
}

function requestId(value) {
  const id = requiredString(value, '抽取请求编号', 120)
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(id)) throw new Error('抽取请求编号格式不正确')
  return id
}

function page(payload) {
  const source = plainObject(payload)
  return { limit: positiveInteger(source.limit ?? 20, '每页记录数', 50),
    ...(source.beforeId == null ? {} : { beforeId: positiveInteger(source.beforeId, '历史游标') }) }
}

// 完整候选校验由服务端版本化引擎负责，浏览器命令层不加载随机算法与密码模块。
export const RELIABLE_RANDOM_COMMAND_PAYLOAD_SCHEMAS = {
  create_reliable_random_session(payload) {
    const source = plainObject(payload)
    return { requestId: requestId(source.requestId), input: plainObject(source.input, '抽取配置') }
  },
  draw_reliable_random(payload) {
    const source = plainObject(payload)
    if (source.seed !== undefined) throw new Error('严格抽取的随机种子由服务端生成')
    return { sessionId: positiveInteger(source.sessionId, '抽取会话编号'), requestId: requestId(source.requestId) }
  },
  list_reliable_random_sessions: page,
  list_reliable_random_draws(payload) {
    return { ...page(payload), sessionId: positiveInteger(plainObject(payload).sessionId, '抽取会话编号') }
  },
  get_reliable_random_session: identity,
  close_reliable_random_session: identity,
  replay_reliable_random_draw: identity,
}