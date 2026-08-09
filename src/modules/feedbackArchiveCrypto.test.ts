import { describe, expect, it } from 'vitest'
import {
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

  it('produces a stable SHA-256 integrity checksum', async () => {
    await expect(feedbackArchiveChecksum({ events: [], version: 2 })).resolves.toMatch(/^[a-f0-9]{64}$/)
    expect(await feedbackArchiveChecksum({ version: 2, nested: { z: true, a: 1 }, events: [] }))
      .toBe(await feedbackArchiveChecksum({ events: [], nested: { a: 1, z: true }, version: 2 }))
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
})
