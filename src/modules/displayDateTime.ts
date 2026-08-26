export type DisplayClockDriver = 'mysql' | 'sqlite' | string

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function formatLocalParts(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** SQLite CURRENT_TIMESTAMP 是 UTC；MySQL TIMESTAMP 经 DATE_FORMAT 后是会话/本机时区。 */
export function parseStoredDateTime(value: string | null | undefined, driver: DisplayClockDriver = 'mysql') {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  if (/[zZ]$/.test(text) || /[+-]\d{2}:\d{2}(?::\d{2})?$/.test(text) || /[+-]\d{4}$/.test(text)) {
    const date = new Date(text)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const naive = text.includes('T') ? text : text.replace(' ', 'T')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(naive)) {
    const date = new Date(text)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const date = new Date(driver === 'sqlite' ? `${naive}Z` : naive)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDisplayDateTime(value: string | null | undefined, driver: DisplayClockDriver = 'mysql') {
  const date = parseStoredDateTime(value, driver)
  return date ? formatLocalParts(date) : `${value ?? ''}`.trim()
}
