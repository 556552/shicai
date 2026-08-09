import { describe, expect, it } from 'vitest'
import { feedbackArtifactEvidenceReference } from './feedbackEvidence'

describe('feedback artifact evidence', () => {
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
})
