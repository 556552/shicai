export const SOURCE_ARTIFACT_SCHEMA_VERSION = 1
export type SourceArtifactLimits = Partial<{
  maxCanonicalBytes: number
  maxFileHashBytes: number
  maxFileHashTotalBytes: number
  maxFiles: number
  maxOriginalBytes: number
  maxParts: number
}>

export const DEFAULT_SOURCE_ARTIFACT_LIMITS: Readonly<Required<SourceArtifactLimits>> = Object.freeze({
  maxCanonicalBytes: 8 * 1024 * 1024,
  maxFileHashBytes: 10 * 1024 * 1024,
  maxFileHashTotalBytes: 16 * 1024 * 1024,
  maxFiles: 120,
  maxOriginalBytes: 8 * 1024 * 1024,
  maxParts: 32,
})

// 只对同一个浏览器 File 实例复用已计算哈希，避免相同元数据的替换文件误继承旧内容摘要。
const sourceArtifactFileHashes = new WeakMap<File, string>()

export type SourceArtifactPart = {
  mimeType: string
  role: 'canonical' | 'original' | 'derived'
  encoding: 'utf-16le-code-units' | 'binary'
  itemIndex?: number
  nativeType?: string
  dataBase64: string
  byteLength: number
  sha256: string
}

export type SourceArtifactFile = {
  sortOrder: number
  fileName: string
  mimeType: string
  byteLength: number
  lastModified: number
  sha256: string
}

export type SourceArtifactDraft = {
  schemaVersion: 1 | 2
  sourceKind: 'clipboard' | 'manual-edit' | 'import'
  captureMode: 'paste-event' | 'browser-read' | 'native-clipboard' | 'manual-edit' | 'import'
  capturedAt: string
  primaryMimeType: string
  parts: SourceArtifactPart[]
  files: SourceArtifactFile[]
}

type ClipboardStringSource = Pick<DataTransfer, 'getData'> & Partial<Pick<DataTransfer, 'types'>>

export async function captureClipboardSourceArtifact(
  clipboardData: ClipboardStringSource | null | undefined,
  files: File[] = [],
  limits: SourceArtifactLimits = {},
): Promise<SourceArtifactDraft | null> {
  if (!clipboardData && !files.length) return null
  const resolved = sourceArtifactLimits(limits)
  const types = clipboardStringTypes(clipboardData)
  const parts: SourceArtifactPart[] = []
  let originalBytes = 0
  for (const mimeType of types) {
    if (parts.length >= resolved.maxParts) break
    let value: string
    try {
      value = clipboardData?.getData(mimeType) ?? ''
    } catch {
      continue
    }
    if (!value && mimeType !== 'text/plain' && mimeType !== 'text/html') continue
    const byteLength = value.length * 2
    if (originalBytes + byteLength > resolved.maxOriginalBytes) continue
    const part = sourceArtifactTextPartSync(mimeType, value, 'original')
    parts.push(part)
    originalBytes += byteLength
  }
  // DataTransfer 只在粘贴事件内可读；先同步收全各 MIME，再等待摘要计算。
  for (const part of parts) part.sha256 = await sha256Hex(base64ToBytes(part.dataBase64))
  const fileParts: SourceArtifactFile[] = []
  let remainingHashBytes = resolved.maxFileHashTotalBytes
  for (const [sortOrder, file] of files.slice(0, resolved.maxFiles).entries()) {
    let sha256 = ''
    if (file.size <= resolved.maxFileHashBytes && file.size <= remainingHashBytes) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (bytes.byteLength <= resolved.maxFileHashBytes && bytes.byteLength <= remainingHashBytes) {
          sha256 = await sha256Hex(bytes)
          remainingHashBytes -= bytes.byteLength
          if (sha256) sourceArtifactFileHashes.set(file, sha256)
        }
      } catch {
        // 文件字节仍由后续上传链路校验；读取受限时至少保留剪贴板提供的原始元数据。
      }
    }
    fileParts.push({
      sortOrder,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      byteLength: Math.max(0, file.size),
      lastModified: file.lastModified,
      sha256,
    })
  }
  if (!parts.length && !fileParts.length) return null
  return {
    schemaVersion: SOURCE_ARTIFACT_SCHEMA_VERSION,
    sourceKind: 'clipboard',
    captureMode: 'paste-event',
    capturedAt: new Date().toISOString(),
    primaryMimeType: parts.some((part) => part.mimeType === 'text/html') ? 'text/html' : parts[0]?.mimeType ?? '',
    parts,
    files: fileParts,
  }
}

export function withCanonicalSourceText(
  artifact: SourceArtifactDraft | null | undefined,
  text: string,
  files?: File[],
  limits: SourceArtifactLimits = {},
): SourceArtifactDraft | undefined {
  const resolved = sourceArtifactLimits(limits)
  const base = artifact ?? {
    schemaVersion: SOURCE_ARTIFACT_SCHEMA_VERSION,
    sourceKind: 'manual-edit' as const,
    captureMode: 'manual-edit' as const,
    capturedAt: new Date().toISOString(),
    primaryMimeType: 'text/markdown',
    parts: [],
    files: [],
  }
  // 超大正文仍由素材 text 字段保存；省掉请求中的第二份 Base64，服务端会用 text 补建 canonical 工件。
  const immutableParts = base.parts.filter((part) => part.role !== 'canonical')
  const canonicalPart = resolved.maxParts > 0 && text.length * 2 <= resolved.maxCanonicalBytes
    && (base.schemaVersion !== 2 || immutableParts.length < resolved.maxParts)
    ? sourceArtifactTextPartSync('text/markdown', text, 'canonical')
    : null
  // 原生快照已经过接收配额校验；编辑正文不能再次裁掉其二进制原件。
  const originalParts = base.schemaVersion === 2 ? immutableParts : boundedSourceArtifactParts(
    immutableParts, resolved.maxParts - (canonicalPart ? 1 : 0), resolved.maxOriginalBytes,
  )
  return {
    ...base,
    primaryMimeType: 'text/markdown',
    parts: [...(canonicalPart ? [canonicalPart] : []), ...originalParts],
    files: files ? files.slice(0, resolved.maxFiles).map((file, sortOrder) => {
      return {
        sortOrder,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        byteLength: file.size,
        lastModified: file.lastModified,
        sha256: sourceArtifactFileHashes.get(file) ?? '',
      }
    }) : base.files.slice(0, resolved.maxFiles),
  }
}

export function mergeSourceArtifacts(
  current: SourceArtifactDraft | null | undefined,
  incoming: SourceArtifactDraft,
  limits: SourceArtifactLimits = {},
): SourceArtifactDraft {
  const resolved = sourceArtifactLimits(limits)
  const canonicalParts = incoming.parts
    .filter((part) => part.role === 'canonical' && part.encoding !== 'binary' && sourceArtifactPartByteLength(part) <= resolved.maxCanonicalBytes)
    .slice(0, 1)
  const schemaVersion = current?.schemaVersion === 2 || incoming.schemaVersion === 2 ? 2 : incoming.schemaVersion
  const allOriginals = [
    ...(current?.parts ?? []).filter((part) => part.role !== 'canonical'),
    ...incoming.parts.filter((part) => part.role !== 'canonical'),
  ]
  const originals = schemaVersion === 2 ? allOriginals : boundedSourceArtifactParts(
    allOriginals, resolved.maxParts - canonicalParts.length, resolved.maxOriginalBytes,
  )
  return {
    ...incoming,
    schemaVersion,
    capturedAt: current?.capturedAt || incoming.capturedAt,
    parts: [...canonicalParts, ...originals],
    files: (resolved.maxFiles > 0
      ? [...(current?.files ?? []), ...incoming.files].slice(-resolved.maxFiles)
      : [])
      .map((file, sortOrder) => ({ ...file, sortOrder })),
  }
}

export function sourceArtifactCanonicalText(artifact: SourceArtifactDraft | null | undefined) {
  const readable = (entry: SourceArtifactPart) => entry.encoding !== 'binary'
  const part = artifact?.parts.find((entry) => entry.role === 'canonical' && readable(entry))
    ?? artifact?.parts.find((entry) => entry.mimeType === artifact.primaryMimeType && readable(entry))
    ?? artifact?.parts.find((entry) => entry.mimeType === 'text/plain' && readable(entry))
  if (!part || part.encoding === 'binary') return ''
  try {
    return decodeUtf16CodeUnits(sourceArtifactPartBytes(part))
  } catch {
    return ''
  }
}

export function sourceArtifactOriginalText(
  artifact: SourceArtifactDraft | null | undefined,
  mimeType = 'text/plain',
) {
  const part = artifact?.parts.find((entry) => entry.role === 'original' && entry.mimeType === mimeType)
  if (!part || part.encoding === 'binary') return ''
  try {
    return decodeUtf16CodeUnits(sourceArtifactPartBytes(part))
  } catch {
    return ''
  }
}

/** 原生 RTF/图片只提供原始字节，不将其按 UTF-16 文本解码。 */
export function sourceArtifactPartBytes(part: SourceArtifactPart): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(part.dataBase64)) {
    throw new Error('原始来源片段编码不正确')
  }
  const bytes = base64ToBytes(part.dataBase64)
  if (!Number.isSafeInteger(part.byteLength) || bytes.byteLength !== part.byteLength) {
    throw new Error('原始来源片段长度不正确')
  }
  return bytes
}

function clipboardStringTypes(clipboardData: ClipboardStringSource | null | undefined) {
  let advertised: string[] = []
  try {
    advertised = Array.from(clipboardData?.types ?? [])
      .map((type) => `${type}`.trim().toLowerCase())
      .filter((type) => type && type !== 'files')
  } catch {
    // 某些 WebView 不允许枚举剪贴板类型，仍按标准纯文本和 HTML 尝试读取。
  }
  const types = advertised.length ? advertised : ['text/html', 'text/plain']
  return [...new Set(types)]
}

function sourceArtifactLimits(overrides: SourceArtifactLimits) {
  const limit = (value: number | undefined, fallback: number) => Number.isFinite(value)
    ? Math.max(0, Math.trunc(value ?? fallback))
    : fallback
  return {
    maxCanonicalBytes: limit(overrides.maxCanonicalBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxCanonicalBytes),
    maxFileHashBytes: limit(overrides.maxFileHashBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFileHashBytes),
    maxFileHashTotalBytes: limit(overrides.maxFileHashTotalBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFileHashTotalBytes),
    maxFiles: limit(overrides.maxFiles, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxFiles),
    maxOriginalBytes: limit(overrides.maxOriginalBytes, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxOriginalBytes),
    maxParts: limit(overrides.maxParts, DEFAULT_SOURCE_ARTIFACT_LIMITS.maxParts),
  }
}

function boundedSourceArtifactParts(parts: SourceArtifactPart[], maxParts: number, maxBytes: number) {
  const kept: SourceArtifactPart[] = []
  let bytes = 0
  // 优先保留最近一次粘贴的原始表示；返回时恢复原有时间顺序。
  for (let index = parts.length - 1; index >= 0 && kept.length < maxParts; index -= 1) {
    const part = parts[index]
    const partBytes = sourceArtifactPartByteLength(part)
    if (partBytes > maxBytes || bytes + partBytes > maxBytes) continue
    kept.push(part)
    bytes += partBytes
  }
  return kept.reverse()
}

function sourceArtifactPartByteLength(part: SourceArtifactPart) {
  if (!Number.isSafeInteger(part.byteLength) || part.byteLength < 0) return Number.POSITIVE_INFINITY
  // 元数据可能来自导入或旧版本，不能只信 byteLength；Base64 长度也必须落在同一预算内。
  const padding = part.dataBase64.endsWith('==') ? 2 : part.dataBase64.endsWith('=') ? 1 : 0
  const encodedBytes = Math.max(0, Math.floor(part.dataBase64.length / 4) * 3 - padding)
  return Math.max(part.byteLength, encodedBytes)
}

function sourceArtifactTextPartSync(mimeType: string, value: string, role: SourceArtifactPart['role']): SourceArtifactPart {
  const bytes = encodeUtf16CodeUnits(value)
  return {
    mimeType,
    role,
    encoding: 'utf-16le-code-units',
    dataBase64: bytesToBase64(bytes),
    byteLength: bytes.byteLength,
    sha256: '',
  }
}

function encodeUtf16CodeUnits(value: string) {
  const bytes = new Uint8Array(value.length * 2)
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index)
    bytes[index * 2] = codeUnit & 0xff
    bytes[index * 2 + 1] = codeUnit >>> 8
  }
  return bytes
}

function decodeUtf16CodeUnits(bytes: Uint8Array) {
  if (bytes.byteLength % 2) throw new Error('Invalid UTF-16 code-unit payload')
  const chunks: string[] = []
  const chunkSize = 0x4000
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize * 2) {
    const codes: number[] = []
    const end = Math.min(bytes.byteLength, offset + chunkSize * 2)
    for (let index = offset; index < end; index += 2) codes.push(bytes[index] | (bytes[index + 1] << 8))
    chunks.push(String.fromCharCode(...codes))
  }
  return chunks.join('')
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunkSize = 0x4000
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.byteLength, offset + chunkSize)))
  }
  return btoa(binary)
}

function base64ToBytes(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function sha256Hex(bytes: Uint8Array) {
  if (!globalThis.crypto?.subtle) return ''
  try {
    const input = new Uint8Array(bytes.byteLength)
    input.set(bytes)
    const digest = await globalThis.crypto.subtle.digest('SHA-256', input)
    return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
  } catch {
    return ''
  }
}
