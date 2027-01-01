import { CLIPBOARD_IMAGE_WARNINGS } from '../clipboardImageWarnings'
import type { ComplexMaterialPayload } from './appSupport'
import { CLIPBOARD_IMAGE_NAME_LIMIT, CLIPBOARD_WARNING_LIMITS } from '../../shared/clipboardCommandSchemas.mjs'
import { finalizePastedMarkdown } from '../clipboardTextNormalize'
import { readableMarkdownTitle } from '../markdownUtils'
import { clipboardTextExceedsBudget, MAX_RICH_HTML_BYTES } from '../clipboardTextBudget'
import { inlineClipboardMarkdownImages, type ClipboardImageReplacement } from '../clipboardMarkdownImages'
import { withClipboardReadBudget, type ClipboardReadOptions, type ClipboardReader } from './clipboardReadRequest'
import { captureClipboardSourceArtifact, DEFAULT_SOURCE_ARTIFACT_LIMITS, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'

export type ClipboardCapture = {
  id: string
  contentHash: string
  capturedAt: string
  originalText: string
  text: string
  title: string
  sourceLabel?: string
  imageReplacements?: ClipboardImageReplacement[]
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

type ClipboardSnapshot = { strings: Record<string, string>; textItems?: Record<string, string>[]; files: File[]; warnings: string[] }
const SUPPORTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const IMAGE_REPRESENTATION_PREFERENCE = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

function captureWarnings(values: string[]) {
  const unique = [...new Set(values)]
  const half = Math.floor((CLIPBOARD_WARNING_LIMITS.length - 1) / 2)
  const warnings = [...new Set(unique.map((value) => value.length <= CLIPBOARD_WARNING_LIMITS.length ? value
    : `${value.slice(0, half)}…${value.slice(-(CLIPBOARD_WARNING_LIMITS.length - half - 1))}`))]
  return unique.some((value) => value.length > CLIPBOARD_WARNING_LIMITS.length) || warnings.length > CLIPBOARD_WARNING_LIMITS.count
    ? [...warnings.slice(0, CLIPBOARD_WARNING_LIMITS.count - 1), '部分提示已简化，请核对正文与图片完整性'] : warnings
}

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
  const snapshot: ClipboardSnapshot = { strings: {}, textItems: [], files: [], warnings: [] }
  const stringBytes: Record<string, number> = {}
  const maxImages = captureLimit(options.maxImages, 12)
  const maxImageBytes = captureLimit(options.maxImageBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFileHashBytes)
  const maxImageTotalBytes = captureLimit(options.maxImageTotalBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFileHashTotalBytes)
  let imageBytes = 0
  const maxTextBytes = captureLimit(options.maxTextBytes, MAX_RICH_HTML_BYTES)
  let readFailed = false
  if (typeof source.read === 'function') {
    try {
      const items = await source.read()
      check()
      for (const item of items) {
        const strings: Record<string, string> = {}
        let types: readonly string[]
        try { types = Array.from(item.types) }
        catch (error) { check(error); snapshot.warnings.push('未能读取部分剪贴板内容的格式信息'); continue }
        // 一个 ClipboardItem 的多种图片 MIME 是同一内容的替代表示；只择优收取一次。
        types = types.filter((type) => typeof type === 'string')
        types = [...types.filter((type) => !type.startsWith('image/')), ...IMAGE_REPRESENTATION_PREFERENCE.filter((type) => types.includes(type)), ...types.filter((type) => type.startsWith('image/') && !SUPPORTED_IMAGE_TYPES.has(type))]
        let hasImage = false
        for (const mimeType of types) {
          if (typeof mimeType !== 'string') continue
          if (mimeType !== 'text/plain' && mimeType !== 'text/html' && !mimeType.startsWith('image/')) continue
          if (mimeType.startsWith('image/')) {
            if (hasImage) continue
            if (!SUPPORTED_IMAGE_TYPES.has(mimeType)) { snapshot.warnings.push(`剪贴板图片 ${mimeType} 格式暂不支持，未导入`); continue }
            if (snapshot.files.length >= maxImages) { snapshot.warnings.push(`一次最多导入 ${maxImages} 张剪贴板图片`); continue }
          }
          try {
            const blob = await item.getType(mimeType)
            check()
            if (mimeType.startsWith('image/')) {
              if (!blob.size || blob.size > maxImageBytes || imageBytes + blob.size > maxImageTotalBytes) { snapshot.warnings.push(`剪贴板图片 ${mimeType} 超过容量限制或内容为空，未导入`); continue }
              snapshot.files.push(new File([blob], `clipboard-${snapshot.files.length + 1}.${mimeType.split('/')[1]}`, { type: mimeType }))
              imageBytes += blob.size
              hasImage = true
            } else {
              const separatorBytes = snapshot.strings[mimeType] && blob.size ? 2 : 0
              // 按整个 MIME 快照累计预算，不能让多个合法小块拼成无界长文。
              if ((stringBytes[mimeType] ?? 0) + separatorBytes + blob.size > maxTextBytes) { snapshot.warnings.push('部分剪贴板文字超过容量限制，未读取'); continue }
              const value = await blob.text()
              check()
              const bytes = new Blob([value]).size
              if ((stringBytes[mimeType] ?? 0) + separatorBytes + bytes > maxTextBytes) { snapshot.warnings.push('部分剪贴板文字超过容量限制，未读取'); continue }
              strings[mimeType] = value
              if (value) {
                snapshot.strings[mimeType] = snapshot.strings[mimeType] ? `${snapshot.strings[mimeType]}\n\n${value}` : value
                stringBytes[mimeType] = (stringBytes[mimeType] ?? 0) + separatorBytes + bytes
              }
            }
          } catch (error) {
            check(error)
            snapshot.warnings.push(`未能读取剪贴板中的 ${mimeType} 内容`)
          }
        }
        if (Object.values(strings).some((value) => value)) snapshot.textItems!.push(strings)
      }
    } catch (error) { check(error); readFailed = true }
  }
  if (!snapshot.strings['text/plain'] && !snapshot.strings['text/html'] && !snapshot.files.length && typeof source.readText === 'function') {
    try {
      snapshot.strings['text/plain'] = await source.readText()
      check()
      if (readFailed) snapshot.warnings.push('当前仅能读取纯文本；富文本与图片可通过粘贴导入')
    } catch (error) { check(error); throw new Error('无法读取剪贴板，请允许读取权限或使用粘贴导入', { cause: error }) }
  } else if (readFailed) {
    if (!snapshot.strings['text/plain'] && !snapshot.strings['text/html'] && !snapshot.files.length) throw new Error('无法读取剪贴板，请允许读取权限或使用粘贴导入')
    snapshot.warnings.push('部分剪贴板内容未能读取，已保留可识别部分')
  }
  return captureSnapshot(snapshot, 'browser-read', options)
}

/** 在粘贴事件返回前复制 DataTransfer 内容，异步转换不会再读取已失效的事件对象。 */
export function capturePastedClipboard(data: DataTransfer, options: ClipboardCaptureOptions = {}): Promise<ClipboardCapture | null> {
  if (options.signal?.aborted) {
    const reason: unknown = options.signal.reason
    return Promise.reject(reason instanceof Error || reason instanceof DOMException ? reason : new DOMException('已取消剪贴板读取', 'AbortError'))
  }
  const strings: Record<string, string> = {}
  const warnings: string[] = []
  let advertised: string[] = []
  try { advertised = Array.from(data.types ?? []).filter((type) => type !== 'Files') }
  catch { warnings.push('未能读取粘贴内容的格式信息，已尝试标准正文与图片') }
  for (const type of new Set(['text/html', 'text/plain', ...advertised])) {
    try { strings[type] = data.getData(type) } catch { warnings.push(`未能读取粘贴内容中的 ${type} 格式`) }
  }
  let files: File[] = []
  try { files = Array.from(data.files ?? []).filter((file) => file.type.startsWith('image/')) }
  catch { warnings.push('未能读取粘贴文件列表，已尝试逐项读取图片') }
  if (!files.length) {
    let items: DataTransferItem[] = []
    try { items = Array.from(data.items ?? []) }
    catch { warnings.push('未能读取粘贴图片列表，已保留可识别正文') }
    for (const item of items) {
      try {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
        const file = item.getAsFile()
        if (file) files.push(file)
      } catch { warnings.push('未能读取部分粘贴图片，已保留其他内容') }
    }
  }
  return withClipboardReadBudget((signal) => captureSnapshot({ strings, files, warnings }, 'paste-event', { ...options, signal }), options)
}

async function captureSnapshot(snapshot: ClipboardSnapshot, mode: SourceArtifactDraft['captureMode'], options: ClipboardCaptureOptions): Promise<ClipboardCapture | null> {
  const check = () => options.signal?.throwIfAborted()
  check()
  const plain = snapshot.strings['text/plain'] ?? ''
  const html = snapshot.strings['text/html'] ?? ''
  const maxTextBytes = captureLimit(options.maxTextBytes, MAX_RICH_HTML_BYTES)
  if ((maxTextBytes === 0 && (plain || html)) || clipboardTextExceedsBudget(plain, maxTextBytes)) throw new Error('剪贴板文字内容过大，请缩小后再导入')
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
  }).slice(0, maxImages).map((file, index) => {
    const requested = file.name.trim() || `clipboard-${index + 1}.${file.type.split('/')[1]}`
    const extension = /\.[^.\s]{1,16}$/.exec(requested)?.[0] ?? ''
    const fileName = requested.length > CLIPBOARD_IMAGE_NAME_LIMIT
      ? requested.slice(0, CLIPBOARD_IMAGE_NAME_LIMIT - extension.length).replace(/[\uD800-\uDBFF]$/, '') + extension : requested
    if (fileName === file.name) return file
    warnings.push('部分图片名称为空或过长，已使用安全名称；图片内容不变')
    return new File([file], fileName, { type: file.type, lastModified: file.lastModified })
  })
  if (snapshot.files.length > maxImages) warnings.push(`一次最多导入 ${maxImages} 张剪贴板图片`)
  const stringSource = { types: Object.keys(snapshot.strings), getData: (type: string) => snapshot.strings[type] ?? '' }
  const artifact = await captureClipboardSourceArtifact(stringSource, files)
  check()
  if (artifact) artifact.captureMode = mode
  if (artifact && Object.entries(snapshot.strings).some(([mime, value]) => value && !artifact.parts.some((part) => part.mimeType === mime))) {
    warnings.push('部分原始富文本超过来源容量限制；已保留可导入正文')
  }
  const textParts: string[] = []
  // 各 item 的纯文本/HTML 是同一段的替代表示；逐段择优后再合并，避免混合格式漏段。
  for (const strings of snapshot.textItems?.length ? snapshot.textItems : [snapshot.strings]) {
    const original = strings['text/plain'] ?? ''
    // 沿用纯文本的排版和容量规则，读取图片和纯文本无需等待 HTML 转换分包。
    if (!strings['text/html']?.trim() && !clipboardTextExceedsBudget(original)) {
      const text = finalizePastedMarkdown(original) || original
      if (text.trim()) textParts.push(text)
      continue
    }
    const { richClipboardResultAsync } = await import('../richClipboard')
    check()
    const rich = await richClipboardResultAsync({ getData: (type) => strings[type] ?? '' }, maxTextBytes)
    check()
    const text = rich.text || (!rich.htmlTooLarge ? strings['text/plain'] ?? '' : '')
    if (text.trim()) textParts.push(text)
    if (rich.htmlTooLarge) warnings.push(rich.usedHtml ? '富文本超过容量限制，已截取可识别部分；请核对正文完整性' : '富文本超过容量限制，已降级保留正文；部分排版未保留')
  }
  let text = textParts.join('\n\n')
  let imageReplacements: ClipboardImageReplacement[] | undefined
  // 内容标识只认原始快照，不受图片下载成功与否影响，重复读取同一内容不会新建记录。
  if (options.inlineRemoteImages !== false && text) {
    const prepared = await ensureCapturedImages(text, options.signal)
    check()
    text = prepared.text
    imageReplacements = prepared.replacements
    warnings.push(...prepared.warnings)
  }
  const images: ComplexMaterialPayload['images'] = []
  const imageFingerprints: (string | undefined)[] = files.map((_, index) => artifact?.files[index]?.sha256 || undefined)
  if (files.length) {
    const { blobToDataUrl } = await import('./appSupport')
    check()
    for (const [index, file] of files.entries()) {
      if (!imageFingerprints[index]) {
        try {
          // 来源摘要不可用时仍按真实字节去重，不能把同名同尺寸的不同图片合并。
          imageFingerprints[index] = await clipboardContentHash(new Uint8Array(await file.arrayBuffer()))
          check()
        } catch { check() }
      }
      try {
        const dataUrl = await blobToDataUrl(file)
        check()
        const dataBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
        images.push({ fileName: file.name, mimeType: file.type, dataBase64 })
        if (!imageFingerprints[index]) {
          imageFingerprints[index] = await clipboardContentHash(Uint8Array.from(atob(dataBase64), (value) => value.charCodeAt(0)))
          check()
        }
      }
      catch { check(); warnings.push(`图片「${file.name}」读取失败，未导入`) }
    }
  }
  if (!text.trim() && !images.length) {
    if (warnings.length) throw new Error(captureWarnings(warnings).join('；'))
    return null
  }
  // 原始工件可能因容量省略某个 MIME；去重仍必须认真实输入，不能把不同长文判为同一条。
  // 多段的边界与顺序也属于原始输入；单段仍兼容主动粘贴生成的内容标识。
  const textItems = snapshot.textItems && snapshot.textItems.length > 1
    ? snapshot.textItems.map((strings) => ({ plain: strings['text/plain'] ?? '', html: strings['text/html'] ?? '' })) : undefined
  const fingerprint = JSON.stringify({ plain, html, ...(textItems ? { textItems } : {}), files: files.map((file, index) => [file.type, imageFingerprints[index] ?? `unreadable-${Date.now()}-${Math.random()}`]) })
  const contentHash = await clipboardContentHash(fingerprint)
  check()
  const firstLine = text.split('\n').find((line) => line.trim() && !/^[ \t]{0,3}(?:`{3,}|~{3,})/.test(line)) ?? ''
  const title = readableMarkdownTitle(firstLine.slice(0, 400)).slice(0, 200) || (images.length ? '剪贴板图片' : '剪贴板内容')
  const originalText = snapshot.textItems?.length ? snapshot.textItems.map((strings) => strings['text/plain'] || strings['text/html'] || '').filter(Boolean).join('\n\n') : plain || html
  return { id: contentHash, contentHash, capturedAt: artifact?.capturedAt ?? new Date().toISOString(), originalText, text, title, sourceArtifact: withCanonicalSourceText(artifact, text, files), images, ...(imageReplacements ? { imageReplacements } : {}), warnings: captureWarnings(warnings) }
}

/** 自动采集只保留快照；选中保存时复用同一有界下载器，把会过期的图片链接落到正文。 */
export async function ensureCapturedImages(text: string, signal?: AbortSignal): Promise<{ text: string; warnings: string[]; replacements?: ClipboardImageReplacement[] }> {
  try {
    signal?.throwIfAborted()
    const inlined = await inlineClipboardMarkdownImages(text, undefined, { signal })
    signal?.throwIfAborted()
    return { text: inlined.text, ...(inlined.replacements ? { replacements: inlined.replacements } : {}), warnings: inlined.incomplete ? [CLIPBOARD_IMAGE_WARNINGS.incomplete] : inlined.unresolvedRemoteImages
      ? [CLIPBOARD_IMAGE_WARNINGS.unresolved] : [] }
  } catch (error) {
    signal?.throwIfAborted()
    if ((error instanceof Error || error instanceof DOMException) && ['AbortError', 'TimeoutError'].includes(error.name)) throw error
    return { text, warnings: [CLIPBOARD_IMAGE_WARNINGS.failed] }
  }
}

export async function clipboardContentHash(value: string | Uint8Array) {
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value))
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    } catch { /* 受限 WebView 仍可通过后备标识保留这次复制。 */ }
  }
  // 旧 WebView 的去重后备；不是用于鉴权的摘要，保存仍由服务端按真实内容校验。
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ (typeof value === 'string' ? value.charCodeAt(index) : value[index]), 16777619)
  return `clipboard-${(hash >>> 0).toString(16)}-${value.length}`
}