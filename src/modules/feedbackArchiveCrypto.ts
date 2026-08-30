const ENCRYPTED_FORMAT = 'shicai-feedback-encrypted-v1'
const PBKDF2_ITERATIONS = 210_000
export const DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES = 32 * 1024 * 1024
export const DEFAULT_FEEDBACK_ARCHIVE_PLAINTEXT_MAX_BYTES = 23 * 1024 * 1024
export type FeedbackArchiveStructureLimits = Partial<{
  maxDepth: number
  maxNodes: number
}>
export const DEFAULT_FEEDBACK_ARCHIVE_STRUCTURE_LIMITS: Readonly<Required<FeedbackArchiveStructureLimits>> = Object.freeze({
  maxDepth: configuredStructureLimit(import.meta.env.VITE_FEEDBACK_ARCHIVE_MAX_DEPTH, 64, 8, 256),
  maxNodes: configuredStructureLimit(import.meta.env.VITE_FEEDBACK_ARCHIVE_MAX_NODES, 2_000_000, 10_000, 5_000_000),
})

export function assertFeedbackArchiveFileSize(
  file: Pick<File, 'size'>,
  maxBytes = DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES,
) {
  if (!Number.isFinite(file.size) || file.size < 0 || file.size > maxBytes) {
    throw new Error(`反馈归档不能超过 ${Math.max(0, Math.floor(maxBytes))} 字节`)
  }
}

export function feedbackArchiveTextByteLength(text: string) {
  return new TextEncoder().encode(text).byteLength
}

export function assertFeedbackArchiveTextSize(
  text: string,
  maxBytes = DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES,
) {
  void feedbackArchiveTextBytes(text, maxBytes)
}

function bytesToBase64(bytes: Uint8Array) {
  const chunks: string[] = []
  const chunkSize = 0x4000
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.byteLength, offset + chunkSize))))
  }
  return btoa(chunks.join(''))
}

function base64ToBytes(value: string) {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function passwordKey(password: string, salt: Uint8Array, usage: KeyUsage[]) {
  const saltBuffer = Uint8Array.from(salt).buffer
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, name: 'PBKDF2', salt: saltBuffer },
    material,
    { length: 256, name: 'AES-GCM' },
    false,
    usage,
  )
}

export async function feedbackArchiveChecksum(
  value: unknown,
  maxBytes = DEFAULT_FEEDBACK_ARCHIVE_PLAINTEXT_MAX_BYTES,
  limits: FeedbackArchiveStructureLimits = {},
) {
  const serialized = stableStringify(value, limits)
  const bytes = feedbackArchiveTextBytes(serialized, maxBytes)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function stableStringify(value: unknown, overrides: FeedbackArchiveStructureLimits) {
  const limits = {
    maxDepth: structureLimit(overrides.maxDepth, DEFAULT_FEEDBACK_ARCHIVE_STRUCTURE_LIMITS.maxDepth),
    maxNodes: structureLimit(overrides.maxNodes, DEFAULT_FEEDBACK_ARCHIVE_STRUCTURE_LIMITS.maxNodes),
  }
  return stableStringifyValue(value, { ancestors: new WeakSet<object>(), limits, nodes: 0 }, 0)
}

function stableStringifyValue(
  value: unknown,
  state: {
    ancestors: WeakSet<object>
    limits: Required<FeedbackArchiveStructureLimits>
    nodes: number
  },
  depth: number,
): string {
  state.nodes += 1
  if (state.nodes > state.limits.maxNodes) throw new Error('反馈归档结构节点过多')
  if (depth > state.limits.maxDepth) throw new Error('反馈归档嵌套层级过深')
  if (!value || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (state.ancestors.has(value)) throw new Error('反馈归档不能包含循环引用')
  state.ancestors.add(value)
  try {
    if (Array.isArray(value)) {
      return `[${value.map((entry) => stableStringifyValue(entry, state, depth + 1)).join(',')}]`
    }
    const source = value as Record<string, unknown>
    return `{${Object.keys(source).sort().map((key) => (
      `${JSON.stringify(key)}:${stableStringifyValue(source[key], state, depth + 1)}`
    )).join(',')}}`
  } finally {
    state.ancestors.delete(value)
  }
}

export async function encryptFeedbackArchive(
  plaintext: string,
  password: string,
  maxBytes = DEFAULT_FEEDBACK_ARCHIVE_PLAINTEXT_MAX_BYTES,
) {
  if (!isFeedbackArchivePasswordValid(password)) throw new Error('归档密码至少需要 8 个 UTF-8 字节')
  const plaintextBytes = feedbackArchiveTextBytes(plaintext, maxBytes)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await passwordKey(password, salt, ['encrypt'])
  const encrypted = await crypto.subtle.encrypt(
    { iv, name: 'AES-GCM' },
    key,
    plaintextBytes,
  )
  return JSON.stringify({
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    format: ENCRYPTED_FORMAT,
    iterations: PBKDF2_ITERATIONS,
    iv: bytesToBase64(iv),
    kdf: 'PBKDF2-SHA-256',
    salt: bytesToBase64(salt),
  }, null, 2)
}

export function feedbackArchivePasswordByteLength(password: string) {
  return new TextEncoder().encode(password).length
}

export function isFeedbackArchivePasswordValid(password: string) {
  return feedbackArchivePasswordByteLength(password) >= 8
}

export async function decryptFeedbackArchive(
  text: string,
  password?: string,
  maxArchiveBytes = DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES,
  maxPlaintextBytes = DEFAULT_FEEDBACK_ARCHIVE_PLAINTEXT_MAX_BYTES,
) {
  assertFeedbackArchiveTextSize(text, maxArchiveBytes)
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return text
  const envelope = parsed as Record<string, unknown>
  if (envelope.format !== ENCRYPTED_FORMAT) return text
  if (!password) throw new Error('这个反馈归档已加密，请输入归档密码')
  if (
    envelope.iterations !== PBKDF2_ITERATIONS
    || envelope.kdf !== 'PBKDF2-SHA-256'
    || typeof envelope.salt !== 'string'
    || typeof envelope.iv !== 'string'
    || typeof envelope.ciphertext !== 'string'
  ) {
    throw new Error('加密反馈归档格式不正确')
  }
  if (estimatedBase64Bytes(envelope.ciphertext) > maxPlaintextBytes + 16) {
    throw new Error(`反馈归档解密内容不能超过 ${Math.max(0, Math.floor(maxPlaintextBytes))} 字节`)
  }
  let plaintext: ArrayBuffer
  try {
    const salt = base64ToBytes(envelope.salt)
    const iv = base64ToBytes(envelope.iv)
    const ciphertext = base64ToBytes(envelope.ciphertext)
    if (salt.length !== 16 || iv.length !== 12 || ciphertext.length <= 16) {
      throw new Error('invalid encrypted archive')
    }
    const key = await passwordKey(password, salt, ['decrypt'])
    plaintext = await crypto.subtle.decrypt(
      { iv, name: 'AES-GCM' },
      key,
      ciphertext,
    )
  } catch {
    throw new Error('归档密码不正确，或文件完整性校验失败')
  }
  if (plaintext.byteLength > maxPlaintextBytes) {
    throw new Error(`反馈归档解密内容不能超过 ${Math.max(0, Math.floor(maxPlaintextBytes))} 字节`)
  }
  return new TextDecoder().decode(plaintext)
}

function feedbackArchiveTextBytes(text: string, maxBytes: number) {
  const safeMaxBytes = Number.isFinite(maxBytes) ? Math.max(0, Math.floor(maxBytes)) : DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES
  // UTF-8 每个 UTF-16 code unit 至少占一个字节；先拒绝极端输入，避免仅为计数再分配大数组。
  if (text.length > safeMaxBytes) throw new Error(`反馈归档内容不能超过 ${safeMaxBytes} 字节`)
  const bytes = new TextEncoder().encode(text)
  if (bytes.byteLength > safeMaxBytes) throw new Error(`反馈归档内容不能超过 ${safeMaxBytes} 字节`)
  return bytes
}

function estimatedBase64Bytes(value: string) {
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor(value.length / 4) * 3 - padding)
}

function structureLimit(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Math.max(1, Math.trunc(Number(value))) : fallback
}

function configuredStructureLimit(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0
    ? Math.max(min, Math.min(max, Math.trunc(parsed)))
    : fallback
}
