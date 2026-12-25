import { strFromU8, Unzip, UnzipInflate, unzip, type Unzipped } from 'fflate'
import { configuredReaderLimit } from './configuredReaderLimit'

export type ParsedDocxDocument = {
  content: string
  title: string
  identifier: string
  creator: string
  lastModifiedBy: string
  created: string
  modified: string
}

const DEFAULT_MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
const DEFAULT_MAX_ARCHIVE_ENTRIES = 10_000
const DEFAULT_MAX_EXPANDED_BYTES = 64 * 1024 * 1024
export const DOCUMENT_ARCHIVE_MAX_BYTES = configuredReaderLimit(
  import.meta.env.VITE_DOCUMENT_READER_MAX_ARCHIVE_BYTES,
  DEFAULT_MAX_ARCHIVE_BYTES,
)
export const DOCUMENT_ARCHIVE_MAX_ENTRIES = configuredReaderLimit(
  import.meta.env.VITE_DOCUMENT_READER_MAX_ARCHIVE_ENTRIES,
  DEFAULT_MAX_ARCHIVE_ENTRIES,
)
const MAX_EXPANDED_BYTES = configuredReaderLimit(
  import.meta.env.VITE_DOCUMENT_READER_MAX_EXPANDED_BYTES,
  DEFAULT_MAX_EXPANDED_BYTES,
)
const ARCHIVE_TEXT_FILE_PATTERN = /\.(?:xml|rels|opf|ncx|xhtml|html|htm)$/i
const archivePathIndexes = new WeakMap<object, Map<string, string>>()

export async function parseDocxArchive(data: Uint8Array, fileName: string): Promise<ParsedDocxDocument> {
  if (data.byteLength > DOCUMENT_ARCHIVE_MAX_BYTES) throw new Error('DOCX 压缩文件过大，请拆分后导入')
  const archive = await unzipTextArchive(data)
  const documentXml = archiveText(archive, 'word/document.xml')
  if (!documentXml) throw new Error('DOCX 缺少正文内容')
  const coreXml = archiveText(archive, 'docProps/core.xml')
  const relationships = wordHyperlinkRelationships(archiveText(archive, 'word/_rels/document.xml.rels'))
  const title = xmlElementText(coreXml, 'title') || fileBaseName(fileName)
  const content = normalizeArchiveText(wordDocumentMarkdown(documentXml, relationships, title))
  if (!content) throw new Error('DOCX 没有可导入的文本内容')
  return {
    content,
    title,
    identifier: xmlElementText(coreXml, 'identifier'),
    creator: xmlElementText(coreXml, 'creator'),
    lastModifiedBy: xmlElementText(coreXml, 'lastModifiedBy'),
    created: xmlElementText(coreXml, 'created'),
    modified: xmlElementText(coreXml, 'modified'),
  }
}

export async function unzipTextArchive(
  data: Uint8Array,
  maxExpandedBytes = MAX_EXPANDED_BYTES,
  maxArchiveBytes = DOCUMENT_ARCHIVE_MAX_BYTES,
  maxEntries = DOCUMENT_ARCHIVE_MAX_ENTRIES,
) {
  if (data.byteLength > maxArchiveBytes) {
    return Promise.reject(new Error(`文档压缩文件超过 ${formatBytes(maxArchiveBytes)}，请拆分后导入`))
  }
  const tooMany = () => new Error(`文档压缩包条目超过 ${maxEntries} 个，请拆分后导入`)
  const tooLarge = () => new Error(`文档解压后的文本内容超过 ${formatBytes(maxExpandedBytes)}，请拆分后导入`)
  let declared = 0
  let entries = 0
  // 先只读目录做快速拒绝，不让解压器按不可信的声明长度预分配。
  await new Promise<void>((resolve, reject) => {
    unzip(data, { filter(file) {
      if (++entries > maxEntries) throw tooMany()
      if (ARCHIVE_TEXT_FILE_PATTERN.test(file.name)) declared += file.originalSize
      return false
    } }, (error) => error ? reject(new Error('文档压缩包无法读取', { cause: error })) : resolve())
  })
  if (declared > maxExpandedBytes) throw tooLarge()

  const archive = Object.create(null) as Unzipped
  let expanded = 0
  let pending = 0
  let seen = 0
  const stream = new Unzip((file) => {
    if (++seen > maxEntries) throw tooMany()
    if (!ARCHIVE_TEXT_FILE_PATTERN.test(file.name)) return
    pending += 1
    const chunks: Uint8Array[] = []
    let size = 0
    file.ondata = (error, chunk, final) => {
      // UnzipInflate 会把回调抛出的超限错误再交回 ondata，保留明确的超限提示。
      if (error) throw expanded > maxExpandedBytes ? tooLarge() : new Error('文档压缩包无法读取', { cause: error })
      expanded += chunk.byteLength
      if (expanded > maxExpandedBytes) throw tooLarge()
      chunks.push(chunk)
      size += chunk.byteLength
      if (!final) return
      const bytes = new Uint8Array(size)
      let offset = 0
      for (const part of chunks) { bytes.set(part, offset); offset += part.byteLength }
      archive[file.name] = bytes
      pending -= 1
    }
    file.start()
  })
  stream.register(UnzipInflate)
  // 小块同步解压，超出实际字节预算时立即停止，不再投喂后续数据。
  const step = 4096
  for (let offset = 0; offset < data.length; offset += step) {
    stream.push(data.subarray(offset, offset + step), offset + step >= data.length)
  }
  if (pending || seen !== entries) throw new Error('文档压缩包无法读取')
  return archive
}

export function archiveText(archive: Unzipped, path: string) {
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

export function xmlElementText(xml: string, localName: string) {
  return xmlElementTexts(xml, localName)[0] ?? ''
}

export function xmlElementTexts(xml: string, localName: string) {
  const pattern = new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${localName}>`, 'gi')
  return [...`${xml ?? ''}`.matchAll(pattern)]
    .map((match) => decodeMarkupText(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

export function xmlTags(xml: string, localName: string) {
  return `${xml ?? ''}`.match(new RegExp(`<(?:[\\w-]+:)?${localName}\\b[^>]*\\/?>`, 'gi')) ?? []
}

export function xmlAttributeFromTag(xml: string, localName: string, attribute: string) {
  const tag = xmlTags(xml, localName)[0] ?? ''
  return xmlAttribute(tag, attribute)
}

export function xmlAttribute(tag: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return decodeMarkupText(match?.[1] ?? match?.[2] ?? '')
}

export function decodeMarkupText(value: string) {
  return `${value ?? ''}`
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_match: string, hex: string) => numericEntityText(hex, 16))
    .replace(/&#(\d+);/g, (_match: string, decimal: string) => numericEntityText(decimal, 10))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
}

function numericEntityText(value: string, radix: number) {
  const codePoint = Number.parseInt(value, radix)
  if (!Number.isSafeInteger(codePoint) || codePoint < 0 || codePoint > 0x10FFFF || (codePoint >= 0xD800 && codePoint <= 0xDFFF)) {
    return '\uFFFD'
  }
  return String.fromCodePoint(codePoint)
}

export function resolveArchivePath(base: string, href: string) {
  return normalizeArchivePath(`${base}/${href.split(/[?#]/)[0]}`)
}

export function normalizeArchivePath(value: string) {
  const parts: string[] = []
  for (const part of `${value ?? ''}`.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

export function archiveDirectory(path: string) {
  const normalized = normalizeArchivePath(path)
  return normalized.includes('/') ? normalized.slice(0, normalized.lastIndexOf('/')) : ''
}

export function markdownStartsWithTitle(markdown: string, title: string) {
  const firstLine = markdown.split('\n').find((line) => line.trim())?.replace(/^#{1,6}\s+/, '').trim() ?? ''
  return firstLine.toLocaleLowerCase() === title.trim().toLocaleLowerCase()
}

export function httpUrlOrNull(value: string | null | undefined) {
  const text = `${value ?? ''}`.trim()
  if (!/^https?:\/\//i.test(text)) return null
  try {
    const url = new URL(text)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

export function fileBaseName(value: string) {
  return `${value ?? ''}`.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '').trim() || '导入文档'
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

function wordHeadingLevel(style: string) {
  const match = /(?:Heading|标题)\s*([1-6])/i.exec(style)
  return match ? Number(match[1]) : 0
}

function escapeMarkdownLinkText(value: string) {
  return value.replace(/[[\]]/g, '\\$&')
}

function normalizeArchiveText(content: string) {
  const text = `${content ?? ''}`
  if (
    text
    && text.charCodeAt(0) !== 0xFEFF
    && !text.includes('\r')
    && !text.includes('\u00a0')
    && !/[ \t]\n/.test(text)
    && text === text.trim()
  ) {
    return text
  }
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

function formatBytes(value: number) {
  return `${Math.ceil(value / (1024 * 1024))} MB`
}
