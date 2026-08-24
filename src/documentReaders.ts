import {
  archiveDirectory,
  archiveText,
  decodeMarkupText,
  fileBaseName,
  httpUrlOrNull,
  markdownStartsWithTitle,
  resolveArchivePath,
  unzipTextArchive,
  xmlAttribute,
  xmlAttributeFromTag,
  xmlElementText,
  xmlElementTexts,
  xmlTags,
} from './documentArchive'
import { parseDocxDocument } from './documentDocxWorkerClient'
import {
  documentSourceType,
  normalizeDocumentText,
  type DocumentSourceType,
  type DocumentSplitMode,
} from './documentImport'
import { yieldToMainThread } from './modules/appRuntime'
import { htmlToMarkdown, htmlToMarkdownAsync, richClipboardResult, richClipboardResultAsync } from './richClipboard'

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
  await yieldToMainThread()
  const rich = await richClipboardResultAsync({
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
    return readHtmlDocumentAsync(await file.text(), {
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
  const parsed = await parseDocxDocument(data, fileName)
  return {
    fileName,
    content: parsed.content,
    metadata: {
      ...localSourceMetadata(fileName, 'docx', lastModified, parsed.title),
      sourceUrl: httpUrlOrNull(parsed.identifier),
      author: nullableText(parsed.creator || parsed.lastModifiedBy),
      publishedAt: normalizedDate(parsed.created || parsed.modified),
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
  const chapters: string[] = []
  for (const [index, path] of chapterPaths.entries()) {
    if (index > 0) await yieldToMainThread()
    const chapterHtml = archiveText(archive, path)
    if (!chapterHtml) continue
    const chapter = await htmlDocumentContentAsync(chapterHtml, path)
    if (chapter.content) chapters.push(chapter.content)
  }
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

export async function readFetchedWebDocument(document: FetchedWebDocument): Promise<ReadableImportDocument> {
  const finalUrl = httpUrlOrNull(document.finalUrl) ?? httpUrlOrNull(document.url)
  if (!finalUrl) throw new Error('网页地址无效')
  return readHtmlDocumentAsync(document.html, {
    fileName: urlFileName(finalUrl),
    sourceType: 'url',
    sourceUrl: finalUrl,
    requestedUrl: httpUrlOrNull(document.url),
    capturedAt: normalizedDate(document.fetchedAt) ?? new Date().toISOString(),
  })
}

type HtmlDocumentOptions = {
  fileName: string
  sourceType?: 'html' | 'url'
  sourceUrl?: string | null
  requestedUrl?: string | null
  fileModifiedAt?: string | null
  capturedAt?: string
}

export function readHtmlDocument(html: string, options: HtmlDocumentOptions): ReadableImportDocument {
  return finishHtmlDocument(htmlDocumentContent(html, options.sourceUrl ?? ''), options)
}

export async function readHtmlDocumentAsync(html: string, options: HtmlDocumentOptions): Promise<ReadableImportDocument> {
  return finishHtmlDocument(await htmlDocumentContentAsync(html, options.sourceUrl ?? ''), options)
}

function finishHtmlDocument(
  parsed: ReturnType<typeof htmlDocumentContent>,
  options: HtmlDocumentOptions,
): ReadableImportDocument {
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

function prepareHtmlDocumentContent(html: string, baseUrl: string) {
  const source = `${html ?? ''}`.replace(/^\uFEFF/, '')
  const metadata = htmlMetadata(source, baseUrl)
  const bookmarks = browserBookmarkMarkdown(source)
  if (bookmarks.length) {
    return {
      kind: 'bookmarks' as const,
      metadata,
      bookmarkCount: bookmarks.length,
      content: bookmarks.join('\n---\n'),
    }
  }
  const mainHtml = firstHtmlSection(source, ['article', 'main']) || htmlBody(source) || source
  return {
    kind: 'html' as const,
    metadata,
    cleaned: rewriteRelativeUrls(removeNonContentHtml(mainHtml), metadata.canonicalUrl || baseUrl),
  }
}

function finishConvertedHtmlDocument(
  metadata: ReturnType<typeof htmlMetadata>,
  converted: string,
) {
  const markdown = normalizeDocumentText(converted)
  const content = metadata.title && markdown && !markdownStartsWithTitle(markdown, metadata.title)
    ? `# ${metadata.title}\n\n${markdown}`
    : markdown
  return { ...metadata, bookmarkCount: 0, content }
}

function htmlDocumentContent(html: string, baseUrl: string) {
  const prepared = prepareHtmlDocumentContent(html, baseUrl)
  if (prepared.kind === 'bookmarks') {
    return { ...prepared.metadata, bookmarkCount: prepared.bookmarkCount, content: prepared.content }
  }
  return finishConvertedHtmlDocument(prepared.metadata, htmlToMarkdown(prepared.cleaned).text)
}

async function htmlDocumentContentAsync(html: string, baseUrl: string) {
  const prepared = prepareHtmlDocumentContent(html, baseUrl)
  if (prepared.kind === 'bookmarks') {
    return { ...prepared.metadata, bookmarkCount: prepared.bookmarkCount, content: prepared.content }
  }
  return finishConvertedHtmlDocument(prepared.metadata, (await htmlToMarkdownAsync(prepared.cleaned)).text)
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

function markupAttributes(tag: string) {
  const attributes: Record<string, string> = {}
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attributes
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

function escapeMarkupAttribute(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}
