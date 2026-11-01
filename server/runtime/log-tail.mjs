const READ_BYTES = 64 * 1024

/** 从文件尾按块找完整行；行数够了就停止I/O，UTF-8只在完整行边界解码。 */
export async function readLogTail(handle, size, maxBytes, maxLines) {
  const start = Math.max(0, size - maxBytes)
  const lines = []
  let position = size, bytesRead = 0, fragments = [], fragmentBytes = 0, terminated = false
  const append = (part) => { if (part.length) { fragments.push(part); fragmentBytes += part.length } }
  const complete = () => {
    let line = fragments.length === 1 ? fragments[0] : Buffer.concat(fragments.reverse(), fragmentBytes)
    if (terminated && line.at(-1) === 13) line = line.subarray(0, -1)
    if (line.length) lines.push(line.toString('utf8'))
    fragments = []
    fragmentBytes = 0
  }
  while (position > start && lines.length < maxLines) {
    const nextPosition = Math.max(start, position - READ_BYTES)
    const buffer = Buffer.allocUnsafe(position - nextPosition)
    const result = await handle.read(buffer, 0, buffer.length, nextPosition)
    bytesRead += result.bytesRead
    position = nextPosition
    let end = result.bytesRead
    for (let index = end - 1; index >= 0; index -= 1) {
      if (buffer[index] !== 10) continue
      append(buffer.subarray(index + 1, end))
      complete()
      terminated = true
      end = index
      if (lines.length >= maxLines) break
    }
    if (lines.length < maxLines) append(buffer.subarray(0, end))
  }
  // 字节预算截断的第一行按原规则丢弃；只有真正文件开头才是完整行。
  if (position === 0 && lines.length < maxLines) complete()
  return { lines: lines.reverse(), bytesRead }
}