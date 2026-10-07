import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { hierarchicalFileOutline } from './library-file-outline.mjs'
import { LIBRARY_FILE_TEXT_MAX_BYTES } from './library-file-config.mjs'

function xmlText(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[a-f0-9]+);/gi, (entity) => {
    const replacements = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }
    if (replacements[entity]) return replacements[entity]
    const code = entity[2]?.toLowerCase() === 'x' ? parseInt(entity.slice(3, -1), 16) : Number(entity.slice(2, -1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

function attribute(tag, name) { return xmlText(new RegExp(`\\b${name}=["']([^"']*)["']`).exec(tag)?.[1] || '') }

// 中文注释：阅读副本从 OOXML 生成，原 DOCX 始终保留。复杂版式、浮动对象与分页仅由 Office PDF 预览承担。
export async function docxReadingPreview(extracted) {
  const files = new Map(extracted.files.map((file) => [file.relativePath, file]))
  const document = files.get('word/document.xml')
  if (!document) throw new Error('DOCX 缺少 word/document.xml')
  if (document.size > LIBRARY_FILE_TEXT_MAX_BYTES) throw new Error('DOCX 正文超过阅读预览预算')
  const [xml, stylesXml, relationshipXml] = await Promise.all([
    readFile(document.sourcePath, 'utf8'),
    files.has('word/styles.xml') && files.get('word/styles.xml').size <= LIBRARY_FILE_TEXT_MAX_BYTES ? readFile(files.get('word/styles.xml').sourcePath, 'utf8') : '',
    files.has('word/_rels/document.xml.rels') && files.get('word/_rels/document.xml.rels').size <= LIBRARY_FILE_TEXT_MAX_BYTES ? readFile(files.get('word/_rels/document.xml.rels').sourcePath, 'utf8') : '',
  ])
  const relationships = new Map()
  for (const match of relationshipXml.matchAll(/<Relationship\b[^>]*\/?\s*>/g)) {
    const target = attribute(match[0], 'Target')
    if (attribute(match[0], 'TargetMode') !== 'External') relationships.set(attribute(match[0], 'Id'), path.posix.normalize(path.posix.join('word', target)))
  }
  const levels = new Map()
  const parents = new Map()
  const headings = []
  for (const match of stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attribute(match[1], 'w:styleId')
    const outline = /<w:outlineLvl\b[^>]*w:val=["'](\d+)["']/.exec(match[2])
    const heading = /(?:Heading|标题)\s*([1-9])/i.exec(id)
    if (outline && Number(outline[1]) < 9) levels.set(id, Number(outline[1]) + 1)
    else if (heading) levels.set(id, Number(heading[1]))
    const parent = /<w:basedOn\b[^>]*w:val=["']([^"']+)["']/.exec(match[2])
    if (parent) parents.set(id, parent[1])
  }
  const resolveLevel = (id) => {
    const seen = new Set()
    while (id && !seen.has(id)) { if (levels.has(id)) return levels.get(id); seen.add(id); id = parents.get(id) }
    return 0
  }
  const paragraph = (body) => {
    const style = /<w:pStyle\b[^>]*w:val=["']([^"']+)["']/.exec(body)?.[1]
    const directLevel = /<w:outlineLvl\b[^>]*w:val=["'](\d+)["']/.exec(body)
    const level = directLevel && Number(directLevel[1]) < 9 ? Number(directLevel[1]) + 1 : resolveLevel(style)
    const segments = []
    for (const token of body.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<a:blip\b[^>]*\/>/g)) {
      if (token[1] !== undefined) segments.push(xmlText(token[1]))
      else if (token[0].startsWith('<w:tab')) segments.push('    ')
      else if (token[0].startsWith('<w:br')) segments.push('\n')
      else {
        const resourcePath = relationships.get(attribute(token[0], 'r:embed'))
        if (resourcePath && files.has(resourcePath)) segments.push(`![${path.posix.basename(resourcePath)}](${resourcePath})`)
      }
    }
    const text = segments.join('')
    const prefix = level ? `${'#'.repeat(Math.min(6, level))} ` : /<w:numPr\b/.test(body) ? '- ' : ''
    if (level && text.trim()) headings.push({ title: text.trim(), level, lineText: `${prefix}${text.split('\n')[0]}` })
    return text.trim() ? `${prefix}${text}` : ''
  }
  const chunks = []
  for (const token of xml.matchAll(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    if (!token[0].startsWith('<w:tbl')) { chunks.push(paragraph(token[1])); continue }
    const rows = [...token[0].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((row) => [...row[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)]
      .map((cell) => [...cell[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => paragraph(p[1])).join('<br>').replace(/\|/g, '\\|')))
    if (rows.length) {
      const columns = Math.max(...rows.map((row) => row.length))
      const renderRow = (row) => `| ${Array.from({ length: columns }, (_, index) => row[index] || '').join(' | ')} |`
      chunks.push([renderRow(rows[0]), renderRow(Array(columns).fill('---')), ...rows.slice(1).map(renderRow)].join('\n'))
    }
  }
  const content = chunks.join('\n\n')
  const lines = content.split('\n')
  let previousLine = 0
  const outline = hierarchicalFileOutline(headings.map(({ lineText, ...heading }) => {
    // 匹配实际序列化标题，避免正文同名文字或连续重复标题指向前一段。
    const index = lines.findIndex((line, lineIndex) => lineIndex >= previousLine
      && (line.startsWith(lineText) || line.includes(`| ${lineText}`) || line.includes(`<br>${lineText}`)))
    if (index >= 0) previousLine = index + 1
    return { ...heading, target: index >= 0 ? `line:${index + 1}` : `text:${heading.title}` }
  }))
  return { content, outline, resourcePaths: [...new Set(relationships.values())].filter((value) => files.has(value) && value.startsWith('word/media/')) }
}