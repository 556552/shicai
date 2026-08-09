const PAGE_CURSOR_VERSION = 1

export function encodePageCursor({ kind, sortMode, values, offset, total }) {
  const payload = {
    v: PAGE_CURSOR_VERSION,
    k: `${kind}`,
    s: `${sortMode}`,
    p: values,
    o: Math.max(0, Math.floor(Number(offset) || 0)),
    t: Math.max(0, Math.floor(Number(total) || 0)),
  }
  return Buffer.from(JSON.stringify(payload)).toString('base64url')
}

export function decodePageCursor(value, { kind, sortMode, valueCount }) {
  const cursor = `${value ?? ''}`.trim()
  if (!cursor) return null
  let payload
  try { payload = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) } catch { throw new Error('分页游标无效') }
  if (
    payload?.v !== PAGE_CURSOR_VERSION ||
    payload.k !== kind ||
    payload.s !== sortMode ||
    !Array.isArray(payload.p) ||
    payload.p.length !== valueCount ||
    !Number.isSafeInteger(payload.o) ||
    payload.o < 0 ||
    !Number.isSafeInteger(payload.t) ||
    payload.t < 0
  ) {
    throw new Error('分页游标与当前查询不匹配')
  }
  return { values: payload.p, offset: payload.o, total: payload.t }
}

// 按 ORDER BY 的完整稳定元组构造键集分页条件，最后一列必须是唯一 ID。
export function pageCursorSeek(columns, values) {
  const params = []
  const branches = columns.map((column, index) => {
    const equalities = columns.slice(0, index).map((previous, previousIndex) => {
      params.push(values[previousIndex])
      return `${previous.expression} = ?`
    })
    params.push(values[index])
    const comparison = `${column.expression} ${column.direction === 'asc' ? '>' : '<'} ?`
    return `(${[...equalities, comparison].join(' AND ')})`
  })
  return { sql: `AND (${branches.join(' OR ')})`, params }
}
