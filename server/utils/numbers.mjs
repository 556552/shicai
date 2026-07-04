// 中文注释：是什么：从环境变量读取数字配置；为什么：部署配置经常需要整数、范围和默认值约束；用处：统一处理端口、容量、水位等运行时参数；目的：避免无效环境变量导致服务启动异常。
export function readNumberEnv(name, fallback, options = {}) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback

  const value = Number(raw)
  const min = options.min ?? Number.NEGATIVE_INFINITY
  const max = options.max ?? Number.POSITIVE_INFINITY
  const normalized = options.integer ? Math.trunc(value) : value
  if (!Number.isFinite(value) || normalized < min || normalized > max) {
    console.warn(`[config] ${name}=${raw} 无效，已使用默认值 ${fallback}`)
    return fallback
  }
  return normalized
}

// 中文注释：是什么：把未知输入转成有限数字；为什么：接口 payload 和数据库字段可能带来字符串、空值或异常对象；用处：分页、权重、统计等数值归一化；目的：让调用方明确处理无效数字。
export function safeNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

// 中文注释：是什么：把未知输入转成可选有限数字；为什么：部分旧逻辑用 undefined 表示数字缺失；用处：保持随机引擎的空值语义不变；目的：复用数字解析但避免改变调用方行为。
export function safeOptionalNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}

// 中文注释：是什么：分页 limit 归一化；为什么：列表接口需要默认值、正整数和最大值保护；用处：素材、历史、背景等分页查询；目的：集中控制分页参数边界。
export function pageLimit(value, fallback, max) {
  const limit = Math.trunc(safeNumber(value) ?? NaN)
  if (!Number.isFinite(limit) || limit <= 0) return fallback
  return Math.min(max, limit)
}

// 中文注释：是什么：分页 offset 归一化；为什么：接口传入的 offset 可能为空、负数或非数字；用处：列表接口统一偏移量处理；目的：避免 SQL OFFSET 获得非法值。
export function pageOffset(value) {
  const offset = Math.trunc(safeNumber(value) ?? NaN)
  return Number.isFinite(offset) && offset > 0 ? offset : 0
}

// 中文注释：是什么：把输入转成非负整数；为什么：导入统计、尺寸、优先级等字段需要容错落零；用处：写入数据库前统一清洗数字；目的：降低重复的 Math.floor/Number.isFinite 判断。
export function numberOrZero(value) {
  const number = safeNumber(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

// 中文注释：是什么：把输入限制为有上限的正整数；为什么：批量查询和日志列表必须防止过大的 limit；用处：操作日志、回收站、队列批次等数量参数；目的：统一正整数边界处理。
export function boundedPositiveInteger(value, fallback, max) {
  const number = safeNumber(value)
  const safeFallback = Math.min(max, Math.max(1, Math.floor(safeNumber(fallback) ?? 1)))
  if (!Number.isFinite(number)) return safeFallback
  return Math.min(max, Math.max(1, Math.floor(number)))
}

// 中文注释：是什么：格式化字节数；为什么：运维状态和导入容量提示需要人类可读文本；用处：磁盘、水位、备份大小等提示；目的：保持容量文案格式一致。
export function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)}GB`
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)}MB`
  if (value >= 1024) return `${(value / 1024).toFixed(1)}KB`
  return `${value}B`
}
