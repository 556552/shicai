const HEADING_PATTERN = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/
const CJK_PATTERN = /[\u3400-\u9fff\uf900-\ufaff]/u

export function estimateSearchTokens(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return 0
  let cjk = 0
  let latinWords = 0
  let inWord = false
  for (const char of text) {
    if (CJK_PATTERN.test(char)) {
      cjk += 1
      inWord = false
      continue
    }
    if (/[\p{L}\p{N}_]/u.test(char)) {
      if (!inWord) latinWords += 1
      inWord = true
    } else {
      inWord = false
    }
  }
  return cjk + latinWords + Math.ceil(Math.max(0, text.length - cjk) / 20)
}

function structuralSegments(text) {
  const segments = []
  let heading = ''
  let cursor = 0
  for (const part of text.split(/(\n{2,})/)) {
    const startOffset = cursor
    cursor += part.length
    if (!part.trim() || /^\n+$/.test(part)) continue
    const match = part.trim().match(HEADING_PATTERN)
    if (match) heading = match[2].trim()
    segments.push({ text: part.trim(), heading, startOffset, endOffset: cursor })
  }
  return segments
}

function splitOversizedSegment(segment, maximumTokens, overlapTokens) {
  if (estimateSearchTokens(segment.text) <= maximumTokens) return [segment]
  const charsPerToken = Math.max(1, segment.text.length / Math.max(1, estimateSearchTokens(segment.text)))
  const windowSize = Math.max(160, Math.floor(maximumTokens * charsPerToken))
  const overlapSize = Math.min(windowSize - 1, Math.floor(overlapTokens * charsPerToken))
  const chunks = []
  let offset = 0
  while (offset < segment.text.length) {
    let end = Math.min(segment.text.length, offset + windowSize)
    if (end < segment.text.length) {
      const boundary = segment.text.slice(offset, end).search(/[。！？!?；;\n][^。！？!?；;\n]*$/u)
      if (boundary >= Math.floor(windowSize * 0.55)) end = offset + boundary + 1
    }
    const text = segment.text.slice(offset, end).trim()
    if (text) {
      chunks.push({
        text,
        heading: segment.heading,
        startOffset: segment.startOffset + offset,
        endOffset: segment.startOffset + end,
      })
    }
    if (end >= segment.text.length) break
    offset = Math.max(offset + 1, end - overlapSize)
  }
  return chunks
}

export function chunkSearchDocument(document, config) {
  const body = `${document?.body ?? ''}`.replace(/\r\n?/g, '\n').trim()
  if (!body) return []
  const targetTokens = Math.max(40, Number(config.targetChunkTokens) || 480)
  const maximumTokens = Math.max(targetTokens, Number(config.maximumChunkTokens) || 720)
  const overlapTokens = Math.max(0, Math.min(maximumTokens - 1, Number(config.overlapTokens) || 0))
  const segments = structuralSegments(body).flatMap((segment) =>
    splitOversizedSegment(segment, maximumTokens, overlapTokens))
  const chunks = []
  let current = null
  for (const segment of segments) {
    const tokens = estimateSearchTokens(segment.text)
    const combinedTokens = (current?.tokenCount ?? 0) + tokens
    if (current && combinedTokens > targetTokens) {
      chunks.push(current)
      current = null
    }
    if (!current) {
      current = { ...segment, tokenCount: tokens }
    } else {
      current.text = `${current.text}\n\n${segment.text}`
      current.endOffset = segment.endOffset
      current.tokenCount = combinedTokens
      if (!current.heading) current.heading = segment.heading
    }
  }
  if (current) chunks.push(current)
  return chunks.map((chunk, ordinal) => ({
    ...chunk,
    ordinal,
    embeddingText: [document.title, chunk.heading, chunk.text, document.metadataText]
      .map((value) => `${value ?? ''}`.trim())
      .filter(Boolean)
      .join('\n'),
  }))
}
