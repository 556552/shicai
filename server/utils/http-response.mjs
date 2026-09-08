export async function readResponseWithinBudget(response, { maxBytes, signal } = {}) {
  const limit = Math.max(1, Number(maxBytes) || 1)
  const reader = response.body?.getReader?.()
  if (!reader) {
    const text = await response.text()
    if (Buffer.byteLength(text) > limit) throw new Error('响应超过字节预算')
    return text
  }
  const chunks = []
  let received = 0
  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined)
      throw signal.reason instanceof Error ? signal.reason : new Error('请求已中止')
    }
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    if (received > limit) {
      await reader.cancel().catch(() => undefined)
      throw new Error('响应超过字节预算')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, received).toString('utf8')
}

export async function discardResponseBody(response) {
  const reader = response?.body?.getReader?.()
  if (typeof response?.body?.cancel === 'function') {
    await response.body.cancel().catch(() => undefined)
    return
  }
  if (reader) await reader.cancel().catch(() => undefined)
}
