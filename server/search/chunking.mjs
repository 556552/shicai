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
  for (const part of text.split(/((?:\r\n|\r(?!\n)|(?<!\r)\n){2,})/)) {
    const startOffset = cursor
    cursor += part.length
    if (!part.trim() || /^\n+$/.test(part)) continue
    const match = part.trim().match(HEADING_PATTERN)
    if (match) heading = match[2].trim()
    segments.push({ text: part.trim(), heading,
      startOffset: startOffset + part.length - part.trimStart().length,
      endOffset: cursor - (part.length - part.trimEnd().length) })
  }
  return segments
}

function splitOversizedSegment(segment, maximumTokens, overlapTokens) {
  if (estimateSearchTokens(segment.text) <= maximumTokens) return [segment]
  const charsPerToken = Math.max(1, segment.text.length / Math.max(1, estimateSearchTokens(segment.text)))
  const windowSize = Math.max(1, Math.floor(maximumTokens * charsPerToken))
  const overlapSize = Math.min(windowSize - 1, Math.floor(overlapTokens * charsPerToken))
  const chunks = []
  let offset = 0
  while (offset < segment.text.length) {
    let end = Math.min(segment.text.length, offset + windowSize)
    // 混合语言的局部 token 密度可能高于全段估计，二分收紧窗口以落实上限。
    if (estimateSearchTokens(segment.text.slice(offset, end)) > maximumTokens) {
      let low = offset + 1
      let high = end
      while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        if (estimateSearchTokens(segment.text.slice(offset, middle)) <= maximumTokens) low = middle
        else high = middle - 1
      }
      end = low
    }
    if (end < segment.text.length && /[\uDC00-\uDFFF]/.test(segment.text[end])) end -= 1
    if (end < segment.text.length) {
      const boundary = segment.text.slice(offset, end).search(/[。！？!?；;\n][^。！？!?；;\n]*$/u)
      if (boundary >= Math.floor(windowSize * 0.55)) end = offset + boundary + 1
    }
    const raw = segment.text.slice(offset, end)
    const text = raw.trim()
    if (text) {
      chunks.push({
        text,
        heading: segment.heading,
        startOffset: segment.startOffset + offset + raw.length - raw.trimStart().length,
        endOffset: segment.startOffset + end - (raw.length - raw.trimEnd().length),
      })
    }
    if (end >= segment.text.length) break
    let nextOffset = Math.max(offset + 1, end - overlapSize)
    // 局部窗口收紧后，重叠也按实际 token 收紧，避免退化成每个字符重复分块。
    if (estimateSearchTokens(segment.text.slice(nextOffset, end)) > overlapTokens) {
      let high = end
      while (nextOffset < high) {
        const middle = Math.floor((nextOffset + high) / 2)
        if (estimateSearchTokens(segment.text.slice(middle, end)) > overlapTokens) nextOffset = middle + 1
        else high = middle
      }
    }
    offset = nextOffset
    if (/[\uDC00-\uDFFF]/.test(segment.text[offset])) offset += 1
  }
  return chunks
}

export function normalizedSearchChunkConfig(config) {
  const targetTokens = Math.max(40, Number(config.targetChunkTokens) || 480)
  const maximumTokens = Math.max(targetTokens, Number(config.maximumChunkTokens) || 720)
  const overlapTokens = Math.max(0, Math.min(maximumTokens - 1, Number(config.overlapTokens) || 0))
  return { targetTokens, maximumTokens, overlapTokens }
}

export function chunkSearchDocument(document, config) {
  // 保留原始换行和缩进，偏移始终对应源正文而非规范化后的副本。
  const body = `${document?.body ?? ''}`
  if (!body.trim()) return []
  const { targetTokens, maximumTokens, overlapTokens } = normalizedSearchChunkConfig(config)
  const segments = structuralSegments(body).flatMap((segment) =>
    splitOversizedSegment(segment, maximumTokens, overlapTokens))
  const chunks = []
  let current = null
  for (const segment of segments) {
    const tokens = estimateSearchTokens(segment.text)
    const combinedText = current ? body.slice(current.startOffset, segment.endOffset) : segment.text
    const combinedTokens = current ? estimateSearchTokens(combinedText) : tokens
    if (current && combinedTokens > targetTokens) {
      chunks.push(current)
      current = null
    }
    if (!current) {
      current = { ...segment, tokenCount: tokens }
    } else {
      current.text = combinedText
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
