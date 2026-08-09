import { describe, expect, it } from 'vitest'
import {
  decryptFeedbackArchive,
  encryptFeedbackArchive,
  feedbackArchiveChecksum,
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
})
