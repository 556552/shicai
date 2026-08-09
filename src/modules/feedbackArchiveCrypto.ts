const ENCRYPTED_FORMAT = 'shicai-feedback-encrypted-v1'
const PBKDF2_ITERATIONS = 210_000

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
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

export async function feedbackArchiveChecksum(value: unknown) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableStringify(value)))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    return `{${Object.keys(source).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(source[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

export async function encryptFeedbackArchive(plaintext: string, password: string) {
  if (!isFeedbackArchivePasswordValid(password)) throw new Error('归档密码至少需要 8 个 UTF-8 字节')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await passwordKey(password, salt, ['encrypt'])
  const encrypted = await crypto.subtle.encrypt(
    { iv, name: 'AES-GCM' },
    key,
    new TextEncoder().encode(plaintext),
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

export async function decryptFeedbackArchive(text: string, password?: string) {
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
  try {
    const salt = base64ToBytes(envelope.salt)
    const iv = base64ToBytes(envelope.iv)
    const ciphertext = base64ToBytes(envelope.ciphertext)
    if (salt.length !== 16 || iv.length !== 12 || ciphertext.length <= 16) {
      throw new Error('invalid encrypted archive')
    }
    const key = await passwordKey(password, salt, ['decrypt'])
    const plaintext = await crypto.subtle.decrypt(
      { iv, name: 'AES-GCM' },
      key,
      ciphertext,
    )
    return new TextDecoder().decode(plaintext)
  } catch {
    throw new Error('归档密码不正确，或文件完整性校验失败')
  }
}
