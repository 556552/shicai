export const SOURCE_ARTIFACT_SCHEMA_VERSION = 1

export type SourceArtifactPart = {
  mimeType: string
  role: 'canonical' | 'original'
  encoding: 'utf-16le-code-units'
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
  schemaVersion: typeof SOURCE_ARTIFACT_SCHEMA_VERSION
  sourceKind: 'clipboard' | 'manual-edit' | 'import'
  captureMode: 'paste-event' | 'manual-edit' | 'import'
  capturedAt: string
  primaryMimeType: string
  parts: SourceArtifactPart[]
  files: SourceArtifactFile[]
}

type ClipboardStringSource = Pick<DataTransfer, 'getData'> & Partial<Pick<DataTransfer, 'types'>>

export async function captureClipboardSourceArtifact(
  clipboardData: ClipboardStringSource | null | undefined,
  files: File[] = [],
): Promise<SourceArtifactDraft | null> {
  if (!clipboardData && !files.length) return null
  const types = clipboardStringTypes(clipboardData)
  const pendingParts: SourceArtifactPart[] = []
  for (const mimeType of types) {
    let value: string
    try {
      value = clipboardData?.getData(mimeType) ?? ''
    } catch {
      continue
    }
    if (!value && mimeType !== 'text/plain' && mimeType !== 'text/html') continue
    pendingParts.push(sourceArtifactTextPartSync(mimeType, value, 'original'))
  }
  const parts = await Promise.all(pendingParts.map(async (part) => ({
    ...part,
    sha256: await sha256Hex(base64ToBytes(part.dataBase64)),
  })))
  const fileParts = await Promise.all(files.map(async (file, sortOrder) => {
    let bytes = new Uint8Array()
    try {
      bytes = new Uint8Array(await file.arrayBuffer())
    } catch {
      // 文件字节仍由后续上传链路校验；读取受限时至少保留剪贴板提供的原始元数据。
    }
    return {
      sortOrder,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      byteLength: bytes.byteLength,
      lastModified: file.lastModified,
      sha256: await sha256Hex(bytes),
    }
  }))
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
): SourceArtifactDraft | undefined {
  const base = artifact ?? {
    schemaVersion: SOURCE_ARTIFACT_SCHEMA_VERSION,
    sourceKind: 'manual-edit' as const,
    captureMode: 'manual-edit' as const,
    capturedAt: new Date().toISOString(),
    primaryMimeType: 'text/markdown',
    parts: [],
    files: [],
  }
  const canonicalPart = sourceArtifactTextPartSync('text/markdown', text, 'canonical')
  return {
    ...base,
    primaryMimeType: 'text/markdown',
    parts: [canonicalPart, ...base.parts.filter((part) => part.role !== 'canonical')],
    files: files ? files.map((file, sortOrder) => {
      const previous = base.files.find((part) => part.sortOrder === sortOrder && part.byteLength === file.size)
      return {
        sortOrder,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        byteLength: file.size,
        lastModified: file.lastModified,
        sha256: previous?.sha256 ?? '',
      }
    }) : base.files,
  }
}

export function mergeSourceArtifacts(
  current: SourceArtifactDraft | null | undefined,
  incoming: SourceArtifactDraft,
) {
  if (!current) return incoming
  return {
    ...incoming,
    capturedAt: current.capturedAt || incoming.capturedAt,
    parts: [
      ...incoming.parts.filter((part) => part.role === 'canonical'),
      ...current.parts.filter((part) => part.role === 'original'),
      ...incoming.parts.filter((part) => part.role === 'original'),
    ],
    files: [...current.files, ...incoming.files].map((file, sortOrder) => ({ ...file, sortOrder })),
  }
}

export function sourceArtifactCanonicalText(artifact: SourceArtifactDraft | null | undefined) {
  const part = artifact?.parts.find((entry) => entry.role === 'canonical')
    ?? artifact?.parts.find((entry) => entry.mimeType === artifact.primaryMimeType)
    ?? artifact?.parts.find((entry) => entry.mimeType === 'text/plain')
  if (!part) return ''
  try {
    return decodeUtf16CodeUnits(base64ToBytes(part.dataBase64))
  } catch {
    return ''
  }
}

export function sourceArtifactOriginalText(
  artifact: SourceArtifactDraft | null | undefined,
  mimeType = 'text/plain',
) {
  const part = artifact?.parts.find((entry) => entry.role === 'original' && entry.mimeType === mimeType)
  if (!part) return ''
  try {
    return decodeUtf16CodeUnits(base64ToBytes(part.dataBase64))
  } catch {
    return ''
  }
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
