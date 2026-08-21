import { strFromU8, unzip, type Unzipped, type UnzipFileInfo } from 'fflate'
import {
  documentSourceType,
  normalizeDocumentText,
  type DocumentSourceType,
  type DocumentSplitMode,
} from './documentImport'
import { htmlToMarkdown, richClipboardResult } from './richClipboard'

export type DocumentSourceMetadata = {
  sourceType: DocumentSourceType
  sourceFileName: string
  sourceUrl: string | null
  requestedUrl?: string | null
  author: string | null
  publishedAt: string | null
  fileModifiedAt?: string | null
  capturedAt: string
  title: string
  snapshotFormat: 'markdown' | 'text'
}

export type ReadableImportDocument = {
  fileName: string
  content: string
  metadata: DocumentSourceMetadata
  readingMode: boolean
  preferredSplitMode?: DocumentSplitMode
}

export type FetchedWebDocument = {
  url: string
  finalUrl: string
  contentType: string
  html: string
  fetchedAt: string
}

const DEFAULT_MAX_EXPANDED_BYTES = 64 * 1024 * 1024
const MAX_EXPANDED_BYTES = configuredPositiveInteger(
  import.meta.env.VITE_DOCUMENT_READER_MAX_EXPANDED_BYTES,
  DEFAULT_MAX_EXPANDED_BYTES,
)
const ARCHIVE_TEXT_FILE_PATTERN = /\.(?:xml|rels|opf|ncx|xhtml|html|htm)$/i
const archivePathIndexes = new WeakMap<object, Map<string, string>>()

export async function readClipboardImportDocument(
  clipboard: Pick<Clipboard, 'read' | 'readText'> = navigator.clipboard,
): Promise<ReadableImportDocument> {
  let html = ''
  let plain = ''
  if (typeof clipboard.read === 'function') {
    try {
      const items = await clipboard.read()
      for (const item of items) {
        if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text()
        if (item.types.includes('text/plain')) plain = await (await item.getType('text/plain')).text()
      }
    } catch {
      // 没有 HTML 读取权限时退回纯文本，导入不能因此中断。
    }
  }
  if (!plain.trim() && typeof clipboard.readText === 'function') {
    plain = await clipboard.readText()
  }
  const rich = richClipboardResult({
    getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plain : '',
  })
  const content = normalizeDocumentText(rich.text || plain)
  if (!content) throw new Error('剪贴板没有可导入的文本内容')
  return {
    fileName: '剪贴板.md',
    content,
    metadata: localSourceMetadata('剪贴板.md', html.trim() ? 'html' : 'markdown', Date.now(), '剪贴板'),
    readingMode: true,
  }
}

export function readableDocumentFromClipboardText(html: string, plain: string): ReadableImportDocument {
  const rich = richClipboardResult({
    getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plain : '',
  })
  const content = normalizeDocumentText(rich.text || plain)
  if (!content) throw new Error('剪贴板没有可导入的文本内容')
  return {
    fileName: '剪贴板.md',
    content,
    metadata: localSourceMetadata('剪贴板.md', html.trim() ? 'html' : 'markdown', Date.now(), '剪贴板'),
    readingMode: true,
  }
}

export async function readImportDocument(file: File): Promise<ReadableImportDocument> {
  const sourceType = documentSourceType(file.name)
  if (sourceType === 'docx') return readDocxDocument(new Uint8Array(await file.arrayBuffer()), file.name, file.lastModified)
  if (sourceType === 'epub') return readEpubDocument(new Uint8Array(await file.arrayBuffer()), file.name, file.lastModified)
  if (/\.xlsx$/i.test(file.name)) return readSpreadsheetDocument(file)
  if (sourceType === 'html') {
    return readHtmlDocument(await file.text(), {
      fileName: file.name,
      sourceType,
      fileModifiedAt: fileDate(file.lastModified),
    })
  }
  const rawText = await file.text()
  const structured = /\.(?:json|csv|tsv)$/i.test(file.name)
  const structuredRows = /\.json$/i.test(file.name)
    ? jsonDocumentRows(rawText)
    : /\.(?:csv|tsv)$/i.test(file.name)
      ? delimitedDocumentRows(rawText, /\.tsv$/i.test(file.name) ? '\t' : ',')
      : []
  const content = normalizeDocumentText(
    structured ? structuredRows.join('\n---\n') : rawText,
  )
  if (!content) throw new Error('文档没有可导入的文本内容')
  return {
    fileName: file.name,
    content,
    metadata: localSourceMetadata(file.name, sourceType, file.lastModified, fileBaseName(file.name)),
    readingMode: false,
    preferredSplitMode: structuredRows.length ? 'separator' : undefined,
  }
}

async function readSpreadsheetDocument(file: File): Promise<ReadableImportDocument> {
  const { default: readWorkbook } = await import('read-excel-file/browser')
  const sheets = await readWorkbook(file)
  const rows = sheets.flatMap(({ sheet, data }) => data
    .map((row) => row.map(spreadsheetCellText).filter(Boolean).join('\t').trim())
    .filter(Boolean)
    .map((row) => sheets.length > 1 ? `[${sheet}]\t${row}` : row))
  if (!rows.length) throw new Error('XLSX 没有可导入的单元格内容')
  return {
    fileName: file.name,
    content: rows.join('\n---\n'),
    metadata: localSourceMetadata(file.name, 'text', file.lastModified, fileBaseName(file.name)),
    readingMode: false,
    preferredSplitMode: 'separator',
  }
}

export async function readDocxDocument(
  data: Uint8Array,
  fileName: string,
  lastModified = 0,
): Promise<ReadableImportDocument> {
  const archive = await unzipTextArchive(data)
  const documentXml = archiveText(archive, 'word/document.xml')
  if (!documentXml) throw new Error('DOCX 缺少正文内容')
  const coreXml = archiveText(archive, 'docProps/core.xml')
  const relationships = wordHyperlinkRelationships(archiveText(archive, 'word/_rels/document.xml.rels'))
  const title = xmlElementText(coreXml, 'title') || fileBaseName(fileName)
  const content = normalizeDocumentText(wordDocumentMarkdown(documentXml, relationships, title))
  if (!content) throw new Error('DOCX 没有可导入的文本内容')
  const identifier = xmlElementText(coreXml, 'identifier')
  return {
    fileName,
    content,
    metadata: {
      ...localSourceMetadata(fileName, 'docx', lastModified, title),
      sourceUrl: httpUrlOrNull(identifier),
      author: nullableText(xmlElementText(coreXml, 'creator') || xmlElementText(coreXml, 'lastModifiedBy')),
      publishedAt: normalizedDate(xmlElementText(coreXml, 'created') || xmlElementText(coreXml, 'modified')),
      snapshotFormat: 'markdown',
    },
    readingMode: true,
  }
}

export async function readEpubDocument(
  data: Uint8Array,
  fileName: string,
  lastModified = 0,
): Promise<ReadableImportDocument> {
  const archive = await unzipTextArchive(data)
  const containerXml = archiveText(archive, 'META-INF/container.xml')
  const packagePath = xmlAttributeFromTag(containerXml, 'rootfile', 'full-path') ||
    Object.keys(archive).find((path) => /\.opf$/i.test(path)) ||
    ''
  const packageXml = archiveText(archive, packagePath)
  if (!packageXml) throw new Error('EPUB 缺少 package 文档')
  const packageDir = archiveDirectory(packagePath)
  const title = xmlElementText(packageXml, 'title') || fileBaseName(fileName)
  const author = xmlElementText(packageXml, 'creator')
  const publishedAt = normalizedDate(xmlElementText(packageXml, 'date'))
  const identifiers = xmlElementTexts(packageXml, 'identifier')
  const sourceUrl = identifiers.map(httpUrlOrNull).find(Boolean) ?? null
  const manifest = epubManifest(packageXml)
  const spineIds = xmlTags(packageXml, 'itemref')
    .map((tag) => xmlAttribute(tag, 'idref'))
    .filter(Boolean)
  const chapterPaths = (spineIds.length ? spineIds : [...manifest.keys()])
    .map((id) => manifest.get(id))
    .filter((href): href is string => Boolean(href))
    .map((href) => resolveArchivePath(packageDir, href))
  const chapters = chapterPaths.flatMap((path) => {
    const chapterHtml = archiveText(archive, path)
    if (!chapterHtml) return []
    const chapter = htmlDocumentContent(chapterHtml, path)
    return chapter.content ? [chapter.content] : []
  })
  const content = normalizeDocumentText([
    chapters[0]?.replace(/^#\s+.+?(?:\n|$)/, '').trim() ? `# ${title}` : '',
    ...chapters,
  ].filter(Boolean).join('\n\n'))
  if (!content) throw new Error('EPUB 没有可导入的正文内容')
  return {
    fileName,
    content,
    metadata: {
      ...localSourceMetadata(fileName, 'epub', lastModified, title),
      sourceUrl,
      author: nullableText(author),
      publishedAt,
      snapshotFormat: 'markdown',
    },
    readingMode: true,
  }
}

export function readFetchedWebDocument(document: FetchedWebDocument): ReadableImportDocument {
  const finalUrl = httpUrlOrNull(document.finalUrl) ?? httpUrlOrNull(document.url)
  if (!finalUrl) throw new Error('网页地址无效')
  return readHtmlDocument(document.html, {
    fileName: urlFileName(finalUrl),
    sourceType: 'url',
    sourceUrl: finalUrl,
    requestedUrl: httpUrlOrNull(document.url),
    capturedAt: normalizedDate(document.fetchedAt) ?? new Date().toISOString(),
  })
}

export function readHtmlDocument(
  html: string,
  options: {
    fileName: string
    sourceType?: 'html' | 'url'
    sourceUrl?: string | null
    requestedUrl?: string | null
    fileModifiedAt?: string | null
    capturedAt?: string
  },
): ReadableImportDocument {
  const parsed = htmlDocumentContent(html, options.sourceUrl ?? '')
  if (!parsed.content) throw new Error('HTML 没有可导入的正文内容')
  const sourceUrl = parsed.canonicalUrl || options.sourceUrl || null
  return {
    fileName: options.fileName,
    content: parsed.content,
    metadata: {
      sourceType: options.sourceType ?? 'html',
      sourceFileName: options.fileName,
      sourceUrl,
      requestedUrl: options.requestedUrl ?? null,
      author: parsed.author,
      publishedAt: parsed.publishedAt ?? options.fileModifiedAt ?? null,
      fileModifiedAt: options.fileModifiedAt ?? null,
      capturedAt: options.capturedAt ?? new Date().toISOString(),
      title: parsed.title || fileBaseName(options.fileName),
      snapshotFormat: 'markdown',
    },
    readingMode: !parsed.bookmarkCount,
    preferredSplitMode: parsed.bookmarkCount ? 'separator' : undefined,
  }
}

export function documentSnapshotMetadata(
  metadata: DocumentSourceMetadata | null,
  content: string,
  fallbackSourceType: DocumentSourceType,
) {
  const capturedAt = metadata?.capturedAt ?? new Date().toISOString()
  return {
    sourceType: metadata?.sourceType ?? fallbackSourceType,
    sourceFileName: metadata?.sourceFileName ?? '',
    sourceUrl: metadata?.sourceUrl ?? null,
    requestedUrl: metadata?.requestedUrl ?? null,
    author: metadata?.author ?? null,
    publishedAt: metadata?.publishedAt ?? null,
    fileModifiedAt: metadata?.fileModifiedAt ?? null,
    capturedAt,
    title: metadata?.title ?? '',
    contentSnapshot: {
      format: metadata?.snapshotFormat ?? 'text',
      capturedAt,
      charCount: content.length,
      storage: 'material_value',
    },
  }
}

function htmlDocumentContent(html: string, baseUrl: string) {
  const source = `${html ?? ''}`.replace(/^\uFEFF/, '')
  const metadata = htmlMetadata(source, baseUrl)
  const bookmarks = browserBookmarkMarkdown(source)
  if (bookmarks.length) {
    return {
      ...metadata,
      bookmarkCount: bookmarks.length,
      content: bookmarks.join('\n---\n'),
    }
  }
  const mainHtml = firstHtmlSection(source, ['article', 'main']) || htmlBody(source) || source
  const cleaned = rewriteRelativeUrls(removeNonContentHtml(mainHtml), metadata.canonicalUrl || baseUrl)
  const markdown = normalizeDocumentText(htmlToMarkdown(cleaned).text)
  const content = metadata.title && markdown && !markdownStartsWithTitle(markdown, metadata.title)
    ? `# ${metadata.title}\n\n${markdown}`
    : markdown
  return { ...metadata, bookmarkCount: 0, content }
}

function browserBookmarkMarkdown(html: string) {
  if (!/<!DOCTYPE\s+NETSCAPE-Bookmark-file-1|<DL\b[\s\S]*?<DT\b/i.test(html)) return []
  return [...html.matchAll(/<A\b([^>]*)>([\s\S]*?)<\/A>/gi)].flatMap((match) => {
    const attributes = markupAttributes(match[1])
    const url = absoluteHttpUrl(decodeMarkupText(attributes.href ?? ''), '')
    if (!url) return []
    const title = decodeMarkupText(match[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() || url
    const tags = `${attributes.tags ?? ''}`.split(',').map((tag) => tag.trim()).filter(Boolean)
    const description = tags.length ? `\n\n标签：${tags.join('、')}` : ''
    return [`## ${title}\n\n${url}${description}`]
  })
}

function delimitedDocumentRows(content: string, delimiter: ',' | '\t') {
  const source = `${content ?? ''}`.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        cell += character
      }
      continue
    }
    if (character === '"') quoted = true
    else if (character === delimiter) {
      row.push(cell)
      cell = ''
    } else if (character === '\n' || character === '\r') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      if (character === '\r' && source[index + 1] === '\n') index += 1
    } else {
      cell += character
    }
  }
  row.push(cell)
  rows.push(row)
  return rows
    .map((columns) => columns.map((value) => value.trim()).filter(Boolean).join('\t'))
    .filter(Boolean)
}

function jsonDocumentRows(content: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(`${content ?? ''}`.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('JSON 文件格式无效')
  }
  const values = Array.isArray(parsed) ? parsed : [parsed]
  return values.flatMap((value) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return [`${value}`.trim()]
    }
    if (!value || typeof value !== 'object') return []
    const record = value as Record<string, unknown>
    const preferred = [record.title, record.name, record.value, record.text, record.content]
      .filter((entry) => typeof entry === 'string' || typeof entry === 'number')
      .map((entry) => `${entry}`.trim())
      .filter(Boolean)
    if (preferred.length) return [preferred.join('\n\n')]
    return [JSON.stringify(record, null, 2)]
  }).filter(Boolean)
}

function spreadsheetCellText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? `${value}`.trim()
    : ''
}

function htmlMetadata(html: string, baseUrl: string) {
  const metas = new Map<string, string>()
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attributes = markupAttributes(tag)
    const key = (attributes.property || attributes.name || attributes.itemprop || '').toLowerCase()
    if (key && attributes.content && !metas.has(key)) metas.set(key, decodeMarkupText(attributes.content))
  }
  const jsonLd = htmlJsonLd(html)
  const title = firstText(
    metas.get('og:title'),
    metas.get('twitter:title'),
    jsonLd.headline,
    tagText(html, 'title'),
    tagText(html, 'h1'),
  )
  const author = cleanAuthor(firstText(
    metas.get('author'),
    metas.get('article:author'),
    metas.get('byl'),
    jsonLd.author,
  ))
  const publishedAt = normalizedDate(firstText(
    metas.get('article:published_time'),
    metas.get('datepublished'),
    metas.get('date'),
    jsonLd.datePublished,
    metas.get('article:modified_time'),
    jsonLd.dateModified,
  ))
  const canonicalHref = linkHref(html, 'canonical')
  const canonicalUrl = absoluteHttpUrl(
    firstText(canonicalHref, metas.get('og:url'), jsonLd.url, baseUrl),
    baseUrl,
  )
  return { title, author: nullableText(author), publishedAt, canonicalUrl }
}

function htmlJsonLd(html: string) {
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed: unknown = JSON.parse(decodeMarkupText(match[1]).trim())
      const parsedRecord = plainRecord(parsed)
      const graph: unknown[] = parsedRecord && Array.isArray(parsedRecord['@graph'])
        ? parsedRecord['@graph'] as unknown[]
        : []
      const candidates: unknown[] = Array.isArray(parsed) ? parsed as unknown[] : [parsed, ...graph]
      for (const candidate of candidates) {
        const record = plainRecord(candidate)
        if (!record) continue
        const authorSource: unknown = Array.isArray(record.author) ? (record.author as unknown[])[0] : record.author
        const authorRecord = plainRecord(authorSource)
        const author = scalarText(authorSource) || scalarText(authorRecord?.name)
        if (record.headline || record.datePublished || author) {
          const entity = plainRecord(record.mainEntityOfPage)
          return {
            headline: scalarText(record.headline) || scalarText(record.name),
            author,
            datePublished: scalarText(record.datePublished),
            dateModified: scalarText(record.dateModified),
            url: scalarText(record.url) || scalarText(entity?.['@id']),
          }
        }
      }
    } catch {
      // 单个 JSON-LD 无效时继续读取其他元数据，不影响正文导入。
    }
  }
  return { headline: '', author: '', datePublished: '', dateModified: '', url: '' }
}

function wordDocumentMarkdown(xml: string, hyperlinks: Map<string, string>, title: string) {
  const body = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i.exec(xml)?.[1] ?? xml
  const blocks: string[] = []
  for (const match of body.matchAll(/<w:p\b[\s\S]*?<\/w:p>|<w:tbl\b[\s\S]*?<\/w:tbl>/gi)) {
    const block = match[0]
    if (/^<w:tbl\b/i.test(block)) {
      const table = wordTableMarkdown(block, hyperlinks)
      if (table) blocks.push(table)
      continue
    }
    const paragraph = wordParagraphMarkdown(block, hyperlinks)
    if (!paragraph) continue
    const style = xmlAttributeFromTag(block, 'pStyle', 'val')
    const headingLevel = wordHeadingLevel(style)
    if (headingLevel) blocks.push(`${'#'.repeat(headingLevel)} ${paragraph}`)
    else if (/<w:numPr\b/i.test(block)) blocks.push(`- ${paragraph}`)
    else if (/^(?:Quote|IntenseQuote|引用)/i.test(style)) blocks.push(`> ${paragraph}`)
    else blocks.push(paragraph)
  }
  const markdown = blocks.join('\n\n')
  return title && markdown && !markdownStartsWithTitle(markdown, title) ? `# ${title}\n\n${markdown}` : markdown
}

function wordParagraphMarkdown(xml: string, hyperlinks: Map<string, string>) {
  const parts: string[] = []
  for (const match of xml.matchAll(/<w:hyperlink\b[\s\S]*?<\/w:hyperlink>|<w:t\b[^>]*>[\s\S]*?<\/w:t>|<w:tab\b[^>]*\/>|<w:(?:br|cr)\b[^>]*\/>/gi)) {
    const token = match[0]
    if (/^<w:hyperlink\b/i.test(token)) {
      const id = xmlAttribute(token, 'r:id') || xmlAttribute(token, 'id')
      const text = wordText(token)
      const target = hyperlinks.get(id)
      parts.push(target && text ? `[${escapeMarkdownLinkText(text)}](${target})` : text)
    } else if (/^<w:t\b/i.test(token)) {
      parts.push(decodeMarkupText(token.replace(/^<w:t\b[^>]*>|<\/w:t>$/gi, '')))
    } else if (/^<w:tab\b/i.test(token)) {
      parts.push('\t')
    } else {
      parts.push('\n')
    }
  }
  return parts.join('').replace(/[ \t]+\n/g, '\n').trim()
}

function wordText(xml: string) {
  return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)]
    .map((match) => decodeMarkupText(match[1]))
    .join('')
    .trim()
}

function wordTableMarkdown(xml: string, hyperlinks: Map<string, string>) {
  const rows = [...xml.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/gi)].map((row) =>
    [...row[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/gi)].map((cell) =>
      [...cell[0].matchAll(/<w:p\b[\s\S]*?<\/w:p>/gi)]
        .map((paragraph) => wordParagraphMarkdown(paragraph[0], hyperlinks))
        .filter(Boolean)
        .join('<br>')
        .replace(/\|/g, '\\|'),
    ),
  ).filter((row) => row.length)
  if (!rows.length) return ''
  const width = Math.max(...rows.map((row) => row.length))
  const normalized = rows.map((row) => [...row, ...Array.from({ length: width - row.length }, () => '')])
  return [
    `| ${normalized[0].join(' | ')} |`,
    `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
    ...normalized.slice(1).map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function wordHyperlinkRelationships(xml: string) {
  const links = new Map<string, string>()
  for (const tag of xml.match(/<Relationship\b[^>]*>/gi) ?? []) {
    const type = xmlAttribute(tag, 'Type')
    const target = xmlAttribute(tag, 'Target')
    const id = xmlAttribute(tag, 'Id')
    if (id && /\/hyperlink$/i.test(type) && httpUrlOrNull(target)) links.set(id, target)
  }
  return links
}

function epubManifest(xml: string) {
  const manifest = new Map<string, string>()
  for (const tag of xmlTags(xml, 'item')) {
    const id = xmlAttribute(tag, 'id')
    const href = xmlAttribute(tag, 'href')
    const mediaType = xmlAttribute(tag, 'media-type')
    if (id && href && /(?:xhtml|html|xml)/i.test(mediaType || href)) manifest.set(id, href)
  }
  return manifest
}

function unzipTextArchive(data: Uint8Array) {
  let expandedBytes = 0
  let exceeded = false
  return new Promise<Unzipped>((resolve, reject) => {
    unzip(data, {
      filter: (file: UnzipFileInfo) => {
        if (!ARCHIVE_TEXT_FILE_PATTERN.test(file.name)) return false
        expandedBytes += Math.max(0, file.originalSize)
        if (expandedBytes > MAX_EXPANDED_BYTES) {
          exceeded = true
          return false
        }
        return true
      },
    }, (error, archive) => {
      if (exceeded) {
        reject(new Error(`文档解压后的文本内容超过 ${formatBytes(MAX_EXPANDED_BYTES)}，请拆分后导入`))
      } else if (error) {
        reject(new Error('文档压缩包无法读取', { cause: error }))
      } else {
        resolve(archive)
      }
    })
  })
}

function archiveText(archive: Unzipped, path: string) {
  if (!path) return ''
  const normalized = normalizeArchivePath(path)
  let pathIndex = archivePathIndexes.get(archive)
  if (!pathIndex) {
    pathIndex = new Map(Object.keys(archive).map((key) => [key.toLowerCase(), key]))
    archivePathIndexes.set(archive, pathIndex)
  }
  const entry = archive[normalized] ?? archive[pathIndex.get(normalized.toLowerCase()) ?? '']
  return entry ? strFromU8(entry) : ''
}

function firstHtmlSection(html: string, tags: string[]) {
  for (const tag of tags) {
    const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(html)
    if (match?.[1]?.trim()) return match[1]
  }
  return ''
}

function htmlBody(html: string) {
  return /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? ''
}

function removeNonContentHtml(html: string) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg|canvas|iframe|form|nav|header|footer)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?:input|button)\b[^>]*\/?>/gi, '')
}

function rewriteRelativeUrls(html: string, baseUrl: string) {
  if (!httpUrlOrNull(baseUrl)) return html
  return html.replace(/\b(href|src)\s*=\s*(["'])(.*?)\2/gi, (match: string, attribute: string, quote: string, value: string) => {
    const resolved = absoluteHttpUrl(decodeMarkupText(value), baseUrl)
    return resolved ? `${attribute}=${quote}${escapeMarkupAttribute(resolved)}${quote}` : match
  })
}

function linkHref(html: string, relation: string) {
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attributes = markupAttributes(tag)
    if ((attributes.rel ?? '').toLowerCase().split(/\s+/).includes(relation)) return decodeMarkupText(attributes.href ?? '')
  }
  return ''
}

function tagText(html: string, tagName: string) {
  const value = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i').exec(html)?.[1] ?? ''
  return decodeMarkupText(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function xmlElementText(xml: string, localName: string) {
  return xmlElementTexts(xml, localName)[0] ?? ''
}

function xmlElementTexts(xml: string, localName: string) {
  const pattern = new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${localName}>`, 'gi')
  return [...`${xml ?? ''}`.matchAll(pattern)]
    .map((match) => decodeMarkupText(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function xmlTags(xml: string, localName: string) {
  return `${xml ?? ''}`.match(new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*\\/?>`, 'gi')) ?? []
}

function xmlAttributeFromTag(xml: string, localName: string, attribute: string) {
  const tag = xmlTags(xml, localName)[0] ?? ''
  return xmlAttribute(tag, attribute)
}

function xmlAttribute(tag: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return decodeMarkupText(match?.[1] ?? match?.[2] ?? '')
}

function markupAttributes(tag: string) {
  const attributes: Record<string, string> = {}
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attributes
}

function decodeMarkupText(value: string) {
  return `${value ?? ''}`
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_match: string, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match: string, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
}

function localSourceMetadata(
  fileName: string,
  sourceType: DocumentSourceType,
  lastModified: number,
  title: string,
): DocumentSourceMetadata {
  return {
    sourceType,
    sourceFileName: fileName,
    sourceUrl: null,
    author: null,
    publishedAt: fileDate(lastModified),
    fileModifiedAt: fileDate(lastModified),
    capturedAt: new Date().toISOString(),
    title,
    snapshotFormat: sourceType === 'text' ? 'text' : 'markdown',
  }
}

function resolveArchivePath(base: string, href: string) {
  return normalizeArchivePath(`${base}/${href.split(/[?#]/)[0]}`)
}

function normalizeArchivePath(value: string) {
  const parts: string[] = []
  for (const part of `${value ?? ''}`.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

function archiveDirectory(path: string) {
  const normalized = normalizeArchivePath(path)
  return normalized.includes('/') ? normalized.slice(0, normalized.lastIndexOf('/')) : ''
}

function wordHeadingLevel(style: string) {
  const match = /(?:Heading|标题)\s*([1-6])/i.exec(style)
  return match ? Number(match[1]) : 0
}

function markdownStartsWithTitle(markdown: string, title: string) {
  const firstLine = markdown.split('\n').find((line) => line.trim())?.replace(/^#{1,6}\s+/, '').trim() ?? ''
  return firstLine.toLocaleLowerCase() === title.trim().toLocaleLowerCase()
}

function cleanAuthor(value: string) {
  return value.replace(/^\s*(?:by\s+|作者\s*[:：]\s*)/i, '').trim()
}

function firstText(...values: Array<string | null | undefined>) {
  return values.map((value) => `${value ?? ''}`.trim()).find(Boolean) ?? ''
}

function plainRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function scalarText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? `${value}`.trim() : ''
}

function nullableText(value: string) {
  const text = `${value ?? ''}`.trim()
  return text || null
}

function normalizedDate(value: string | null | undefined) {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  const timestamp = Date.parse(text)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : text.slice(0, 120)
}

function fileDate(value: number) {
  return Number.isFinite(value) && value > 0 ? new Date(value).toISOString() : null
}

function httpUrlOrNull(value: string | null | undefined) {
  const text = `${value ?? ''}`.trim()
  if (!/^https?:\/\//i.test(text)) return null
  try {
    const url = new URL(text)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

function absoluteHttpUrl(value: string, baseUrl: string) {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  try {
    const url = new URL(text, httpUrlOrNull(baseUrl) ?? undefined)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

function urlFileName(value: string) {
  try {
    const url = new URL(value)
    const pathName = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '')
    return pathName && /\.[a-z0-9]{1,8}$/i.test(pathName) ? pathName : `${url.hostname}.html`
  } catch {
    return 'webpage.html'
  }
}

function fileBaseName(value: string) {
  return `${value ?? ''}`.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '').trim() || '导入文档'
}

function escapeMarkdownLinkText(value: string) {
  return value.replace(/[[\]]/g, '\\$&')
}

function escapeMarkupAttribute(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

function configuredPositiveInteger(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

function formatBytes(value: number) {
  return `${Math.ceil(value / (1024 * 1024))} MB`
}
