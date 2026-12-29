import { parse, serialize, type DefaultTreeAdapterMap } from 'parse5'
import { unzip, type UnzipFileInfo } from 'fflate'
import { configuredReaderLimit } from './configuredReaderLimit'
import { chatExportSections, type ChatDocumentSection } from './documentChatExport'
import {
  archiveDirectory,
  archiveText,
  decodeMarkupText,
  DOCUMENT_ARCHIVE_MAX_BYTES,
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
import { clipboardTextExceedsBudget, htmlToMarkdown, htmlToMarkdownAsync, MAX_RICH_HTML_BYTES, richClipboardResultAsync } from './richClipboard'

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
  sections?: ChatDocumentSection[]
}

export type FetchedWebDocument = {
  url: string
  finalUrl: string
  contentType: string
  html: string
  fetchedAt: string
}

export type SpreadsheetReaderLimits = Partial<{
  maxArchiveBytes: number
  maxCells: number
  maxEntries: number
  maxExpandedXmlBytes: number
  maxRows: number
  maxTextChars: number
}>

export type DocumentReaderLimits = Partial<{
  maxArchiveBytes: number
  maxOutputChars: number
  maxStructuredRows: number
  maxStructuredDepth: number
  maxTextBytes: number
}>

export const DEFAULT_DOCUMENT_READER_LIMITS: Readonly<Required<DocumentReaderLimits>> = Object.freeze({
  maxArchiveBytes: DOCUMENT_ARCHIVE_MAX_BYTES,
  maxOutputChars: 8 * 1024 * 1024,
  maxStructuredRows: 100_000,
  maxStructuredDepth: 64,
  maxTextBytes: 16 * 1024 * 1024,
})

const DEFAULT_SPREADSHEET_LIMITS: Readonly<Required<SpreadsheetReaderLimits>> = Object.freeze({
  maxArchiveBytes: 32 * 1024 * 1024,
  maxCells: 1_000_000,
  maxEntries: 10_000,
  maxExpandedXmlBytes: 16 * 1024 * 1024,
  maxRows: 50_000,
  maxTextChars: 8 * 1024 * 1024,
})
const EPUB_MAX_CHAPTERS = configuredReaderLimit(import.meta.env.VITE_EPUB_MAX_CHAPTERS, 2_000)
const EPUB_MAX_ARCHIVE_BYTES = configuredReaderLimit(import.meta.env.VITE_EPUB_MAX_ARCHIVE_BYTES, 32 * 1024 * 1024)
const EPUB_MAX_EXPANDED_BYTES = configuredReaderLimit(import.meta.env.VITE_EPUB_MAX_EXPANDED_BYTES, 16 * 1024 * 1024)
const EPUB_MAX_TEXT_CHARS = configuredReaderLimit(import.meta.env.VITE_EPUB_MAX_TEXT_CHARS, 8 * 1024 * 1024)

function assertClipboardImportBudget(html: string, plain: string) {
  // 超大纯文本不能进同步 normalize；与富文本共用 8MiB 量级预算。
  if (clipboardTextExceedsBudget(html, MAX_RICH_HTML_BYTES) || clipboardTextExceedsBudget(plain, MAX_RICH_HTML_BYTES)) {
    throw new Error('剪贴板内容过大，请缩小后再导入')
  }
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
  assertClipboardImportBudget(html, plain)
  await yieldToMainThread()
  const rich = await richClipboardResultAsync({
    getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plain : '',
  })
  const content = normalizeDocumentText(rich.text || (rich.htmlTooLarge ? '' : plain))
  if (!content) throw new Error('剪贴板没有可导入的文本内容')
  return {
    fileName: '剪贴板.md',
    content,
    metadata: localSourceMetadata('剪贴板.md', html.trim() ? 'html' : 'markdown', Date.now(), '剪贴板'),
    readingMode: true,
  }
}

export async function readableDocumentFromClipboardText(html: string, plain: string): Promise<ReadableImportDocument> {
  assertClipboardImportBudget(html, plain)
  const rich = await richClipboardResultAsync({
    getData: (type) => type === 'text/html' ? html : type === 'text/plain' ? plain : '',
  })
  const content = normalizeDocumentText(rich.text || (rich.htmlTooLarge ? '' : plain))
  if (!content) throw new Error('剪贴板没有可导入的文本内容')
  return {
    fileName: '剪贴板.md',
    content,
    metadata: localSourceMetadata('剪贴板.md', html.trim() ? 'html' : 'markdown', Date.now(), '剪贴板'),
    readingMode: true,
  }
}

export async function readImportDocument(
  file: File,
  overrides: DocumentReaderLimits = {},
  signal?: AbortSignal,
): Promise<ReadableImportDocument> {
  const sourceType = documentSourceType(file.name)
  const limits = documentReaderLimits(overrides)
  if (sourceType === 'docx') {
    assertDocumentFileSize(file, limits.maxArchiveBytes, 'DOCX 压缩文件')
    return readDocxDocument(new Uint8Array(await file.arrayBuffer()), file.name, file.lastModified, limits.maxArchiveBytes, signal)
  }
  if (sourceType === 'epub') {
    if (file.size > Math.min(EPUB_MAX_ARCHIVE_BYTES, limits.maxArchiveBytes)) {
      throw new Error('EPUB 压缩文件过大，请拆分后导入')
    }
    return readEpubDocument(new Uint8Array(await file.arrayBuffer()), file.name, file.lastModified)
  }
  if (/\.xlsx$/i.test(file.name)) return readSpreadsheetDocument(file)
  if (sourceType === 'html') {
    assertDocumentFileSize(file, limits.maxTextBytes, 'HTML 文件')
    return readHtmlDocumentAsync(await file.text(), {
      fileName: file.name,
      sourceType,
      fileModifiedAt: fileDate(file.lastModified),
    }, limits)
  }
  assertDocumentFileSize(file, limits.maxTextBytes, '文本文件')
  const rawText = await file.text()
  const structured = /\.(?:json|csv|tsv)$/i.test(file.name)
  const jsonDocument = /\.json$/i.test(file.name)
    ? jsonDocumentRows(rawText, limits)
    : undefined
  const structuredRows = jsonDocument?.rows ?? (/\.(?:csv|tsv)$/i.test(file.name)
      ? delimitedDocumentRows(rawText, /\.tsv$/i.test(file.name) ? '\t' : ',', limits)
      : [])
  const sections = jsonDocument?.sections
  const content = normalizeDocumentText(
    structured ? structuredRows.join(sections ? '\n\n' : '\n---\n') : rawText,
  )
  if (!content) throw new Error('文档没有可导入的文本内容')
  return {
    fileName: file.name,
    content,
    metadata: {
      ...localSourceMetadata(file.name, sourceType, file.lastModified, fileBaseName(file.name)),
      ...(sections ? { snapshotFormat: 'markdown' as const } : {}),
    },
    readingMode: Boolean(sections),
    preferredSplitMode: !sections && structuredRows.length ? 'separator' : undefined,
    ...(sections ? { sections } : {}),
  }
}

async function readSpreadsheetDocument(file: File): Promise<ReadableImportDocument> {
  const limits = spreadsheetReaderLimits()
  if (file.size > limits.maxArchiveBytes) throw new Error('XLSX 压缩文件过大，请拆分后导入')
  const archiveBuffer = await file.arrayBuffer()
  await assertSpreadsheetArchiveBudget(new Uint8Array(archiveBuffer), limits)
  const { default: readWorkbook } = await import('read-excel-file/browser')
  const sheets = await readWorkbook(archiveBuffer)
  const rows: string[] = []
  let cellCount = 0
  let rowCount = 0
  let textChars = 0
  for (const { sheet, data } of sheets) {
    for (const sourceRow of data) {
      rowCount += 1
      cellCount += sourceRow.length
      if (rowCount > limits.maxRows || cellCount > limits.maxCells) {
        throw new Error('XLSX 单元格数量过多，请拆分后导入')
      }
      const row = sourceRow.map(spreadsheetCellText).filter(Boolean).join('\t').trim()
      if (!row) continue
      const output = sheets.length > 1 ? `[${sheet}]\t${row}` : row
      textChars += output.length + (rows.length ? 5 : 0)
      if (textChars > limits.maxTextChars) throw new Error('XLSX 文本内容过大，请拆分后导入')
      rows.push(output)
    }
  }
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
  maxArchiveBytes = DEFAULT_DOCUMENT_READER_LIMITS.maxArchiveBytes,
  signal?: AbortSignal,
): Promise<ReadableImportDocument> {
  if (data.byteLength > maxArchiveBytes) throw new Error('DOCX 压缩文件过大，请拆分后导入')
  const parsed = await parseDocxDocument(data, fileName, signal)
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
  if (data.byteLength > EPUB_MAX_ARCHIVE_BYTES) throw new Error('EPUB 压缩文件过大，请拆分后导入')
  const archive = await unzipTextArchive(data, EPUB_MAX_EXPANDED_BYTES)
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
  const chapterPaths = [...new Set((spineIds.length ? spineIds : [...manifest.keys()])
    .map((id) => manifest.get(id))
    .filter((href): href is string => Boolean(href))
    .map((href) => resolveArchivePath(packageDir, href)))]
  if (chapterPaths.length > EPUB_MAX_CHAPTERS) throw new Error('EPUB 章节数量过多，请拆分后导入')
  const chapters: string[] = []
  let chapterChars = 0
  for (const [index, path] of chapterPaths.entries()) {
    if (index > 0) await yieldToMainThread()
    const chapterHtml = archiveText(archive, path)
    if (!chapterHtml) continue
    const chapter = await htmlDocumentContentAsync(chapterHtml, path)
    if (chapter.content) {
      chapterChars += chapter.content.length
      if (chapterChars > EPUB_MAX_TEXT_CHARS) throw new Error('EPUB 正文内容过大，请拆分后导入')
      chapters.push(chapter.content)
    }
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

export function assertSpreadsheetArchiveBudget(data: Uint8Array, overrides: SpreadsheetReaderLimits = {}) {
  const limits = spreadsheetReaderLimits(overrides)
  if (data.byteLength > limits.maxArchiveBytes) return Promise.reject(new Error('XLSX 压缩文件过大，请拆分后导入'))
  let entries = 0
  let expandedXmlBytes = 0
  let exceeded = false
  return new Promise<void>((resolve, reject) => {
    unzip(data, {
      filter: (file: UnzipFileInfo) => {
        entries += 1
        if (/\.xml$/i.test(file.name)) expandedXmlBytes += Math.max(0, file.originalSize)
        if (entries > limits.maxEntries || expandedXmlBytes > limits.maxExpandedXmlBytes) exceeded = true
        // 这里只读取 ZIP 元数据做预算，不解压文件内容。
        return false
      },
    }, (error) => {
      if (exceeded) reject(new Error('XLSX 解压后的工作表内容过大，请拆分后导入'))
      else if (error) reject(new Error('XLSX 压缩包无法读取', { cause: error }))
      else resolve()
    })
  })
}

function spreadsheetReaderLimits(overrides: SpreadsheetReaderLimits = {}) {
  return {
    maxArchiveBytes: configuredReaderLimit(overrides.maxArchiveBytes ?? import.meta.env.VITE_XLSX_MAX_ARCHIVE_BYTES, DEFAULT_SPREADSHEET_LIMITS.maxArchiveBytes),
    maxCells: configuredReaderLimit(overrides.maxCells ?? import.meta.env.VITE_XLSX_MAX_CELLS, DEFAULT_SPREADSHEET_LIMITS.maxCells),
    maxEntries: configuredReaderLimit(overrides.maxEntries ?? import.meta.env.VITE_XLSX_MAX_ENTRIES, DEFAULT_SPREADSHEET_LIMITS.maxEntries),
    maxExpandedXmlBytes: configuredReaderLimit(overrides.maxExpandedXmlBytes ?? import.meta.env.VITE_XLSX_MAX_EXPANDED_XML_BYTES, DEFAULT_SPREADSHEET_LIMITS.maxExpandedXmlBytes),
    maxRows: configuredReaderLimit(overrides.maxRows ?? import.meta.env.VITE_XLSX_MAX_ROWS, DEFAULT_SPREADSHEET_LIMITS.maxRows),
    maxTextChars: configuredReaderLimit(overrides.maxTextChars ?? import.meta.env.VITE_XLSX_MAX_TEXT_CHARS, DEFAULT_SPREADSHEET_LIMITS.maxTextChars),
  }
}

export async function readFetchedWebDocument(
  document: FetchedWebDocument,
  overrides: DocumentReaderLimits = {},
): Promise<ReadableImportDocument> {
  const finalUrl = httpUrlOrNull(document.finalUrl) ?? httpUrlOrNull(document.url)
  if (!finalUrl) throw new Error('网页地址无效')
  return readHtmlDocumentAsync(document.html, {
    fileName: urlFileName(finalUrl),
    sourceType: 'url',
    sourceUrl: finalUrl,
    requestedUrl: httpUrlOrNull(document.url),
    capturedAt: normalizedDate(document.fetchedAt) ?? new Date().toISOString(),
  }, overrides)
}

type HtmlDocumentOptions = {
  fileName: string
  sourceType?: 'html' | 'url'
  sourceUrl?: string | null
  requestedUrl?: string | null
  fileModifiedAt?: string | null
  capturedAt?: string
}

export function readHtmlDocument(
  html: string,
  options: HtmlDocumentOptions,
  overrides: DocumentReaderLimits = {},
): ReadableImportDocument {
  assertDocumentTextBudget(html, documentReaderLimits(overrides).maxTextBytes, 'HTML 内容')
  return finishHtmlDocument(htmlDocumentContent(html, options.sourceUrl ?? ''), options)
}

export async function readHtmlDocumentAsync(
  html: string,
  options: HtmlDocumentOptions,
  overrides: DocumentReaderLimits = {},
): Promise<ReadableImportDocument> {
  assertDocumentTextBudget(html, documentReaderLimits(overrides).maxTextBytes, 'HTML 内容')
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
  const mainHtml = extractContentHtml(source)
  const bookmarks = browserBookmarkMarkdown(mainHtml)
  if (bookmarks.length) {
    return {
      kind: 'bookmarks' as const,
      metadata,
      bookmarkCount: bookmarks.length,
      content: bookmarks.join('\n---\n'),
    }
  }
  return {
    kind: 'html' as const,
    metadata,
    cleaned: rewriteRelativeUrls(mainHtml, metadata.canonicalUrl || baseUrl),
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

function delimitedDocumentRows(
  content: string,
  delimiter: ',' | '\t',
  limits: Required<DocumentReaderLimits>,
) {
  const source = `${content ?? ''}`.replace(/^\uFEFF/, '')
  const rows: string[] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let outputChars = 0
  const commitRow = () => {
    row.push(cell)
    const output = row.map((value) => value.trim()).filter(Boolean).join('\t')
    row = []
    cell = ''
    if (!output) return
    if (rows.length >= limits.maxStructuredRows) throw new Error('结构化文本行数过多，请拆分后导入')
    outputChars += output.length + (rows.length ? 5 : 0)
    if (outputChars > limits.maxOutputChars) throw new Error('结构化文本内容过大，请拆分后导入')
    rows.push(output)
  }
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
      commitRow()
      if (character === '\r' && source[index + 1] === '\n') index += 1
    } else {
      cell += character
    }
  }
  commitRow()
  return rows
}

function jsonDocumentRows(
  content: string,
  limits: Required<DocumentReaderLimits>,
): { rows: string[]; sections?: ChatDocumentSection[] } {
  let parsed: unknown
  try {
    parsed = JSON.parse(`${content ?? ''}`.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('JSON 文件格式无效')
  }
  // 会话包含嵌套正文，须先按结构识别，不能被顶层 name/title 的通用提取吞掉。
  const sections = chatExportSections(parsed, limits)
  if (sections) return { rows: sections.map((section) => section.content), sections }
  const values = Array.isArray(parsed) ? parsed : [parsed]
  if (values.length > limits.maxStructuredRows) throw new Error('JSON 条目数量过多，请拆分后导入')
  const rows: string[] = []
  let outputChars = 0
  for (const value of values) {
    let output = ''
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      output = `${value}`.trim()
    } else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>
      const preferred = [record.title, record.name, record.value, record.text, record.content]
        .filter((entry) => typeof entry === 'string' || typeof entry === 'number')
        .map((entry) => `${entry}`.trim())
        .filter(Boolean)
      output = preferred.length ? preferred.join('\n\n') : JSON.stringify(record, null, 2) ?? ''
    }
    if (!output) continue
    outputChars += output.length + (rows.length ? 5 : 0)
    if (outputChars > limits.maxOutputChars) throw new Error('JSON 文本内容过大，请拆分后导入')
    rows.push(output)
  }
  return { rows }
}

export function assertDocumentTextBudget(
  value: string,
  maxBytes = DEFAULT_DOCUMENT_READER_LIMITS.maxTextBytes,
  label = '文档内容',
) {
  if (utf8ByteLengthAboveLimit(value, maxBytes)) throw new Error(`${label}过大，请拆分后导入`)
}

function assertDocumentFileSize(file: Pick<File, 'size'>, maxBytes: number, label: string) {
  if (!Number.isFinite(file.size) || file.size < 0 || file.size > maxBytes) {
    throw new Error(`${label}过大，请拆分后导入`)
  }
}

function utf8ByteLengthAboveLimit(value: string, maxBytes: number) {
  const limit = Number.isFinite(maxBytes)
    ? Math.max(0, Math.trunc(maxBytes))
    : DEFAULT_DOCUMENT_READER_LIMITS.maxTextBytes
  if (value.length > limit) return true
  let bytes = 0
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x7F) bytes += 1
    else if (code <= 0x7FF) bytes += 2
    else if (code >= 0xD800 && code <= 0xDBFF && index + 1 < value.length) {
      const low = value.charCodeAt(index + 1)
      if (low >= 0xDC00 && low <= 0xDFFF) {
        bytes += 4
        index += 1
      } else bytes += 3
    } else bytes += 3
    if (bytes > limit) return true
  }
  return false
}

function documentReaderLimits(overrides: DocumentReaderLimits = {}): Required<DocumentReaderLimits> {
  return {
    maxArchiveBytes: configuredReaderLimit(overrides.maxArchiveBytes ?? import.meta.env.VITE_DOCUMENT_READER_MAX_ARCHIVE_BYTES, DEFAULT_DOCUMENT_READER_LIMITS.maxArchiveBytes),
    maxOutputChars: configuredReaderLimit(overrides.maxOutputChars ?? import.meta.env.VITE_DOCUMENT_READER_MAX_OUTPUT_CHARS, DEFAULT_DOCUMENT_READER_LIMITS.maxOutputChars),
    maxStructuredRows: configuredReaderLimit(overrides.maxStructuredRows ?? import.meta.env.VITE_DOCUMENT_READER_MAX_STRUCTURED_ROWS, DEFAULT_DOCUMENT_READER_LIMITS.maxStructuredRows),
    maxStructuredDepth: configuredReaderLimit(overrides.maxStructuredDepth, DEFAULT_DOCUMENT_READER_LIMITS.maxStructuredDepth),
    maxTextBytes: configuredReaderLimit(overrides.maxTextBytes ?? import.meta.env.VITE_DOCUMENT_READER_MAX_TEXT_BYTES, DEFAULT_DOCUMENT_READER_LIMITS.maxTextBytes),
  }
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

// 用与浏览器一致的 HTML 树区分正文和脚本中的伪标签，Worker 内也不需要 DOM。
function extractContentHtml(html: string) {
  const root = parse(html)
  const excluded = new Set(['head', 'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed', 'form', 'nav', 'header', 'footer', 'input', 'button'])
  const sections = new Map<string, DefaultTreeAdapterMap['element']>()
  const pending: DefaultTreeAdapterMap['parentNode'][] = [root]
  for (const parent of pending) {
    parent.childNodes = parent.childNodes.filter((node) => {
      if (!('tagName' in node)) return node.nodeName !== '#comment'
      if (excluded.has(node.tagName)) return false
      node.attrs = node.attrs.filter(({ name }) => !name.startsWith('on'))
      if (node.childNodes.length && ['article', 'main', 'body'].includes(node.tagName) && !sections.has(node.tagName)) sections.set(node.tagName, node)
      pending.push(node)
      return true
    })
  }
  return serialize(sections.get('article') ?? sections.get('main') ?? sections.get('body') ?? root)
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
