import { mkdir, mkdtemp, stat, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { libraryMimeForName, resolveLibraryFilePath, storeLibraryFileFromPath } from '../media/library-files.mjs'
import {
  LIBRARY_FILE_ARCHIVE_EXTERNAL, LIBRARY_FILE_BUNDLE_MAX_BYTES, LIBRARY_FILE_MAX_RESOURCES,
  LIBRARY_FILE_STAGING_ROOT, LIBRARY_FILE_TEXT_MAX_BYTES, LIBRARY_FILE_CONVERSION_TIMEOUT_MS, LIBRARY_FILE_EXTERNAL_TIMEOUT_MS,
  LIBRARY_FILE_EXTERNAL_ARCHIVE_TIMEOUT_MS, LIBRARY_FILE_EXTERNAL_CONCURRENCY,
} from './library-file-config.mjs'
import { extractLibraryArchive } from './library-file-archive.mjs'
import { fetchLibraryExternalResource } from './library-file-external.mjs'
import { convertLibraryOfficePdf } from './library-file-conversion.mjs'
import { docxReadingPreview } from './library-file-docx.mjs'
import { libraryMarkdownHtml, ATTACHMENT_URL_PATTERN } from './library-file-reading.mjs'
import { libraryHtmlLinks, libraryCssLinks } from './library-file-html.mjs'
import { libraryDirectories } from './library-file-directories.mjs'
import { readLibraryText } from './library-file-text.mjs'
import { runDocumentTask } from './document-task-client.mjs'

const OFFICE_EXTENSIONS = new Set(['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.rtf'])
const TEXT_EXTENSIONS = new Set(['.txt', '.csv', '.tsv', '.json', '.yaml', '.yml', '.xml', '.js', '.ts', '.py', '.log', '.sql'])
const digest = (value) => createHash('sha256').update(value).digest('hex')

export function libraryExternalLinks(source, html = false) {
  // Markdown 先按真实语法转静态 HTML，避免把围栏/行内代码里的图片语法误当附件。
  return libraryHtmlLinks(html ? source : libraryMarkdownHtml(source), (url) => ATTACHMENT_URL_PATTERN.test(url))
}

export function libraryPreviewKind(name, mimeType) {
  const extension = path.extname(name).toLowerCase()
  if (extension === '.md' || extension === '.markdown') return 'markdown'
  if (mimeType === 'text/html') return 'html'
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

export async function buildLibraryFilePreview(file, existingResources = [], options = {}) {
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
    const documents = new Map()
    const resourceKey = (resource) => `${resource.role}:${resource.relative_path}`
    const available = new Map(existingResources.map((resource) => [resourceKey(resource), resource]))
    const byPath = new Map(existingResources.map((resource) => [resource.relative_path, resource]))
    let availableBytes = [...available.values()].reduce((sum, resource) => sum + Number(resource.file_size), 0)
    let markdown = null
    let htmlSnapshot = null
    const add = async (sourcePath, relativePath, role = 'resource', mimeType, expectedHash) => {
      if (Date.now() > deadline) throw new Error('文件预览处理超时，原文件已保留')
      const candidate = available.get(`${role}:${relativePath}`)
      const same = expectedHash && candidate?.content_hash === expectedHash ? candidate : null
      if (same) {
        const info = await stat(resolveLibraryFilePath(same.file_path)).catch(() => null)
        if (info?.isFile() && info.size === Number(same.file_size)) return same
      }
      const key = `${role}:${relativePath}`
      if (!available.has(key) && available.size >= LIBRARY_FILE_MAX_RESOURCES) throw new Error('资源数量超过文件库预算')
      const stored = await storeLibraryFileFromPath(sourcePath, { name: relativePath, maxBytes: LIBRARY_FILE_BUNDLE_MAX_BYTES })
      const resource = resourceMetadata(stored, relativePath, role, mimeType)
      result.resources.push(resource)
      availableBytes += Number(resource.file_size) - Number(available.get(key)?.file_size || 0)
      available.set(key, resource)
      byPath.set(relativePath, resource)
      return resource
    }
    if (selectedSnapshot) {
      if (Number(selectedSnapshot.file_size) > LIBRARY_FILE_TEXT_MAX_BYTES) throw new Error('HTML 快照超过在线阅读预算')
      htmlSnapshot = await readLibraryText(resolveLibraryFilePath(selectedSnapshot.file_path))
      documents.set(selectedSnapshot.relative_path, { sourcePath: resolveLibraryFilePath(selectedSnapshot.file_path), html: true })
      result.previewPath = selectedSnapshot.file_path
      result.outline = await runDocumentTask({ operation: 'outline', source: htmlSnapshot, html: true })
      metadata.primaryRelativePath = selectedSnapshot.relative_path
    } else if (kind === 'markdown' || kind === 'text') {
      if (Number(file.file_size) > LIBRARY_FILE_TEXT_MAX_BYTES) throw new Error('正文超过在线阅读预算，请下载原文件')
      markdown = await readLibraryText(originalPath)
      if (kind === 'markdown') documents.set(file.relative_path, { sourcePath: originalPath, html: false })
      if (kind === 'markdown') { result.outline = await runDocumentTask({ operation: 'outline', source: markdown, html: false }); metadata.primaryRelativePath = file.relative_path }
    } else if (kind === 'html') {
      htmlSnapshot = await readLibraryText(originalPath)
      documents.set(file.relative_path, { sourcePath: originalPath, html: true })
      result.outline = await runDocumentTask({ operation: 'outline', source: htmlSnapshot, html: true })
      metadata.primaryRelativePath = file.relative_path
    } else if (kind === 'archive') {
      const extracted = await extractLibraryArchive(originalPath, path.join(temporaryDirectory, 'archive'))
      metadata.directories = libraryDirectories([...(metadata.directories || []), ...extracted.directories], extracted.files.map((entry) => entry.relativePath))
      // 所有文件保留完整路径；优先 README/index Markdown，其余类型仍能在资源树中逐项下载/查看。
      const markdownFiles = extracted.files.filter((entry) => /\.(?:md|markdown)$/i.test(entry.relativePath))
        .sort((left, right) => (/^(?:readme|index)\.(?:md|markdown)$/i.test(path.posix.basename(left.relativePath)) ? 0 : 1)
          - (/^(?:readme|index)\.(?:md|markdown)$/i.test(path.posix.basename(right.relativePath)) ? 0 : 1) || left.relativePath.localeCompare(right.relativePath))
      const primary = markdownFiles[0]
      for (const entry of extracted.files) {
        const resource = await add(entry.sourcePath, entry.relativePath, 'resource', undefined, entry.sha256)
        if (entry === primary && entry.size <= LIBRARY_FILE_TEXT_MAX_BYTES) {
          markdown = await readLibraryText(entry.sourcePath)
          result.kind = 'markdown'; result.previewPath = resource.file_path
          metadata.primaryRelativePath = entry.relativePath
          result.outline = await runDocumentTask({ operation: 'outline', source: markdown, html: false })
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
    // 不只处理主 README：已上传/解包的每份可阅读 MD、HTML 都归档其依赖，仍保持唯一主阅读入口。
    for (const resource of available.values()) {
      if (documents.has(resource.relative_path) || !['text/markdown', 'text/html'].includes(resource.mime_type)) continue
      if (Number(resource.file_size) > LIBRARY_FILE_TEXT_MAX_BYTES) continue
      if (Date.now() > deadline) throw new Error('文件预览处理超时，原文件已保留')
      documents.set(resource.relative_path, { sourcePath: resolveLibraryFilePath(resource.file_path), html: resource.mime_type === 'text/html' })
    }
    const archiveExternal = metadata.archiveExternal ?? LIBRARY_FILE_ARCHIVE_EXTERNAL
    if (documents.size && archiveExternal) {
      const links = [], queuedLinks = new Set()
      const resourceLinks = { ...(metadata.resourceLinks || {}) }
      const resourceSources = { ...(metadata.resourceSources || {}) }
      const warnings = []
      const queueLink = (link) => {
        if (queuedLinks.has(link)) return
        if (links.length >= LIBRARY_FILE_MAX_RESOURCES * 2) throw new Error('文档依赖发现数量超过处理预算')
        queuedLinks.add(link); links.push(link)
      }
      for (const document of documents.values()) {
        if (Date.now() > deadline) throw new Error('文件预览处理超时，原文件已保留')
        for (const link of await runDocumentTask({ operation: 'links', source: await readLibraryText(document.sourcePath), html: document.html })) queueLink(link)
        // 有界文档逐份解析后让出事件循环，不把整个资源包 AST 同时驻留内存。
        await new Promise((resolve) => setImmediate(resolve))
      }
      const findMapped = (link) => byPath.get(resourceLinks[link])
      const archiveDeadline = Math.min(deadline, Date.now() + LIBRARY_FILE_EXTERNAL_ARCHIVE_TIMEOUT_MS)
      const prepareLink = async (link) => {
        const remaining = archiveDeadline - Date.now()
        if (remaining <= 0) throw new Error('外链归档处理超时')
        const resource = findMapped(link)
        if (resource) {
          const info = await stat(resolveLibraryFilePath(resource.file_path)).catch(() => null)
          if (info?.isFile() && info.size === Number(resource.file_size)) {
            return { resource, css: resource.mime_type === 'text/css' ? await readLibraryText(resolveLibraryFilePath(resource.file_path)) : undefined }
          }
        }
        const remotePath = resourceLinks[link] || `_remote/${digest(link)}${path.extname(new URL(link).pathname).replace(/[^.a-zA-Z0-9]/g, '').slice(0, 12) || '.bin'}`
        if (!available.has(`resource:${remotePath}`) && available.size >= LIBRARY_FILE_MAX_RESOURCES) throw new Error('文档外链超过资源数量预算')
        // 每批最多保留配置数量的下载结果；总期限到达时主动取消真实请求。
        const controller = new AbortController()
        const timeoutMs = Math.min(remaining, LIBRARY_FILE_EXTERNAL_TIMEOUT_MS)
        let timer
        try {
          const fetched = await Promise.race([
            (options.fetchExternal || fetchLibraryExternalResource)(link, { timeoutMs, signal: controller.signal }),
            new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('外链归档处理超时')) }, timeoutMs) }),
          ])
          return { fetched, remotePath }
        } finally { clearTimeout(timer) }
      }
      // 网络下载有界并行；写入与容量核算按发现顺序串行，避免并发绕过资源预算。
      for (let linkIndex = 0; linkIndex < links.length;) {
        const batch = links.slice(linkIndex, linkIndex + LIBRARY_FILE_EXTERNAL_CONCURRENCY)
        linkIndex += batch.length
        const prepared = await Promise.allSettled(batch.map(prepareLink))
        for (let index = 0; index < batch.length; index += 1) {
          const link = batch[index]
          try {
            if (prepared[index].status === 'rejected') throw prepared[index].reason
            let { resource, css, fetched, remotePath } = prepared[index].value
            if (fetched) {
              if (!available.has(`resource:${remotePath}`) && available.size >= LIBRARY_FILE_MAX_RESOURCES) throw new Error('文档外链超过资源数量预算')
              const replaced = available.get(`resource:${remotePath}`)
              const bytes = availableBytes - Number(replaced?.file_size || 0) + fetched.buffer.length
              if (bytes > LIBRARY_FILE_BUNDLE_MAX_BYTES) throw new Error('外链归档超过资源包容量预算')
              const localPath = path.join(temporaryDirectory, digest(link))
              await writeFile(localPath, fetched.buffer, { mode: 0o600 })
              resource = await add(localPath, remotePath, 'resource', fetched.mimeType)
              resourceLinks[link] = remotePath
              resourceSources[remotePath] = fetched.finalUrl
              if (fetched.mimeType === 'text/css') css = await readLibraryText(localPath)
            }
            // 缓存 CSS 也要重访依赖，首轮部分失败后重试不会误清空缺失资源警告。
            if (css !== undefined) for (const dependency of libraryCssLinks(css, resourceSources[resource.relative_path] || link)) queueLink(dependency)
          } catch (error) { warnings.push(`${link}：${error.message}`) }
        }
      }
      metadata.resourceLinks = resourceLinks
      metadata.resourceSources = resourceSources
      metadata.archiveWarnings = warnings
      if (warnings.length) result.error = `${warnings.length} 个外链资源未完成归档，原链接与正文已保留；可重试。`
    }
    metadata.directories = libraryDirectories(metadata.directories || [], [...available.values()].map((resource) => resource.relative_path))
    return result
  } catch (error) {
    // 已产生的派生物由调用方在 CAS 失败/异常时统一回收；原文件从不在转换失败分支删除。
    error.libraryWrittenPaths = result.resources.map((resource) => resource.file_path)
    throw error
  } finally { await rm(temporaryDirectory, { recursive: true, force: true }) }
}