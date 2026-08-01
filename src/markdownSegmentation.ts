const MARKDOWN_SEGMENT_TARGET_CHARS = 64 * 1024

export function segmentMarkdownSource(source: string, targetChars = MARKDOWN_SEGMENT_TARGET_CHARS) {
  if (source.length <= targetChars || /\[\^[^\]]+\]|^\s*\[[^\]]+\]:/m.test(source)) return [source]
  const segments: string[] = []
  let start = 0
  let cursor = 0
  let fence: { marker: string; length: number } | null = null
  while (cursor < source.length) {
    const lineEnd = source.indexOf('\n', cursor)
    const end = lineEnd < 0 ? source.length : lineEnd + 1
    const line = source.slice(cursor, lineEnd < 0 ? source.length : lineEnd)
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = { marker: marker[0], length: marker.length }
      else if (marker[0] === fence.marker && marker.length >= fence.length) fence = null
    }
    if (!fence && !line.trim() && end - start >= targetChars) {
      segments.push(source.slice(start, end))
      start = end
    }
    cursor = end
  }
  if (start < source.length) segments.push(source.slice(start))
  return segments.length > 1 ? segments : [source]
}
