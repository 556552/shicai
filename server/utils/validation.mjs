export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function objectOrEmpty(value) {
  return isPlainObject(value) ? value : {}
}

export function allowedValue(value, allowedValues, fallback) {
  return allowedValues.includes(value) ? value : fallback
}

// 中文注释：备份时间戳来自外部文件，逐条校验格式与范围；异常值返回 null 由调用方回退，
// 避免单条脏数据让整个恢复失败，也避免 SQLite 存入无法参与日期运算的脏字符串。
export function normalizedBackupDateTime(value) {
  const text = `${value ?? ''}`.trim().replace('T', ' ').replace(/Z$/, '').trim()
  const padded = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? `${text} 00:00:00`
    : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)
      ? `${text}:00`
      : text.slice(0, 19)
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(padded)
  if (!match) return null
  const [year, month, day, hours, minutes, seconds] = match.slice(1).map(Number)
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || hours > 23 || minutes > 59 || seconds > 59) {
    return null
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day < 1 || day > daysInMonth) return null
  return padded
}
