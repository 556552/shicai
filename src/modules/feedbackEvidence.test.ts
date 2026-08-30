import { describe, expect, it } from 'vitest'
import { createFeedbackEvidenceRequestGate, feedbackArtifactEvidenceReference } from './feedbackEvidence'

describe('feedback artifact evidence', () => {
  it('invalidates a slower evidence hash when a newer selection starts', () => {
    const gate = createFeedbackEvidenceRequestGate()
    const first = gate.begin()
    const second = gate.begin()

    expect(gate.isCurrent(first)).toBe(false)
    expect(gate.isCurrent(second)).toBe(true)
    gate.invalidate()
    expect(gate.isCurrent(second)).toBe(false)
  })

  it('creates a stable privacy-safe reference without retaining the file name or content', async () => {
    const bytes = new TextEncoder().encode('可验证交付物')
    const file = {
      arrayBuffer: () => Promise.resolve(bytes.buffer),
      name: '客户名单-不要保存.pdf',
      size: bytes.byteLength,
      type: 'application/pdf',
    }
    const first = await feedbackArtifactEvidenceReference(file)
    const second = await feedbackArtifactEvidenceReference(file)

    expect(first).toEqual(second)
    expect(first).toMatchObject({ kind: 'artifact', verificationStatus: 'verified' })
    expect(first.id).toMatch(/^artifact:sha256:[a-f0-9]{64}$/)
    expect(JSON.stringify(first)).not.toContain(file.name)
    expect(JSON.stringify(first)).not.toContain('可验证交付物')
  })

  it('rejects oversized evidence before reading it into memory', async () => {
    let read = false
    const file = {
      arrayBuffer: () => {
        read = true
        return Promise.resolve(new ArrayBuffer(0))
      },
      size: 1025,
      type: 'application/pdf',
    }

    await expect(feedbackArtifactEvidenceReference(file, 1024)).rejects.toThrow('不能超过 1024 字节')
    expect(read).toBe(false)
  })
})
