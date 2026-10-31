import { describe, expect, it } from 'vitest'
import {
  assertFeedbackArchiveFileSize,
  assertFeedbackArchiveTextSize,
  decryptFeedbackArchive,
  encryptFeedbackArchive,
  feedbackArchiveChecksum,
  feedbackArchivePasswordByteLength,
  isFeedbackArchivePasswordValid,
} from './feedbackArchiveCrypto'

describe('feedback archive protection', () => {
  it('encrypts with authenticated encryption and rejects a wrong password', async () => {
    const plaintext = JSON.stringify({ events: [{ id: 'private-event' }], version: 2 })
    const encrypted = await encryptFeedbackArchive(plaintext, 'correct horse battery staple')

    expect(encrypted).not.toContain('private-event')
    await expect(decryptFeedbackArchive(encrypted, 'wrong password')).rejects.toThrow('密码不正确')
    await expect(decryptFeedbackArchive(encrypted, 'correct horse battery staple')).resolves.toBe(plaintext)
  })

  it('authenticates salt, nonce and payload and uses fresh randomness for each archive', async () => {
    const password = 'archive-integrity-password'
    const plaintext = '{"events":[],"version":2}'
    const first = JSON.parse(await encryptFeedbackArchive(plaintext, password)) as Record<string, string>
    const second = JSON.parse(await encryptFeedbackArchive(plaintext, password)) as Record<string, string>
    expect(first.salt).not.toBe(second.salt)
    expect(first.iv).not.toBe(second.iv)
    expect(first.ciphertext).not.toBe(second.ciphertext)
    for (const field of ['salt', 'iv', 'ciphertext'] as const) {
      const bytes = Uint8Array.from(atob(first[field]), (char) => char.charCodeAt(0))
      bytes[0] ^= 1
      const changed = { ...first, [field]: btoa(String.fromCharCode(...bytes)) }
      await expect(decryptFeedbackArchive(JSON.stringify(changed), password)).rejects.toThrow('完整性校验失败')
    }
  })

  it('produces a stable SHA-256 integrity checksum', async () => {
    await expect(feedbackArchiveChecksum({ events: [], version: 2 })).resolves.toMatch(/^[a-f0-9]{64}$/)
    expect(await feedbackArchiveChecksum({ version: 2, nested: { z: true, a: 1 }, events: [] }))
      .toBe(await feedbackArchiveChecksum({ events: [], nested: { a: 1, z: true }, version: 2 }))
  })

  it('rejects deeply nested or overpopulated canonical JSON without overflowing the stack', async () => {
    let nested: unknown = 'leaf'
    for (let depth = 0; depth < 20; depth += 1) nested = { nested }

    await expect(feedbackArchiveChecksum(nested, 1024, { maxDepth: 8 }))
      .rejects.toThrow('嵌套层级过深')
    await expect(feedbackArchiveChecksum({ a: 1, b: 2, c: 3 }, 1024, { maxNodes: 3 }))
      .rejects.toThrow('结构节点过多')
  })

  it('round-trips a payload large enough to require chunked Base64 conversion', async () => {
    const plaintext = JSON.stringify({ value: '资料'.repeat(40_000) })
    const encrypted = await encryptFeedbackArchive(plaintext, 'chunked-password')

    await expect(decryptFeedbackArchive(encrypted, 'chunked-password')).resolves.toBe(plaintext)
  })

  it('decrypts the shared Web and Apple compatibility fixture', async () => {
    const encrypted = JSON.stringify({
      ciphertext: 'FODFy2pJFtX3WgN+YwJBPRj4/UWx95GdYIB55tQbpI1DFeIZjmYXjz7QFw94QZzj8sA3Zi9pux8w',
      format: 'shicai-feedback-encrypted-v1',
      iterations: 210000,
      iv: 'EBESExQVFhcYGRob',
      kdf: 'PBKDF2-SHA-256',
      salt: 'AAECAwQFBgcICQoLDA0ODw==',
    })

    await expect(decryptFeedbackArchive(encrypted, '🔐🔐'))
      .resolves.toBe('{"events":[],"settings":null,"version":1}')
    await expect(encryptFeedbackArchive('{}', '🔐🔐')).resolves.toContain('shicai-feedback-encrypted-v1')
  })

  it('rejects unsupported or malformed encryption parameters before decryption', async () => {
    const invalid = JSON.stringify({
      ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA==',
      format: 'shicai-feedback-encrypted-v1',
      iterations: 1,
      iv: 'AAAAAAAAAAAAAAAA',
      kdf: 'PBKDF2-SHA-256',
      salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    })

    await expect(decryptFeedbackArchive(invalid, 'long-enough-password'))
      .rejects.toThrow('格式不正确')
  })

  it('uses UTF-8 bytes consistently for multilingual archive passwords', () => {
    expect(feedbackArchivePasswordByteLength('🔐🔐')).toBe(8)
    expect(isFeedbackArchivePasswordValid('🔐🔐')).toBe(true)
    expect(isFeedbackArchivePasswordValid('密码')).toBe(false)
    expect(isFeedbackArchivePasswordValid('12345678')).toBe(true)
  })

  it('rejects oversized archive files before the browser reads their text', () => {
    expect(() => assertFeedbackArchiveFileSize({ size: 1025 }, 1024)).toThrow('不能超过 1024 字节')
    expect(() => assertFeedbackArchiveFileSize({ size: 1024 }, 1024)).not.toThrow()
  })

  it('bounds direct archive text, encryption, and decrypted plaintext APIs', async () => {
    expect(() => assertFeedbackArchiveTextSize('你你', 5)).toThrow('不能超过 5 字节')
    await expect(encryptFeedbackArchive('oversized', '12345678', 4)).rejects.toThrow('不能超过 4 字节')

    const encrypted = await encryptFeedbackArchive('12345', '12345678', 5)
    await expect(decryptFeedbackArchive(encrypted, '12345678', 1024, 4))
      .rejects.toThrow('解密内容不能超过 4 字节')
    await expect(decryptFeedbackArchive('{"value":"too large"}', undefined, 4))
      .rejects.toThrow('不能超过 4 字节')
  })
})
