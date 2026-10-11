import type { ComplexMaterialPayload } from './appSupport'
import { readableMarkdownTitle } from '../markdownUtils'
import { clipboardTextExceedsBudget, MAX_RICH_HTML_BYTES, richClipboardResultAsync } from '../richClipboard'
import { inlineClipboardMarkdownImages } from '../clipboardMarkdownImages'
import { protectMarkdownCode } from '../clipboardTextNormalize'
import { withClipboardReadBudget, type ClipboardReadOptions, type ClipboardReader } from './clipboardReadRequest'
import { captureClipboardSourceArtifact, DEFAULT_SOURCE_ARTIFACT_LIMITS, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'

export type ClipboardCapture = {
  id: string
  contentHash: string
  capturedAt: string
  originalText: string
  text: string
  title: string
  sourceArtifact?: SourceArtifactDraft
  images: ComplexMaterialPayload['images']
  warnings: string[]
}

export type ClipboardCaptureOptions = ClipboardReadOptions & {
  maxTextBytes?: number
  maxImageBytes?: number
  maxImageTotalBytes?: number
  maxImages?: number
  /** 监听快照可推迟远程图片落地，用户打开保存窗口后再处理。 */
  inlineRemoteImages?: boolean
}

type ClipboardSnapshot = { strings: Record<string, string>; files: File[]; warnings: string[] }
const SUPPORTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

function captureLimit(value: number | undefined, fallback: number) {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value!)) : fallback
}

/** 仅由已授权的读取动作调用；本模块不监听焦点，也不主动请求剪贴板权限。 */
export async function readCurrentClipboard(clipboard?: ClipboardReader, options: ClipboardCaptureOptions = {}): Promise<ClipboardCapture | null> {
  const source: ClipboardReader | undefined = clipboard ?? (typeof navigator !== 'undefined' ? navigator.clipboard : undefined)
  if (!source) throw new Error('当前环境无法读取剪贴板，请使用粘贴导入')
  try { return await withClipboardReadBudget((signal) => readClipboardSnapshot(source, { ...options, signal }), { ...options, readStartedAt: source.readStartedAt ?? options.readStartedAt }, source.signal) }
  finally { source.cancel?.() }
}

async function readClipboardSnapshot(source: ClipboardReader, options: ClipboardCaptureOptions) {
  const check = (failure?: unknown) => {
    options.signal?.throwIfAborted()
    // prime 的总预算可能先到期；不能把取消/超时误当权限拒绝，再发起后备读取。
    if ((failure instanceof Error || failure instanceof DOMException) && ['AbortError', 'TimeoutError'].includes(failure.name)) throw failure
  }
  const snapshot: ClipboardSnapshot = { strings: {}, files: [], warnings: [] }
  let readFailed = false
  if (typeof source.read === 'function') {
    try {
      const items = await source.read()
      check()
      for (const item of items) {
        for (const mimeType of item.types) {
          if (mimeType !== 'text/plain' && mimeType !== 'text/html' && !mimeType.startsWith('image/')) continue
          try {
            const blob = await item.getType(mimeType)
            check()
            if (mimeType.startsWith('image/')) {
              snapshot.files.push(new File([blob], `clipboard-${snapshot.files.length + 1}.${mimeType.split('/')[1]}`, { type: mimeType }))
            } else {
              const maxBytes = captureLimit(options.maxTextBytes, MAX_RICH_HTML_BYTES)
              if (blob.size > maxBytes) { snapshot.warnings.push('部分剪贴板文字超过容量限制，未读取'); continue }
              const value = await blob.text()
              check()
              snapshot.strings[mimeType] = snapshot.strings[mimeType] ? `${snapshot.strings[mimeType]}\n\n${value}` : value
            }
          } catch (error) {
            check(error)
            snapshot.warnings.push(`未能读取剪贴板中的 ${mimeType} 内容`)
          }
        }
      }
    } catch (error) { check(error); readFailed = true }
  }
  if (!snapshot.strings['text/plain'] && !snapshot.strings['text/html'] && !snapshot.files.length && typeof source.readText === 'function') {
    try {
      snapshot.strings['text/plain'] = await source.readText()
      check()
      if (readFailed) snapshot.warnings.push('当前仅能读取纯文本；富文本与图片可通过粘贴导入')
    } catch (error) { check(error); throw new Error('无法读取剪贴板，请允许读取权限或使用粘贴导入', { cause: error }) }
  } else if (readFailed) throw new Error('无法读取剪贴板，请允许读取权限或使用粘贴导入')
  return captureSnapshot(snapshot, 'browser-read', options)
}

/** 在粘贴事件返回前复制 DataTransfer 内容，异步转换不会再读取已失效的事件对象。 */
export function capturePastedClipboard(data: DataTransfer, options: ClipboardCaptureOptions = {}): Promise<ClipboardCapture | null> {
  const strings: Record<string, string> = {}
  const types = [...new Set(['text/html', 'text/plain', ...Array.from(data.types ?? []).filter((type) => type !== 'Files')])]
  for (const type of types) {
    try { strings[type] = data.getData(type) } catch { /* 部分 WebView 不开放额外 MIME 类型。 */ }
  }
  const files = Array.from(data.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (!files.length) {
    for (const item of Array.from(data.items ?? [])) {
      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  return withClipboardReadBudget((signal) => captureSnapshot({ strings, files, warnings: [] }, 'paste-event', { ...options, signal }), options)
}

async function captureSnapshot(snapshot: ClipboardSnapshot, mode: SourceArtifactDraft['captureMode'], options: ClipboardCaptureOptions): Promise<ClipboardCapture | null> {
  const check = () => options.signal?.throwIfAborted()
  check()
  const plain = snapshot.strings['text/plain'] ?? ''
  const html = snapshot.strings['text/html'] ?? ''
  const maxTextBytes = captureLimit(options.maxTextBytes, MAX_RICH_HTML_BYTES)
  if (clipboardTextExceedsBudget(plain, maxTextBytes)) throw new Error('剪贴板文字内容过大，请缩小后再导入')
  const warnings = snapshot.warnings
  const maxImages = captureLimit(options.maxImages, 12)
  const maxImageBytes = captureLimit(options.maxImageBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFileHashBytes)
  const maxImageTotalBytes = captureLimit(options.maxImageTotalBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFileHashTotalBytes)
  let imageBytes = 0
  const files = snapshot.files.filter((file) => {
    const supported = SUPPORTED_IMAGE_TYPES.has(file.type)
    const withinBudget = file.size > 0 && file.size <= maxImageBytes && imageBytes + file.size <= maxImageTotalBytes
    if (!supported || !withinBudget) {
      warnings.push(`图片「${file.name}」${supported ? '超过容量限制或内容为空' : '格式暂不支持'}，未导入`)
      return false
    }
    imageBytes += file.size
    return true
  }).slice(0, maxImages)
  if (snapshot.files.length > maxImages) warnings.push(`一次最多导入 ${maxImages} 张剪贴板图片`)
  const stringSource = { types: Object.keys(snapshot.strings), getData: (type: string) => snapshot.strings[type] ?? '' }
  const artifact = await captureClipboardSourceArtifact(stringSource, files)
  check()
  if (artifact) artifact.captureMode = mode
  if (artifact && Object.entries(snapshot.strings).some(([mime, value]) => value && !artifact.parts.some((part) => part.mimeType === mime))) {
    warnings.push('部分原始富文本超过来源容量限制；已保留可导入正文')
  }
  const rich = await richClipboardResultAsync(stringSource, maxTextBytes)
  check()
  let text = rich.text || (!rich.htmlTooLarge ? plain : '')
  if (rich.htmlTooLarge) warnings.push('富文本超过容量限制，已保留可识别部分；请核对正文完整性')
  // 内容标识只认原始快照，不受图片下载成功与否影响，重复读取同一内容不会新建记录。
  if (options.inlineRemoteImages !== false && text) {
    const prepared = await ensureCapturedImages(text)
    check()
    text = prepared.text
    warnings.push(...prepared.warnings)
  }
  const images: ComplexMaterialPayload['images'] = []
  if (files.length) {
    const { blobToDataUrl } = await import('./appSupport')
    check()
    for (const file of files) {
      try {
        const dataUrl = await blobToDataUrl(file)
        check()
        images.push({ fileName: file.name, mimeType: file.type, dataBase64: dataUrl.slice(dataUrl.indexOf(',') + 1) })
      }
      catch { check(); warnings.push(`图片「${file.name}」读取失败，未导入`) }
    }
  }
  if (!text.trim() && !images.length) {
    if (warnings.length) throw new Error([...new Set(warnings)].join('；'))
    return null
  }
  // 原始工件可能因容量省略某个 MIME；去重仍必须认真实输入，不能把不同长文判为同一条。
  const fingerprint = JSON.stringify({ plain, html, files: images.map((image) => [image.mimeType, image.dataBase64]) })
  const contentHash = await clipboardContentHash(fingerprint)
  check()
  const firstLine = text.split('\n').find((line) => line.trim() && !/^[ \t]{0,3}(?:`{3,}|~{3,})/.test(line)) ?? ''
  const title = readableMarkdownTitle(firstLine.slice(0, 400)).slice(0, 200) || (images.length ? '剪贴板图片' : '剪贴板内容')
  return { id: contentHash, contentHash, capturedAt: artifact?.capturedAt ?? new Date().toISOString(), originalText: plain || html, text, title, sourceArtifact: withCanonicalSourceText(artifact, text, files), images, warnings: [...new Set(warnings)] }
}

/** 自动采集只保留快照；选中保存时复用同一有界下载器，把会过期的图片链接落到正文。 */
export async function ensureCapturedImages(text: string): Promise<{ text: string; warnings: string[] }> {
  try {
    const inlined = await inlineClipboardMarkdownImages(text)
    return { text: inlined.text, warnings: /!\[[^\]]*\]\((?:https?:\/\/|blob:)/.test(protectMarkdownCode(inlined.text).text)
      ? ['部分图片未能落地，仍保留原始链接；链接失效后可能无法显示'] : [] }
  } catch { return { text, warnings: ['图片链接未能落地，已保留正文与原始链接'] } }
}

export async function clipboardContentHash(value: string) {
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    } catch { /* 受限 WebView 仍可通过后备标识保留这次复制。 */ }
  }
  // 旧 WebView 的去重后备；不是用于鉴权的摘要，保存仍由服务端按真实内容校验。
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619)
  return `clipboard-${(hash >>> 0).toString(16)}-${value.length}`
}