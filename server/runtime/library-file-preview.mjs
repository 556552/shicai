import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { libraryMimeForName, resolveLibraryFilePath, storeLibraryFileFromPath } from '../media/library-files.mjs'
import {
  LIBRARY_FILE_ARCHIVE_EXTERNAL, LIBRARY_FILE_BUNDLE_MAX_BYTES, LIBRARY_FILE_MAX_RESOURCES,
  LIBRARY_FILE_STAGING_ROOT, LIBRARY_FILE_TEXT_MAX_BYTES, LIBRARY_FILE_CONVERSION_TIMEOUT_MS,
} from './library-file-config.mjs'
import { extractLibraryArchive } from './library-file-archive.mjs'
import { fetchLibraryExternalResource } from './library-file-external.mjs'
import { convertLibraryOfficePdf } from './library-file-conversion.mjs'
import { docxReadingPreview } from './library-file-docx.mjs'
import { htmlFileOutline, markdownFileOutline } from './library-file-outline.mjs'

const OFFICE_EXTENSIONS = new Set(['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.rtf'])
const TEXT_EXTENSIONS = new Set(['.txt', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.js', '.ts', '.py', '.log', '.sql'])
const digest = (value) => createHash('sha256').update(value).digest('hex')
const ATTACHMENT_URL_PATTERN = /\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|rtf|epub|zip|7z|rar|tar|gz|png|jpe?g|gif|webp|avif|svg|bmp|ico|heic|mp[34]|m4a|wav|ogg|webm|mov|flac|csv|txt|md|markdown)(?:[?#]|$)/i

export function libraryExternalLinks(source) {
  const links = new Set()
  const imageReferences = new Set([...source.matchAll(/!\[([^\]]*)\](?:\[([^\]]*)\])?/g)].map((match) => (match[2] || match[1]).trim().toLowerCase()))
  for (const match of source.matchAll(/(!?)\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>]+)>?/g)) {
    if (match[1] || ATTACHMENT_URL_PATTERN.test(match[2])) links.add(match[2])
  }
  for (const match of source.matchAll(/^\s{0,3}\[([^\]]+)\]:\s*<?(https?:\/\/[^\s>]+)>?/gm)) {
    if (imageReferences.has(match[1].trim().toLowerCase()) || ATTACHMENT_URL_PATTERN.test(match[2])) links.add(match[2])
  }
  for (const match of source.matchAll(/<(?:img|link|source|video|audio|a)\b([^>]*)>/gi)) {
    for (const attribute of match[1].matchAll(/\b(?:src|href|poster)\s*=\s*["'](https?:\/\/[^"']+)["']/gi)) {
      if (!/^<a\b/i.test(match[0]) || ATTACHMENT_URL_PATTERN.test(attribute[1])) links.add(attribute[1])
    }
    for (const attribute of match[1].matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) {
      for (const candidate of attribute[1].split(',')) {
        const value = candidate.trim().split(/\s+/)[0]
        if (/^https?:\/\//i.test(value)) links.add(value)
      }
    }
  }
  for (const match of source.matchAll(/url\(\s*["']?(https?:\/\/[^)'"\s]+)|@import\s+["'](https?:\/\/[^"']+)/gi)) links.add(match[1] || match[2])
  return [...links]
}

export function libraryPreviewKind(name, mimeType) {
  const extension = path.extname(name).toLowerCase()
  if (extension === '.md' || extension === '.markdown') return 'markdown'
  if (mimeType === 'application/pdf') return 'pdf'
  if (/^image\/(?:jpeg|png|webp|gif|avif|bmp|x-icon)$/.test(mimeType)) return 'image'
  if (mimeType.startsWith('audio/')) return 'audio'
  if (mimeType.startsWith('video/')) return 'video'
  if (extension === '.zip') return 'archive'
  if (OFFICE_EXTENSIONS.has(extension)) return 'pdf'
  if (TEXT_EXTENSIONS.has(extension) || mimeType === 'text/plain') return 'text'
  return 'download'
}

function resourceMetadata(stored, relativePath, role = 'resource', mimeType = libraryMimeForName(relativePath)) {
  return { relative_path: relativePath, path_hash: digest(relativePath), role, file_name: path.posix.basename(relativePath),
    mime_type: mimeType, file_size: stored.size, content_hash: stored.sha256, file_path: stored.filePath }
}

export async function buildLibraryFilePreview(file, existingResources = []) {
  const metadata = JSON.parse(file.metadata_json || '{}')
  const snapshots = existingResources.filter((resource) => resource.role === 'snapshot' && ['application/pdf', 'text/html'].includes(resource.mime_type))
  const selectedSnapshot = snapshots.at(-1)
  if (selectedSnapshot && selectedSnapshot.mime_type === 'application/pdf') return { kind: 'pdf', status: 'ready',
    previewPath: selectedSnapshot.file_path, outline: [], metadata: { ...metadata, primaryRelativePath: selectedSnapshot.relative_path }, resources: [], error: '' }
  const originalPath = resolveLibraryFilePath(file.file_path)
  const extension = path.extname(file.file_name).toLowerCase()
  const kind = selectedSnapshot ? 'html' : libraryPreviewKind(file.file_name, file.mime_type)
  const result = { kind, status: kind === 'download' ? 'unsupported' : 'ready', previewPath: null,
    outline: [], metadata, resources: [], error: '' }
  if (kind === 'download') return result
  await mkdir(LIBRARY_FILE_STAGING_ROOT, { recursive: true })
  const temporaryDirectory = await mkdtemp(path.join(LIBRARY_FILE_STAGING_ROOT, 'preview-'))
  const deadline = Date.now() + LIBRARY_FILE_CONVERSION_TIMEOUT_MS
  try {
    let markdown = null
    let htmlSnapshot = null
    const add = async (sourcePath, relativePath, role = 'resource', mimeType, expectedHash) => {
      if (Date.now() > deadline) throw new Error('文件预览处理超时，原文件已保留')
      const same = expectedHash ? existingResources.find((resource) => resource.role === role && resource.relative_path === relativePath && resource.content_hash === expectedHash) : null
      if (same) return same
      const stored = await storeLibraryFileFromPath(sourcePath, { name: relativePath, maxBytes: LIBRARY_FILE_BUNDLE_MAX_BYTES })
      const resource = resourceMetadata(stored, relativePath, role, mimeType)
      result.resources.push(resource)
      return resource
    }
    if (selectedSnapshot) {
      if (Number(selectedSnapshot.file_size) > LIBRARY_FILE_TEXT_MAX_BYTES) throw new Error('HTML 快照超过在线阅读预算')
      htmlSnapshot = await readFile(resolveLibraryFilePath(selectedSnapshot.file_path), 'utf8')
      result.previewPath = selectedSnapshot.file_path
      result.outline = htmlFileOutline(htmlSnapshot)
      metadata.primaryRelativePath = selectedSnapshot.relative_path
    } else if (kind === 'markdown' || kind === 'text') {
      if (Number(file.file_size) > LIBRARY_FILE_TEXT_MAX_BYTES) throw new Error('正文超过在线阅读预算，请下载原文件')
      markdown = await readFile(originalPath, 'utf8')
      if (kind === 'markdown') { result.outline = markdownFileOutline(markdown); metadata.primaryRelativePath = file.relative_path }
    } else if (kind === 'archive') {
      const extracted = await extractLibraryArchive(originalPath, path.join(temporaryDirectory, 'archive'))
      metadata.directories = extracted.directories
      // 所有文件保留完整路径；优先 README/index Markdown，其余类型仍能在资源树中逐项下载/查看。
      const markdownFiles = extracted.files.filter((entry) => /\.(?:md|markdown)$/i.test(entry.relativePath))
        .sort((left, right) => (/^(?:readme|index)\.(?:md|markdown)$/i.test(path.posix.basename(left.relativePath)) ? 0 : 1)
          - (/^(?:readme|index)\.(?:md|markdown)$/i.test(path.posix.basename(right.relativePath)) ? 0 : 1) || left.relativePath.localeCompare(right.relativePath))
      const primary = markdownFiles[0]
      for (const entry of extracted.files) {
        const resource = await add(entry.sourcePath, entry.relativePath, 'resource', undefined, entry.sha256)
        if (entry === primary && entry.size <= LIBRARY_FILE_TEXT_MAX_BYTES) {
          markdown = await readFile(entry.sourcePath, 'utf8')
          result.kind = 'markdown'; result.previewPath = resource.file_path
          metadata.primaryRelativePath = entry.relativePath
          result.outline = markdownFileOutline(markdown)
        }
      }
    } else if (OFFICE_EXTENSIONS.has(extension)) {
      let reading
      if (extension === '.docx') {
        try {
          const extracted = await extractLibraryArchive(originalPath, path.join(temporaryDirectory, 'docx'))
          reading = await docxReadingPreview(extracted)
          metadata.documentOutline = reading.outline
          for (const entry of extracted.files.filter((entry) => reading.resourcePaths.includes(entry.relativePath))) await add(entry.sourcePath, entry.relativePath)
          const readingPath = path.join(temporaryDirectory, 'reading.md')
          await writeFile(readingPath, reading.content, { mode: 0o600 })
          const readingResource = await add(readingPath, 'reading.md', 'preview', 'text/markdown')
          metadata.readingRelativePath = readingResource.relative_path
        } catch (error) { metadata.readingError = error.message }
      }
      let officeOutput
      try {
        officeOutput = await convertLibraryOfficePdf(originalPath)
        const pdfResource = await add(officeOutput.sourcePath, 'preview.pdf', 'preview', 'application/pdf')
        result.kind = 'pdf'; result.previewPath = pdfResource.file_path; metadata.primaryRelativePath = pdfResource.relative_path
        // PDF 页码由阅读器的真实 PDF outline 提供，不将 DOCX 段落行号冒充 PDF 页位置。
        result.outline = []
      } catch (error) {
        if (!reading) throw error
        const resource = result.resources.find((entry) => entry.relative_path === 'reading.md')
        result.kind = 'markdown'; result.previewPath = resource.file_path; result.outline = reading.outline
        metadata.primaryRelativePath = 'reading.md'
        result.error = `${error.message}。已提供 DOCX 阅读副本；复杂版式和分页可能与原文件不同。`
      } finally { if (officeOutput) await rm(officeOutput.temporaryDirectory, { recursive: true, force: true }) }
    }
    const archiveExternal = metadata.archiveExternal ?? LIBRARY_FILE_ARCHIVE_EXTERNAL
    if ((markdown !== null || htmlSnapshot !== null) && archiveExternal) {
      const source = markdown ?? htmlSnapshot
      const links = libraryExternalLinks(source)
      if (links.length + existingResources.length + result.resources.length > LIBRARY_FILE_MAX_RESOURCES) throw new Error('文档外链超过资源数量预算')
      const resourceLinks = { ...(metadata.resourceLinks || {}) }
      const resourceSources = { ...(metadata.resourceSources || {}) }
      const warnings = []
      let bytes = result.resources.reduce((sum, resource) => sum + resource.file_size, 0)
      for (let linkIndex = 0; linkIndex < links.length; linkIndex += 1) {
        const link = links[linkIndex]
        if (resourceLinks[link] && [...existingResources, ...result.resources].some((resource) => resource.relative_path === resourceLinks[link])) continue
        try {
          const remaining = deadline - Date.now()
          if (remaining <= 0) throw new Error('外链归档处理超时')
          const fetched = await fetchLibraryExternalResource(link, { timeoutMs: Math.min(remaining, 15_000) })
          bytes += fetched.buffer.length
          if (bytes > LIBRARY_FILE_BUNDLE_MAX_BYTES) throw new Error('外链归档超过资源包容量预算')
          const remotePath = `_remote/${digest(link)}${path.extname(new URL(link).pathname).replace(/[^.a-zA-Z0-9]/g, '').slice(0, 12) || '.bin'}`
          const localPath = path.join(temporaryDirectory, digest(link))
          await writeFile(localPath, fetched.buffer, { mode: 0o600 })
          await add(localPath, remotePath, 'resource', fetched.mimeType)
          resourceLinks[link] = remotePath
          resourceSources[remotePath] = fetched.finalUrl
          if (fetched.mimeType === 'text/css') {
            // 仅递归样式依赖，不把普通网页超链接变成爬站任务。
            const css = fetched.buffer.toString('utf8')
            for (const dependency of css.matchAll(/url\(\s*["']?([^)'"\s]+)|@import\s+["']([^"']+)/gi)) {
              const value = dependency[1] || dependency[2]
              if (/^(?:data:|#)/i.test(value)) continue
              const resolved = new URL(value, fetched.finalUrl).href
              if (!/^https?:/i.test(resolved) || links.includes(resolved)) continue
              if (links.length + existingResources.length + result.resources.length >= LIBRARY_FILE_MAX_RESOURCES) throw new Error('样式依赖超过资源数量预算')
              links.push(resolved)
            }
          }
        } catch (error) { warnings.push(`${link}：${error.message}`) }
      }
      metadata.resourceLinks = resourceLinks
      metadata.resourceSources = resourceSources
      metadata.archiveWarnings = warnings
      if (warnings.length) result.error = `${warnings.length} 个外链资源未完成归档，原链接与正文已保留；可重试。`
    }
    return result
  } catch (error) {
    // 已产生的派生物由调用方在 CAS 失败/异常时统一回收；原文件从不在转换失败分支删除。
    error.libraryWrittenPaths = result.resources.map((resource) => resource.file_path)
    throw error
  } finally { await rm(temporaryDirectory, { recursive: true, force: true }) }
}