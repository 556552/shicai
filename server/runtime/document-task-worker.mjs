import { memoryReviewCsv } from './memory-review-csv.mjs'
import { encodePersonalKnowledge, decodePersonalKnowledge } from './personal-knowledge-codec.mjs'
import { rankSearchTexts } from '../search/lexical-ranking.mjs'
import { generateReadingInsights } from './reading-insights.mjs'
import { parentPort } from 'node:worker_threads'
import { chunkSearchDocument } from '../search/chunking.mjs'
import { libraryMarkdownHtml, ATTACHMENT_URL_PATTERN } from './library-file-reading.mjs'
import { libraryHtmlLinks } from './library-file-html.mjs'
import { htmlFileOutline, markdownFileOutline } from './library-file-outline.mjs'

parentPort.on('message', ({ id, payload }) => {
  try {
    const { operation, source, html } = payload
    let result
    if (operation === 'memory-review-csv') result = memoryReviewCsv(payload.rows, payload.maxBytes)
    else if (operation === 'knowledge-encode') result = encodePersonalKnowledge(payload.payload, payload.maxBytes).serialized
    else if (operation === 'knowledge-decode') {
      const entries = decodePersonalKnowledge(payload.kind, payload.serialized)
      result = payload.validateOnly ? true : entries
    }
    else if (operation === 'chunks') result = chunkSearchDocument(payload.document, payload.config)
    else if (operation === 'lexical-ranking') result = rankSearchTexts(payload.texts, payload.terms, payload.matched, payload.limit)
    else if (operation === 'reading-insights') result = generateReadingInsights(source, payload.title)
    else if (operation === 'outline') result = html ? htmlFileOutline(source) : markdownFileOutline(source)
    else if (operation === 'links') result = libraryHtmlLinks(html ? source : libraryMarkdownHtml(source), (url) => ATTACHMENT_URL_PATTERN.test(url))
    else throw new Error('不支持的文档处理任务')
    parentPort.postMessage({ id, result })
  } catch (error) { parentPort.postMessage({ id, error: error.message }) }
})