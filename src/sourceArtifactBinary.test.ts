import { describe, expect, it } from 'vitest'
import { mergeSourceArtifacts, sourceArtifactCanonicalText, sourceArtifactOriginalText, sourceArtifactPartBytes, withCanonicalSourceText, type SourceArtifactDraft } from './sourceArtifact'
import { validateCommandResponse } from './responseContracts'

function nativeArtifact(): SourceArtifactDraft {
  return {
    schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt: '2026-10-11T00:00:00.000Z', primaryMimeType: 'text/rtf', files: [],
    parts: [{ mimeType: 'text/rtf', role: 'original', encoding: 'binary', dataBase64: 'AP/+QQA=', byteLength: 5, sha256: '', itemIndex: 0, nativeType: 'public.rtf' }],
  }
}

describe('native binary source artifacts', () => {
  it('keeps odd-length original bytes and never presents binary as UTF-16', () => {
    const artifact = nativeArtifact()
    expect([...sourceArtifactPartBytes(artifact.parts[0])]).toEqual([0, 255, 254, 65, 0])
    expect(sourceArtifactOriginalText(artifact, 'text/rtf')).toBe('')
    expect(sourceArtifactCanonicalText(artifact)).toBe('')
  })

  it('preserves an accepted native original when a canonical editing budget is smaller', () => {
    const artifact = nativeArtifact()
    const original = structuredClone(artifact.parts[0])
    const edited = withCanonicalSourceText(artifact, '新的正文', undefined, { maxParts: 1, maxOriginalBytes: 0 })!
    expect(edited.schemaVersion).toBe(2)
    expect(edited.parts).toEqual([original])
    const complete = withCanonicalSourceText(artifact, '新的正文')!
    expect(sourceArtifactCanonicalText(complete)).toBe('新的正文')
    expect(complete.parts[1]).toEqual(original)
  })

  it('keeps derived representations distinct from originals across manual edits', () => {
    const native = nativeArtifact()
    native.parts.push({ mimeType: 'text/html', role: 'derived', encoding: 'utf-16le-code-units', dataBase64: 'QQA=', byteLength: 2, sha256: '' })
    const manual = withCanonicalSourceText(null, '用户补充')!
    const merged = mergeSourceArtifacts(native, manual, { maxParts: 1, maxOriginalBytes: 0 })
    expect(merged.schemaVersion).toBe(2)
    expect(merged.parts.slice(1)).toEqual(native.parts)
    expect(sourceArtifactCanonicalText(merged)).toBe('用户补充')
    expect(sourceArtifactOriginalText(merged, 'text/html')).toBe('')
  })

  it('rejects malformed or truncated original data before a download is offered', () => {
    const part = nativeArtifact().parts[0]
    expect(() => sourceArtifactPartBytes({ ...part, byteLength: 4 })).toThrow('长度')
    expect(() => sourceArtifactPartBytes({ ...part, dataBase64: 'bad!' })).toThrow('编码')
  })

  it('accepts native material responses only with a matching binary schema', () => {
    const sourceArtifact = { ...nativeArtifact(), revision: 1, manifestSha256: '0'.repeat(64), byteLength: 5, createdAt: '2026-10-11T00:00:00.000Z' }
    const response = { item: { id: 1, groupId: 2, value: '正文', itemType: 'text' }, assets: [], sourceArtifact }
    expect(validateCommandResponse('get_material_detail', response)).toBe(response)
    for (const invalid of [
      { ...sourceArtifact, schemaVersion: 1 },
      { ...sourceArtifact, parts: [{ ...sourceArtifact.parts[0], itemIndex: -1 }] },
      { ...sourceArtifact, parts: [{ ...sourceArtifact.parts[0], role: 'canonical' }] },
    ]) expect(() => validateCommandResponse('get_material_detail', { ...response, sourceArtifact: invalid })).toThrow('sourceArtifact')
  })
})