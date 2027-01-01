const textBytes = new WeakMap<object, { value: string; size: number }>()
const encoder = new TextEncoder()
const jsonBytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength

/** 与 Worker 的完整 JSON 预算一致。长正文单独计量，只把空字符串占位写入临时估算对象。 */
export function offlineSnapshotSize(record: { data?: unknown }, limit: number) {
  let bytes = 32
  const data = record.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) return bytes + jsonBytes(record)
  const compact = { ...data } as Record<string, unknown>
  for (const key of ['items', 'quoteItems']) {
    const rows = compact[key]
    if (!Array.isArray(rows)) continue
    let copy: unknown[] | undefined
    for (let i = 0; i < rows.length; i++) {
      const row: unknown = rows[i]
      if (!row || typeof row !== 'object' || !('value' in row)) continue
      const value = row.value
      if (typeof value !== 'string' || value.length < 4096) continue
      if (bytes + value.length > limit) return Infinity
      const cached = textBytes.get(row)
      if (cached?.value === value) bytes += cached.size
      else {
        let size = 0
        // 限制中间字符串大小，不能在代理对之间切分，否则 JSON 会额外转义。
        for (let start = 0; start < value.length;) {
          let end = Math.min(start + 65536, value.length)
          if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--
          size += jsonBytes(value.slice(start, end)) - 2
          if (bytes + size > limit) return Infinity
          start = end
        }
        textBytes.set(row, { value, size })
        bytes += size
      }
      if (bytes > limit) return Infinity
      copy ??= rows.slice()
      copy[i] = { ...row, value: '' }
    }
    if (copy) compact[key] = copy
  }
  return bytes + jsonBytes({ ...record, data: compact })
}