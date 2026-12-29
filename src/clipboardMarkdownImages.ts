import type { Definition, Html, Image, ImageReference, Root, RootContent } from 'mdast'
import { withClipboardReadBudget } from './modules/clipboardReadRequest'

const MAX_CLIPBOARD_INLINE_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_CLIPBOARD_INLINE_IMAGES = 12
const MAX_CLIPBOARD_INLINE_TOTAL_BYTES = 8 * 1024 * 1024
const INLINE_FETCH_TIMEOUT_MS = 4000
const INLINE_TOTAL_TIMEOUT_MS = 8000

export type ClipboardImageFetch = (input: string, init?: RequestInit) => Promise<Response>

export type ClipboardImageReplacement = { from: string; to: string }
type ClipboardInlineImagesResult = { text: string; inlined: number; replacements?: ClipboardImageReplacement[]; unresolvedRemoteImages?: number; incomplete?: boolean }
type ClipboardHtmlImageGroup = { start: number; end: number; template: HTMLTemplateElement }
export type ClipboardMarkdownImageNode = { start: number; end: number; url: string; alt: string; title?: string | null; kind?: 'html'; htmlGroup?: ClipboardHtmlImageGroup; image?: HTMLImageElement }
let markdownParser: Promise<(source: string) => Root> | undefined

/** 与展示层使用同一 Markdown 语法；按 AST 跳过代码并解析标题、括号和引用式图片。 */
export async function clipboardMarkdownImageNodes(markdown: string, signal?: AbortSignal): Promise<ClipboardMarkdownImageNode[]> {
  signal?.throwIfAborted()
  if (!markdown.includes('![') && !/<img\b/i.test(markdown)) return []
  // 图片处理位于首屏共享模块，完整 Markdown 解析器只在确有图片语法时懒加载。
  markdownParser ??= Promise.all([import('unified'), import('remark-parse')]).then(([{ unified }, { default: remarkParse }]) => {
    const parser = unified().use(remarkParse)
    return (source: string) => parser.parse(source)
  }).catch((error: unknown) => { markdownParser = undefined; throw error })
  const parse = await markdownParser
  signal?.throwIfAborted()
  const tree = parse(markdown)
  signal?.throwIfAborted()
  const definitions = new Map<string, Definition>()
  const images: Array<Image | ImageReference> = []
  const html: Html[] = []
  const visit = (node: Root | RootContent) => {
    if (node.type === 'definition' && !definitions.has(node.identifier.toLowerCase())) definitions.set(node.identifier.toLowerCase(), node)
    if (node.type === 'image' || node.type === 'imageReference') images.push(node)
    if (node.type === 'html') html.push(node)
    if ('children' in node) for (const child of node.children) visit(child)
  }
  visit(tree)
  const nodes: ClipboardMarkdownImageNode[] = images.flatMap((node) => {
    const source = node.type === 'image' ? node : definitions.get(node.identifier.toLowerCase())
    const start = node.position?.start.offset; const end = node.position?.end.offset
    return source && start !== undefined && end !== undefined ? [{ start, end, url: source.url, alt: node.alt ?? '', title: source.title }] : []
  })
  if (html.some((node) => /<img\b/i.test(node.value))) {
    if (typeof document === 'undefined') throw new Error('当前环境无法安全整理 HTML 图片')
    // template 内容保持惰性；绝不将外部图片、脚本或 iframe 挂到活动文档中。
    let marker = `clipboard-html-${globalThis.crypto?.randomUUID?.() ?? Date.now()}-`
    // 即使没有安全上下文，也不能让正文里的注释冒充内部边界。
    while (markdown.includes(marker)) marker += marker
    const context = document.createElement('template')
    const markers = new Map<string, number>()
    context.innerHTML = html.map((node, index) => {
      markers.set(`${marker}${index}`, index); markers.set(`${marker}${index}-end`, -1)
      return `<!--${marker}${index}-->${node.value}<!--${marker}${index}-end-->`
    }).join('')
    const contextual = new Map<number, Array<{ url: string; blocked: boolean }>>()
    let current = -1
    const inspect = (node: Node) => {
      if (node.nodeType === 8 && markers.has(node.textContent ?? '')) current = markers.get(node.textContent ?? '')!
      if (node instanceof Element && node.localName === 'template') return
      if (node instanceof HTMLImageElement && current >= 0) {
        const entries = contextual.get(current) ?? []
        entries.push({ url: node.getAttribute('src') ?? '', blocked: Boolean(node.closest('pre,code,script,style,template')) })
        contextual.set(current, entries)
      }
      for (const child of node.childNodes) inspect(child)
    }
    inspect(context.content)
    for (const [index, node] of html.entries()) {
      signal?.throwIfAborted()
      if (!/<img\b/i.test(node.value)) continue
      const start = node.position?.start.offset; const end = node.position?.end.offset
      if (start === undefined || end === undefined) continue
      const template = document.createElement('template'); template.innerHTML = node.value
      const entries = [...template.content.querySelectorAll('img')]
      const positions = contextual.get(index) ?? []
      // 跨多个 remark HTML 节点的行内 code 也依据完整上下文排除；无法对应时保守保留原文。
      if (entries.length !== positions.length || entries.some((image, at) => image.getAttribute('src') !== positions[at].url)) throw new Error('HTML 图片上下文无法确认')
      const htmlGroup = { start, end, template }
      entries.forEach((image, at) => {
        if (!positions[at].blocked) nodes.push({ start, end, url: image.getAttribute('src') ?? '', alt: image.alt, kind: 'html', htmlGroup, image })
      })
    }
  }
  return nodes.sort((left, right) => left.start - right.start)
}

export async function hasRemoteClipboardMarkdownImages(markdown: string) {
  return (await clipboardMarkdownImageNodes(markdown)).some((node) => /^(?:https?:\/\/|blob:)/i.test(node.url))
}

/** 粘贴时尽量把会过期的图床/临时地址落成 data URL，刷新后预览才还能看见图。 */
export async function inlineClipboardMarkdownImages(
  markdown: string,
  fetchImpl: ClipboardImageFetch = fetch,
  options: { signal?: AbortSignal } = {},
): Promise<ClipboardInlineImagesResult> {
  options.signal?.throwIfAborted()
  const source = String(markdown ?? '')
  const deadline = Date.now() + INLINE_TOTAL_TIMEOUT_MS
  let nodes: ClipboardMarkdownImageNode[]
  try {
    // 懒加载、解析和后续下载共用总预算；迟到的解析器不会再处理已取消的正文。
    nodes = await withClipboardReadBudget((signal) => clipboardMarkdownImageNodes(source, signal), { signal: options.signal, readTimeoutMs: INLINE_TOTAL_TIMEOUT_MS })
  } catch {
    options.signal?.throwIfAborted()
    return { text: source, inlined: 0, incomplete: true }
  }
  options.signal?.throwIfAborted()
  const htmlGroups = new Set<ClipboardHtmlImageGroup>()
  const edits: Array<{ start: number; end: number; text: string }> = []
  let inlined = 0
  let totalBytes = 0
  let attempts = 0
  const fetched = new Map<string, Awaited<ReturnType<typeof fetchClipboardImageAsDataUrl>>>()
  for (const node of nodes) {
    options.signal?.throwIfAborted()
    if (inlined >= MAX_CLIPBOARD_INLINE_IMAGES || totalBytes >= MAX_CLIPBOARD_INLINE_TOTAL_BYTES) break
    const url = node.url
    if (!/^(?:https?:\/\/|blob:)/i.test(url)) continue
    let persisted = fetched.get(url) ?? null
    if (!fetched.has(url)) {
      if (attempts >= MAX_CLIPBOARD_INLINE_IMAGES || totalBytes >= MAX_CLIPBOARD_INLINE_TOTAL_BYTES) break
      const remainingMs = deadline - Date.now()
      if (remainingMs <= 0) break
      attempts += 1
      persisted = await fetchClipboardImageAsDataUrl(
        url,
        fetchImpl,
        Math.min(INLINE_FETCH_TIMEOUT_MS, remainingMs),
        Math.min(MAX_CLIPBOARD_INLINE_IMAGE_BYTES, MAX_CLIPBOARD_INLINE_TOTAL_BYTES - totalBytes),
        options.signal,
      )
      options.signal?.throwIfAborted()
      fetched.set(url, persisted)
    }
    if (!persisted) continue
    if (totalBytes + persisted.bytes > MAX_CLIPBOARD_INLINE_TOTAL_BYTES) continue
    if (node.kind === 'html' && node.htmlGroup && node.image) {
      node.image.setAttribute('src', persisted.dataUrl)
      htmlGroups.add(node.htmlGroup)
    } else {
      const alt = node.alt.replace(/[\\[\]]/g, '\\$&')
      const title = node.title == null ? '' : ` "${node.title.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
      edits.push({ start: node.start, end: node.end, text: `![${alt}](${persisted.dataUrl}${title})` })
    }
    totalBytes += persisted.bytes
    inlined += 1
  }
  // 使用原始偏移从后向前替换，不会误改代码、同 URL 的文字链接或图片引用定义。
  for (const group of htmlGroups) edits.push({ start: group.start, end: group.end, text: group.template.innerHTML })
  edits.sort((left, right) => left.start - right.start)
  const replacements = edits.map((edit) => ({ from: source.slice(edit.start, edit.end), to: edit.text }))
  let text = source
  for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  const unresolvedRemoteImages = nodes.filter((node) => /^(?:https?:\/\/|blob:)/i.test(node.url)).length - inlined
  return { text, inlined, ...(replacements.length ? { replacements } : {}), ...(unresolvedRemoteImages ? { unresolvedRemoteImages } : {}) }
}

async function fetchClipboardImageAsDataUrl(
  url: string,
  fetchImpl: ClipboardImageFetch,
  timeoutMs: number,
  maxBytes: number,
  signal?: AbortSignal,
) {
  if (!url || url.startsWith('data:')) return null
  try {
    // 响应头、流读取与 FileReader 共用一次预算；关闭采集时也停止底层下载和转换。
    return await withClipboardReadBudget(async (requestSignal) => {
      const response = await fetchImpl(url, { signal: requestSignal, mode: 'cors', credentials: 'omit' })
      if (requestSignal.aborted || !response.ok) {
        void response.body?.cancel().catch(() => undefined)
        requestSignal.throwIfAborted()
        return null
      }
      const blob = await readBoundedImageBlob(response, maxBytes, requestSignal)
      if (!blob) return null
      const dataUrl = await blobToDataUrl(blob, requestSignal)
      return dataUrl ? { dataUrl, bytes: blob.size } : null
    }, { signal, readTimeoutMs: timeoutMs })
  } catch {
    signal?.throwIfAborted()
    return null
  }
}

async function readBoundedImageBlob(response: Response, maxBytes: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  if (!contentType.startsWith('image/') || maxBytes <= 0) {
    void response.body?.cancel().catch(() => undefined)
    return null
  }
  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    void response.body?.cancel().catch(() => undefined)
    return null
  }
  if (!response.body) {
    const blob = await response.blob()
    signal.throwIfAborted()
    return blob.size > 0 && blob.size <= maxBytes && blob.type.startsWith('image/') ? blob : null
  }

  const reader = response.body.getReader()
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  const chunks: ArrayBuffer[] = []
  let bytes = 0
  try {
    while (true) {
      const result = await reader.read()
      signal.throwIfAborted()
      if (result.done) break
      if (bytes + result.value.byteLength > maxBytes) {
        cancel()
        return null
      }
      const chunk = new Uint8Array(result.value.byteLength)
      chunk.set(result.value)
      chunks.push(chunk.buffer)
      bytes += result.value.byteLength
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
  return bytes ? new Blob(chunks, { type: contentType }) : null
}

function blobToDataUrl(blob: Blob, signal: AbortSignal) {
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader()
    const done = (value: string | null) => {
      signal.removeEventListener('abort', cancel)
      reader.onload = null; reader.onerror = null; reader.onabort = null
      resolve(value)
    }
    const cancel = () => { try { reader.abort() } catch { /* 已结束或受限实现仍应释放等待。 */ } done(null) }
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => done(null)
    reader.onabort = () => done(null)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    else { try { reader.readAsDataURL(blob) } catch { done(null) } }
  })
}