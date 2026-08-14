import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { strFromU8, unzip } from 'fflate'
import { isSafeRegexPattern } from '../../shared/safeRegex.mjs'
import {
  AUTOMATION_IMPORT_MAX_ARCHIVE_ENTRIES,
  AUTOMATION_IMPORT_MAX_EXPANDED_BYTES,
} from './config.mjs'

export const DIRECTORY_IMPORT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.xlsx',
  '.docx',
  '.epub',
  '.html',
  '.htm',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
])

const IMAGE_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}
const MAX_TEXT_BLOCK_CHARS = 8_000
const MAX_DIRECTORY_RULE_REGEX_INPUT_CHARS = 12_000

export async function parseDirectoryImportFile(filePath) {
  const extension = path.extname(filePath).toLowerCase()
  const fileName = path.basename(filePath)
  if (!DIRECTORY_IMPORT_EXTENSIONS.has(extension)) throw new Error(`不支持的自动导入格式：${extension || fileName}`)
  if (IMAGE_MIME_TYPES[extension]) {
    const buffer = await readFile(filePath)
    return {
      sourceType: 'directory-image',
      content: '',
      items: [{
        title: path.basename(fileName, extension),
        text: '',
        tags: ['来源_图片', '来源_目录'],
        sourceMeta: { sourceType: 'image', sourceFileName: fileName, sourcePath: filePath },
        asset: { fileName, mimeType: IMAGE_MIME_TYPES[extension], buffer },
      }],
    }
  }

  let content
  let rows = []
  let sourceType = 'directory-text'
  if (extension === '.xlsx') {
    const { default: readWorkbook } = await import('read-excel-file/node')
    const sheets = await readWorkbook(filePath)
    rows = sheets.flatMap(({ sheet, data }) => data
      .map((row) => row.map(cellText).filter(Boolean).join('\t').trim())
      .filter(Boolean)
      .map((row) => sheets.length > 1 ? `[${sheet}]\t${row}` : row))
  } else if (extension === '.docx') {
    content = await docxText(await readFile(filePath))
    sourceType = 'directory-docx'
  } else if (extension === '.epub') {
    content = await epubText(await readFile(filePath))
    sourceType = 'directory-epub'
  } else if (extension === '.html' || extension === '.htm') {
    content = htmlText(await readFile(filePath, 'utf8'))
    sourceType = 'directory-html'
  } else if (extension === '.pdf') {
    content = await pdfText(await readFile(filePath))
    sourceType = 'directory-pdf-text'
  } else {
    const text = await readFile(filePath, 'utf8')
    if (extension === '.json') rows = jsonRows(text)
    else if (extension === '.csv' || extension === '.tsv') rows = delimitedRows(text, extension === '.tsv' ? '\t' : ',')
    else content = normalizeText(text)
  }

  const blocks = rows.length ? rows : smartTextBlocks(content ?? '', extension)
  if (!blocks.length) throw new Error('文件没有可导入的文本内容')
  return {
    sourceType,
    content: content ?? rows.join('\n'),
    items: blocks.map((text, index) => ({
      title: blocks.length === 1
        ? path.basename(fileName, extension)
        : `${path.basename(fileName, extension)} ${index + 1}`,
      text,
      tags: ['来源_文档', '来源_目录'],
      sourceMeta: {
        sourceType,
        sourceFileName: fileName,
        sourcePath: filePath,
        blockIndex: index,
        blockCount: blocks.length,
      },
    })),
  }
}

export function applyDirectoryImportRules(items, input, rules) {
  const normalizedRules = normalizeDirectoryImportRules(rules)
  return items.map((item) => {
    const matched = normalizedRules.find((rule) => {
      const value = rule.field === 'path'
        ? input.filePath
        : rule.field === 'content'
          ? item.text
          : input.fileName
      return rule.matchMode === 'regex'
        ? new RegExp(rule.pattern, rule.caseSensitive ? '' : 'i').test(`${value ?? ''}`.slice(0, MAX_DIRECTORY_RULE_REGEX_INPUT_CHARS))
        : rule.caseSensitive
          ? value.includes(rule.pattern)
          : value.toLocaleLowerCase().includes(rule.pattern.toLocaleLowerCase())
    })
    if (!matched) return item
    return {
      ...item,
      targetGroupId: matched.targetGroupId,
      tags: [...new Set([...(item.tags ?? []), ...matched.tags])],
      sourceMeta: { ...(item.sourceMeta ?? {}), directoryRuleName: matched.name },
    }
  })
}

export function normalizeDirectoryImportRules(value) {
  let source = value
  if (typeof value === 'string') {
    if (!value.trim()) return []
    try {
      source = JSON.parse(value)
    } catch {
      throw new Error('目录分配规则必须是有效的 JSON 数组')
    }
  }
  if (!Array.isArray(source)) throw new Error('目录分配规则必须是 JSON 数组')
  return source.slice(0, 100).map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`目录分配规则 ${index + 1} 无效`)
    const field = ['fileName', 'path', 'content'].includes(entry.field) ? entry.field : 'fileName'
    const matchMode = entry.matchMode === 'regex' ? 'regex' : 'contains'
    const pattern = `${entry.pattern ?? ''}`.trim().slice(0, 500)
    const targetGroupId = Number(entry.targetGroupId)
    if (!pattern || !Number.isSafeInteger(targetGroupId) || targetGroupId <= 0) {
      throw new Error(`目录分配规则 ${index + 1} 缺少匹配内容或目标素材库`)
    }
    if (matchMode === 'regex') {
      if (!isSafeRegexPattern(pattern, 500)) {
        throw new Error(`目录分配规则 ${index + 1} 的正则表达式存在高风险重复匹配`)
      }
      try {
        new RegExp(pattern)
      } catch {
        throw new Error(`目录分配规则 ${index + 1} 的正则表达式无效`)
      }
    }
    return {
      name: `${entry.name ?? `规则 ${index + 1}`}`.trim().slice(0, 80),
      field,
      matchMode,
      pattern,
      targetGroupId,
      caseSensitive: Boolean(entry.caseSensitive),
      tags: Array.isArray(entry.tags)
        ? [...new Set(entry.tags.map((tag) => `${tag ?? ''}`.trim().slice(0, 32)).filter(Boolean))].slice(0, 20)
        : [],
    }
  })
}

function smartTextBlocks(content, extension) {
  const text = normalizeText(content)
  if (!text) return []
  if (extension === '.txt') {
    const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
    if (lines.length > 1 && lines.every((line) => line.length <= MAX_TEXT_BLOCK_CHARS)) return lines
  }
  const headings = text.split(/(?=^#{1,6}\s+)/m).map((block) => block.trim()).filter(Boolean)
  const structural = headings.length > 1
    ? headings
    : text.split(/\n\s*\n+/).map((block) => block.trim()).filter(Boolean)
  return structural.flatMap(splitLongText)
}

function splitLongText(text) {
  if (text.length <= MAX_TEXT_BLOCK_CHARS) return [text]
  const blocks = []
  let remaining = text
  while (remaining.length > MAX_TEXT_BLOCK_CHARS) {
    const window = remaining.slice(0, MAX_TEXT_BLOCK_CHARS + 1)
    const splitAt = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('。'), window.lastIndexOf('. '))
    const end = splitAt > MAX_TEXT_BLOCK_CHARS / 2 ? splitAt + 1 : MAX_TEXT_BLOCK_CHARS
    blocks.push(remaining.slice(0, end).trim())
    remaining = remaining.slice(end).trim()
  }
  if (remaining) blocks.push(remaining)
  return blocks
}

function jsonRows(content) {
  let parsed
  try {
    parsed = JSON.parse(`${content ?? ''}`.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('JSON 文件格式无效')
  }
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((value) => {
    if (['string', 'number', 'boolean'].includes(typeof value)) return [`${value}`.trim()]
    if (!value || typeof value !== 'object') return []
    const preferred = [value.title, value.name, value.value, value.text, value.content]
      .filter((entry) => ['string', 'number'].includes(typeof entry))
      .map((entry) => `${entry}`.trim())
      .filter(Boolean)
    return [preferred.length ? preferred.join('\n\n') : JSON.stringify(value, null, 2)]
  }).filter(Boolean)
}

function delimitedRows(content, delimiter) {
  const source = `${content ?? ''}`.replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (character === '"') quoted = false
      else cell += character
      continue
    }
    if (character === '"') quoted = true
    else if (character === delimiter) {
      row.push(cell)
      cell = ''
    } else if (character === '\r' || character === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      if (character === '\r' && source[index + 1] === '\n') index += 1
    } else cell += character
  }
  row.push(cell)
  rows.push(row)
  return rows.map((columns) => columns.map((value) => value.trim()).filter(Boolean).join('\t')).filter(Boolean)
}

async function docxText(buffer) {
  const archive = await unzipTextArchive(buffer, /^(?:word\/document|docProps\/core)\.xml$/i)
  const xml = archiveText(archive, 'word/document.xml')
  if (!xml) throw new Error('DOCX 缺少正文内容')
  return normalizeText(xml
    .replace(/<w:tab\b[^>]*\/>/gi, '\t')
    .replace(/<w:(?:br|cr)\b[^>]*\/>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&'))
}

async function epubText(buffer) {
  const archive = await unzipTextArchive(buffer, /\.(?:opf|xhtml|html|htm)$/i)
  const chapters = Object.entries(archive)
    .filter(([name]) => /\.(?:xhtml|html|htm)$/i.test(name))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, value]) => htmlText(strFromU8(value)))
    .filter(Boolean)
  if (!chapters.length) throw new Error('EPUB 没有可导入的正文内容')
  return chapters.join('\n\n')
}

function unzipTextArchive(buffer, pattern) {
  let entryCount = 0
  let expandedBytes = 0
  let limitError = ''
  return new Promise((resolve, reject) => {
    unzip(new Uint8Array(buffer), {
      filter: (file) => {
        entryCount += 1
        if (entryCount > AUTOMATION_IMPORT_MAX_ARCHIVE_ENTRIES) {
          limitError = `压缩包条目超过 ${AUTOMATION_IMPORT_MAX_ARCHIVE_ENTRIES} 个`
          return false
        }
        if (!pattern.test(file.name)) return false
        expandedBytes += Math.max(0, Number(file.originalSize) || 0)
        if (expandedBytes > AUTOMATION_IMPORT_MAX_EXPANDED_BYTES) {
          limitError = `解压后文本超过 ${AUTOMATION_IMPORT_MAX_EXPANDED_BYTES} 字节`
          return false
        }
        return true
      },
    }, (error, archive) => {
      if (limitError) reject(new Error(`${limitError}，请拆分后导入`))
      else if (error) reject(new Error('文档压缩包无法读取', { cause: error }))
      else resolve(archive)
    })
  })
}

function htmlText(html) {
  return normalizeText(`${html ?? ''}`
    .replace(/<(script|style|noscript|template|svg|canvas|iframe|form|nav|header|footer)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(?:p|div|article|section|main|h[1-6]|li|tr)>/gi, '\n\n')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&'))
}

async function pdfText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise
  try {
    const pages = []
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      const text = await page.getTextContent()
      pages.push(text.items.map((item) => `${item.str ?? ''}${item.hasEOL ? '\n' : ' '}`).join('').trim())
    }
    const content = normalizeText(pages.join('\n\f\n'))
    if (content.replace(/\s/g, '').length < 20) {
      throw new Error('扫描 PDF 没有可用文本层；OCR 本次未启用，请在统一导入中心按页面图片导入')
    }
    return content
  } finally {
    await pdf.destroy?.()
  }
}

function archiveText(archive, name) {
  const key = Object.keys(archive).find((entry) => entry.toLowerCase() === name.toLowerCase())
  return key ? strFromU8(archive[key]) : ''
}

function normalizeText(value) {
  return `${value ?? ''}`
    .replace(/^\uFEFF/, '')
    .replace(/\r\n|\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function cellText(value) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return `${value}`.trim()
}
