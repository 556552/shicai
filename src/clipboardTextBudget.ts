const DEFAULT_MAX_RICH_HTML_BYTES = 8 * 1024 * 1024
export const MAX_RICH_HTML_BYTES = Math.max(
  64 * 1024,
  Number(import.meta.env.VITE_RICH_PASTE_MAX_HTML_BYTES) || DEFAULT_MAX_RICH_HTML_BYTES,
)

export function clipboardTextExceedsBudget(value: string, maxBytes = MAX_RICH_HTML_BYTES) {
  const limit = Math.max(0, maxBytes)
  if (!value || !limit) return false
  // 长度已超过字节上限时 UTF-8 必然超限，避免先为超大字符串分配 Blob。
  if (value.length > limit) return true
  return new Blob([value]).size > limit
}