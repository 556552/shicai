export type MaterialSeriesType = 'number' | 'letters' | 'roman' | 'chinese' | 'radix' | 'list' | 'date'

export type MaterialSeriesOptions = {
  type: MaterialSeriesType
  mode: 'range' | 'count'
  start: string
  end: string
  count: string
  step: string
  direction: 'asc' | 'desc'
  prefix: string
  suffix: string
  padWidth: string
  letterMode: 'single' | 'continuous'
  case: 'lower' | 'upper'
  romanStyle: 'latin' | 'unicode'
  chineseStyle: 'ordinary' | 'financial'
  radix: 2 | 8 | 16
  listValues: string
  dateUnit: 'day' | 'week' | 'month' | 'year'
}

export const DEFAULT_MATERIAL_SERIES_OPTIONS: Readonly<MaterialSeriesOptions> = Object.freeze({
  type: 'number', mode: 'range', start: '1', end: '100', count: '100', step: '1', direction: 'asc',
  prefix: '', suffix: '', padWidth: '0', letterMode: 'single', case: 'lower', romanStyle: 'latin',
  chineseStyle: 'ordinary', radix: 16, listValues: '', dateUnit: 'day',
})

export const MATERIAL_SERIES_LIST_PRESETS = [
  { id: 'greek', label: '希腊字母', values: 'α\nβ\nγ\nδ\nε\nζ\nη\nθ\nι\nκ\nλ\nμ\nν\nξ\nο\nπ\nρ\nσ\nτ\nυ\nφ\nχ\nψ\nω' },
  { id: 'stems', label: '天干', values: '甲\n乙\n丙\n丁\n戊\n己\n庚\n辛\n壬\n癸' },
  { id: 'branches', label: '地支', values: '子\n丑\n寅\n卯\n辰\n巳\n午\n未\n申\n酉\n戌\n亥' },
] as const

export type MaterialSeriesBatchLimits = {
  offset?: string
  maxItems?: number
  maxTextLength?: number
  maxBytes?: number
  maxValueDigits?: number
}

export type MaterialSeriesBatch = {
  values: string[]
  totalCount: string
  batchCount: number
  nextOffset: string
  hasMore: boolean
  /** 范围的实际末项，不因本批大小改变。 */
  lastValue: string
  batchLastValue: string | null
  /** 仅含本批首五、末三项，不展示尚未包含在本批的范围末项。 */
  preview: string[]
  /** 实际按行保存文本的 UTF-16 长度与 UTF-8 字节数，均包含行间换行。 */
  textLength: number
  byteLength: number
}

export type MaterialSeriesPlan = {
  totalCount: string
  lastValue: string
  preview: string[]
  valueAt: (offset: string) => string
  getBatch: (limits?: MaterialSeriesBatchLimits) => MaterialSeriesBatch
}

const TEXT_BUDGET = 8 * 1024 * 1024
// eslint-disable-next-line no-control-regex -- 单行素材显式拒绝控制字符，防止保存时拆行或产生不可见内容。
const INVALID_LINE = /[\u0000-\u001f\u007f\u2028\u2029]/
const CHINESE_MAX = 9_999_999_999_999_999n
const DAY_MS = 86_400_000

function positiveLimit(value: number | undefined, fallback: number, label: string) {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${label}必须是正整数`)
  return value
}

function text(value: string, label: string, maxLength: number) {
  if (typeof value !== 'string' || value.length > maxLength) throw new Error(`${label}过长或格式不正确`)
  return value
}

function integer(value: string, label: string, maxDigits: number, minimum?: bigint) {
  const normalized = text(value, label, maxDigits + 1).trim()
  if (!/^-?\d+$/.test(normalized) || normalized.replace(/^-/, '').length > maxDigits) throw new Error(`${label}必须是十进制整数`)
  const result = BigInt(normalized)
  if (minimum !== undefined && result < minimum) throw new Error(`${label}必须${minimum === 0n ? '不小于 0' : '大于 0'}`)
  return result
}

function ordinal(value: string, options: MaterialSeriesOptions, maxDigits: number) {
  if (options.type === 'radix') {
    const input = text(value, '起止值', maxDigits + 3).trim()
    // 纯数字沿用十进制序号，避免改变既有配置；前缀与字母端点支持所选进制。
    if (/^-?\d+$/.test(input)) return integer(input, '起止值', maxDigits)
    const unsigned = input.replace(/^[+-]/, '')
    const prefix = /^0([box])/i.exec(unsigned)
    const base = prefix ? ({ b: 2, o: 8, x: 16 } as const)[prefix[1].toLowerCase() as 'b' | 'o' | 'x'] : options.radix
    const digits = prefix ? unsigned.slice(2) : unsigned
    if (!/^[\da-f]+$/i.test(digits) || digits.length > maxDigits) throw new Error('起止值必须是有效的进制整数，且不超过整数位数限制')
    let result = 0n
    for (const character of digits.toLowerCase()) {
      const digit = '0123456789abcdef'.indexOf(character)
      if (digit >= base) throw new Error(`起止值包含不适用于 ${base} 进制的字符`)
      result = result * BigInt(base) + BigInt(digit)
    }
    if (result.toString().length > maxDigits) throw new Error(`起止值超过 ${maxDigits} 位整数限制`)
    return input.startsWith('-') ? -result : result
  }
  if (options.type !== 'letters' || !/^[a-z]+$/i.test(text(value, '字母编号', maxDigits + 1).trim())) return integer(value, '起止值', maxDigits)
  const letters = value.trim().toLowerCase()
  if (letters.length > maxDigits || (options.letterMode === 'single' && letters.length !== 1)) throw new Error('单字母模式只支持 a–z')
  let result = 0n
  for (const letter of letters) result = result * 26n + BigInt(letter.charCodeAt(0) - 96)
  return result
}

function letterValue(value: bigint) {
  let remaining = value
  let result = ''
  while (remaining > 0n) {
    remaining -= 1n
    result = String.fromCharCode(97 + Number(remaining % 26n)) + result
    remaining /= 26n
  }
  return result
}

function romanValue(value: bigint, unicode: boolean) {
  const parts: Array<[bigint, string]> = [[1000n, 'M'], [900n, 'CM'], [500n, 'D'], [400n, 'CD'], [100n, 'C'], [90n, 'XC'], [50n, 'L'], [40n, 'XL'], [10n, 'X'], [9n, 'IX'], [5n, 'V'], [4n, 'IV'], [1n, 'I']]
  const symbols: Record<string, string> = { I: 'Ⅰ', V: 'Ⅴ', X: 'Ⅹ', L: 'Ⅼ', C: 'Ⅽ', D: 'Ⅾ', M: 'Ⅿ' }
  let remaining = value
  let result = ''
  for (const [amount, symbol] of parts) {
    // 一至十二使用 Unicode 标准合字；更大值先组合十、百、千，再合并末段。
    if (unicode && remaining > 0n && remaining <= 12n) { result += String.fromCharCode(0x2160 + Number(remaining) - 1); break }
    while (remaining >= amount) {
      result += unicode ? symbol.replace(/[IVXLCDM]/g, (letter) => symbols[letter]) : symbol
      remaining -= amount
    }
  }
  return result
}

function chineseValue(value: bigint, financial: boolean) {
  if (value === 0n) return '零'
  const digits = financial ? '零壹贰叁肆伍陆柒捌玖' : '零一二三四五六七八九'
  const units = financial ? ['仟', '佰', '拾', ''] : ['千', '百', '十', '']
  const groups: number[] = []
  let remaining = value < 0n ? -value : value
  while (remaining) { groups.push(Number(remaining % 10_000n)); remaining /= 10_000n }
  let result = ''
  let gap = false
  for (let groupIndex = groups.length - 1; groupIndex >= 0; groupIndex -= 1) {
    const group = groups[groupIndex]
    if (!group) { if (result) gap = true; continue }
    if (result && (gap || group < 1000)) result += digits[0]
    let part = ''
    let zero = false
    for (const [index, divisor] of [1000, 100, 10, 1].entries()) {
      const digit = Math.floor(group / divisor) % 10
      if (digit) {
        if (zero) part += digits[0]
        part += digits[digit] + units[index]
        zero = false
      } else if (part) zero = true
    }
    result += part + ['', '万', '亿', '兆'][groupIndex]
    gap = false
  }
  // 普通数字只有全文开头的「一十」省略一；大写数字不按金额格式补元、角、分。
  if (!financial) result = result.replace(/^一十/, '十')
  return (value < 0n ? '负' : '') + result
}

type CalendarDate = { year: number; month: number; day: number; ordinal: bigint; iso: string }

function calendarDate(value: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) throw new Error('日期必须是 0001–9999 年的 YYYY-MM-DD')
  const parsed = new Date(`${value}T00:00:00.000Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error('日期不存在，请检查月份、日期和闰年')
  return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate(), ordinal: BigInt(parsed.getTime() / DAY_MS), iso: value }
}

function monthDays(year: number, month: number) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

function datePosition(date: CalendarDate, unit: MaterialSeriesOptions['dateUnit']) {
  if (unit === 'month') return BigInt((date.year - 1) * 12 + date.month - 1)
  if (unit === 'year') return BigInt(date.year)
  return date.ordinal
}

function dateValue(start: CalendarDate, position: bigint, unit: MaterialSeriesOptions['dateUnit']) {
  if (unit === 'day' || unit === 'week') {
    if (position < -719162n || position > 2932896n) throw new Error('日期序列超出 0001–9999 年')
    // 日期域最多约 365 万天；边界验证后转 Number，整数与 UTC 午夜均精确，不受 DST 影响。
    return new Date(Number(position) * DAY_MS).toISOString().slice(0, 10)
  }
  if (unit === 'month' ? position < 0n || position > 119987n : position < 1n || position > 9999n) throw new Error('日期序列超出 0001–9999 年')
  const year = unit === 'month' ? Number(position / 12n) + 1 : Number(position)
  const month = unit === 'month' ? Number(position % 12n) + 1 : start.month
  // 按起始日锚定：1/31 → 2/28 → 3/31，不把一次月底夹取传播到后续月份。
  const day = Math.min(start.day, monthDays(year, month))
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** 只准备数学计划与最多八条首尾预览；界面按键不会展开整个范围。 */
export function prepareMaterialSeries(options: MaterialSeriesOptions, requestedLimits: MaterialSeriesBatchLimits = {}): MaterialSeriesPlan {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('请填写序列配置')
  const config = { ...options }
  const limits = { ...requestedLimits }
  const choices: Array<[unknown, readonly unknown[]]> = [
    [config.type, ['number', 'letters', 'roman', 'chinese', 'radix', 'list', 'date']],
    [config.mode, ['range', 'count']], [config.direction, ['asc', 'desc']],
    [config.case, ['lower', 'upper']], [config.letterMode, ['single', 'continuous']],
    [config.romanStyle, ['latin', 'unicode']], [config.chineseStyle, ['ordinary', 'financial']],
    [config.radix, [2, 8, 16]], [config.dateUnit, ['day', 'week', 'month', 'year']],
  ]
  if (choices.some(([value, allowed]) => !allowed.includes(value))) throw new Error('序列类型或格式选项不支持')
  const maxDigits = positiveLimit(limits.maxValueDigits, 1024, '整数位数限制')
  const maxText = positiveLimit(limits.maxTextLength, TEXT_BUDGET, '文本容量')
  const maxBytes = positiveLimit(limits.maxBytes, TEXT_BUDGET, '字节容量')
  const prefix = text(config.prefix, '前缀', maxText)
  const suffix = text(config.suffix, '后缀', maxText)
  if (INVALID_LINE.test(prefix) || INVALID_LINE.test(suffix)) throw new Error('前缀和后缀不能含换行或控制字符')
  const width = integer(config.padWidth, '补零位数', maxDigits, 0n)
  if (width > BigInt(maxDigits)) throw new Error(`补零位数最多 ${maxDigits} 位`)
  if (width && config.type !== 'number' && config.type !== 'radix') throw new Error('补零只适用于数字和进制序列')
  const step = integer(config.step, '步长', maxDigits, 1n)
  const signedStep = config.direction === 'desc' ? -step : step
  const list = config.type === 'list'
    ? text(config.listValues, '自定义列表', maxText).trim().split(/\r\n|\r|\n/).map((entry) => entry.trim()) : []
  if (config.type === 'list' && list.some((entry) => !entry || INVALID_LINE.test(entry))) throw new Error('自定义列表每行一条，不能包含空行或控制字符')
  const startDate = config.type === 'date' ? calendarDate(config.start) : null
  const first = startDate ? datePosition(startDate, config.dateUnit) : ordinal(config.start, config, maxDigits)
  const increment = config.type === 'date' && config.dateUnit === 'week' ? signedStep * 7n : signedStep
  const endDate = config.type === 'date' && config.mode === 'range' ? calendarDate(config.end) : null
  const end = config.mode === 'range' ? (endDate ? datePosition(endDate, config.dateUnit) : ordinal(config.end, config, maxDigits)) : null
  if (end !== null && (config.direction === 'asc' ? end < first : end > first)) throw new Error('结束值与递增或递减方向不一致')
  if (startDate && endDate && (config.direction === 'asc' ? endDate.iso < startDate.iso : endDate.iso > startDate.iso)) throw new Error('结束日期与递增或递减方向不一致')
  let total = end === null ? integer(config.count, '生成条数', maxDigits, 1n) : (end > first ? end - first : first - end) / (increment > 0n ? increment : -increment) + 1n
  const rawValue = (offset: bigint) => {
    const value = first + increment * offset
    if (startDate) return dateValue(startDate, value, config.dateUnit)
    if (config.type === 'letters') return letterValue(value)
    if (config.type === 'roman') return romanValue(value, config.romanStyle === 'unicode')
    if (config.type === 'chinese') return chineseValue(value, config.chineseStyle === 'financial')
    if (config.type === 'list') return list[Number(value - 1n)]
    const digits = (value < 0n ? -value : value).toString(config.type === 'radix' ? config.radix : 10).padStart(Number(width), '0')
    return (value < 0n ? '-' : '') + digits
  }
  if (endDate) {
    const last = rawValue(total - 1n)
    if (config.direction === 'asc' ? last > endDate.iso : last < endDate.iso) total -= 1n
  }
  const last = first + increment * (total - 1n)
  const inBounds = (value: bigint) => {
    if (config.type === 'letters') return value >= 1n && (config.letterMode !== 'single' || value <= 26n)
    if (config.type === 'roman') return value >= 1n && value <= 3999n
    if (config.type === 'chinese') return value >= -CHINESE_MAX && value <= CHINESE_MAX
    if (config.type === 'list') return value >= 1n && value <= BigInt(list.length)
    return true
  }
  if (![first, last, ...(end !== null ? [end] : [])].every(inBounds)) throw new Error(
    config.type === 'roman' ? '标准罗马数字范围为 1–3999' : config.type === 'chinese' ? '中文数字绝对值最多 9999999999999999（万、亿、兆）'
      : config.type === 'list' ? '自定义列表索引超出条目范围，列表不会循环' : '字母编号须大于 0，单字母模式最多 26',
  )
  if (config.type !== 'date' && [first, last].some((value) => value.toString().replace(/^-/, '').length > maxDigits)) throw new Error(`生成值超过 ${maxDigits} 位整数限制`)
  const encoder = new TextEncoder()
  const valueAtIndex = (offset: bigint) => {
    if (offset < 0n || offset >= total) throw new Error('序列位置超出范围')
    let value = rawValue(offset)
    if (['letters', 'roman', 'radix'].includes(config.type)) value = config.case === 'upper' ? value.toUpperCase() : value.toLowerCase()
    value = (prefix + value + suffix).trim()
    if (!value || INVALID_LINE.test(value)) throw new Error('生成素材不能为空或包含换行、控制字符')
    return value
  }
  const previewOffsets: bigint[] = []
  for (let index = 0n; index < 5n && index < total; index += 1n) previewOffsets.push(index)
  for (let index = total > 3n ? total - 3n : 0n; index < total; index += 1n) if (!previewOffsets.includes(index)) previewOffsets.push(index)
  const preview = previewOffsets.map(valueAtIndex)
  const lastValue = valueAtIndex(total - 1n)
  // 跨负数与正数的范围总数可能比端点多一位；继续位置仍须完整可访问。
  const offsetDigits = Math.max(maxDigits, total.toString().length)
  if (preview.some((value) => value.length > maxText || encoder.encode(value).length > maxBytes)) throw new Error('单条素材超过文本或字节容量，请缩短前后缀或补零位数')
  return {
    totalCount: total.toString(), lastValue, preview: [...preview],
    valueAt: (offset) => valueAtIndex(integer(offset, '序列位置', offsetDigits, 0n)),
    getBatch: (batchLimits = {}) => {
      const maxItems = positiveLimit(batchLimits.maxItems ?? limits.maxItems, 5000, '每批条数')
      const textBudget = positiveLimit(batchLimits.maxTextLength ?? limits.maxTextLength, TEXT_BUDGET, '文本容量')
      const byteBudget = positiveLimit(batchLimits.maxBytes ?? limits.maxBytes, TEXT_BUDGET, '字节容量')
      let offset = integer(batchLimits.offset ?? limits.offset ?? '0', '序列位置', offsetDigits, 0n)
      if (offset > total) throw new Error('序列位置超出范围')
      const values: string[] = []
      let textLength = 0
      let byteLength = 0
      while (offset < total && values.length < maxItems) {
        const value = valueAtIndex(offset)
        const bytes = encoder.encode(value).length
        const separator = values.length ? 1 : 0
        if (value.length > textBudget || bytes > byteBudget) throw new Error('单条素材超过本批文本或字节容量')
        if (textLength + value.length + separator > textBudget || byteLength + bytes + separator > byteBudget) break
        values.push(value)
        textLength += value.length + separator
        byteLength += bytes + separator
        offset += 1n
      }
      const batchPreview = values.slice(0, 5).concat(values.slice(Math.max(5, values.length - 3)))
      return { values, totalCount: total.toString(), batchCount: values.length, nextOffset: offset.toString(), hasMore: offset < total, lastValue, batchLastValue: values.at(-1) ?? null, preview: batchPreview, textLength, byteLength }
    },
  }
}

export function buildMaterialSeries(options: MaterialSeriesOptions, limits: MaterialSeriesBatchLimits = {}): MaterialSeriesBatch {
  return prepareMaterialSeries(options, limits).getBatch(limits)
}