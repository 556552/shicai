import { plainObject, requiredString } from './commandSchemaUtils.mjs'

function integer(value, label, min, max, fallback) {
  const candidate = value === undefined ? fallback : value
  if ((typeof candidate !== 'number' && typeof candidate !== 'string') || candidate === '') throw new Error(`${label} 必须是整数`)
  const number = Number(candidate)
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new Error(`${label} 必须在 ${min}-${max} 之间`)
  return number
}

function runIdentity(payload) {
  const source = plainObject(payload)
  return { id: integer(source.id, '模拟记录编号', 1, Number.MAX_SAFE_INTEGER) }
}

function roundRequest(payload, parentKey) {
  const source = plainObject(payload)
  const requestId = requiredString(source.requestId, '模拟请求编号', 120)
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(requestId)) throw new Error('模拟请求编号格式不正确')
  return { [parentKey]: integer(source[parentKey], '来源报告编号', 1, Number.MAX_SAFE_INTEGER), requestId, input: plainObject(source.input, '模拟成绩') }
}

// 中文注释：创建是持久化写操作；请求编号保证网络重试复用同一份不可变报告。
export const COMPETITION_COMMAND_PAYLOAD_SCHEMAS = {
  load_competition_trend(payload) {
    const source = plainObject(payload)
    const opponentId = source.opponentId === undefined ? undefined : requiredString(source.opponentId, '追踪对手编号', 120)
    if (opponentId !== undefined && !/^[A-Za-z0-9._:-]{1,120}$/.test(opponentId)) throw new Error('追踪对手编号格式不正确')
    return { runId: integer(source.runId, '来源报告编号', 1, Number.MAX_SAFE_INTEGER),
      limit: integer(source.limit, '趋势轮次数量', 1, 50, 30),
      ...(opponentId === undefined ? {} : { opponentId }),
      ...(source.beforeRound === undefined ? {} : { beforeRound: integer(source.beforeRound, '趋势轮次游标', 1, Number.MAX_SAFE_INTEGER) }) }
  },
  advance_competition_round(payload) {
    const source = plainObject(payload)
    return { ...roundRequest(source, 'previousRunId'), intervalDays: integer(source.intervalDays, '考试间隔天数', 1, 365, 7), ...(source.config === undefined ? {} : { config: plainObject(source.config, '演化规则') }) }
  },
  compare_competition_run(payload) {
    return roundRequest(payload, 'sourceRunId')
  },
  load_competition_cohort(payload) {
    const source = plainObject(payload)
    return { runId: integer(source.runId, '来源报告编号', 1, Number.MAX_SAFE_INTEGER) }
  },
  create_competition_run(payload) {
    const source = plainObject(payload)
    const requestId = requiredString(source.requestId, '模拟请求编号', 120)
    if (!/^[A-Za-z0-9._:-]{8,120}$/.test(requestId)) throw new Error('模拟请求编号格式不正确')
    // 中文注释：分部与模型的完整校验留在独立领域，避免首屏加载模拟引擎和姓名字典。
    return { requestId, input: plainObject(source.input, '模拟配置') }
  },
  list_competition_runs(payload) {
    const source = plainObject(payload)
    return {
      limit: integer(source.limit, '每页记录数', 1, 50, 20),
      ...(source.beforeId === undefined || source.beforeId === null
        ? {}
        : { beforeId: integer(source.beforeId, '历史游标', 1, Number.MAX_SAFE_INTEGER) }),
    }
  },
  get_competition_run: runIdentity,
  delete_competition_run: runIdentity,
}