import { describe, expect, it } from 'vitest'
import { mergeNativeClipboardDuplicates as baseline } from './__fixtures__/clipboardRecordMergeBaseline'
import { mergeNativeClipboardDuplicates as optimized } from './clipboardRecordMerge'
import { emptyClipboardState } from './clipboardState'
import type { ClipboardRecord } from './clipboardTypes'

describe('剪贴板合并索引', () => {
  it('对不同顺序、编辑状态、图片字节和容量限制保持原有结果', () => {
    let seed = 20261027
    const rand = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 8) % n }
    for (let sample = 0; sample < 500; sample++) {
      const state = emptyClipboardState()
      for (let i = 0; i < 60; i++) {
        const text = ['', '  ', '正文', '文本', 'abc'][rand(5)]
        const id = `${sample}:${i}`
        const images = Array.from({ length: rand(3) }, () => ({ fileName: `a${rand(3)}`, mimeType: ['image/png', 'image/jpeg'][rand(2)], dataBase64: ['aabb', 'ccdd', 'aaaa', 'ccc'][rand(4)] }))
        const mode = rand(3)
        const record: ClipboardRecord = { id, contentHash: id, capturedAt: '2026-10-10T00:00:00.000Z', title: 't', text, plainText: text, sourceLabel: '', status: ['pending', 'saved', 'ignored'][rand(3)] as ClipboardRecord['status'], materialId: null, images,
          captureMode: mode === 0 ? 'native-clipboard' : undefined,
          sourceArtifact: mode === 1 ? { schemaVersion: 1, sourceKind: 'clipboard', captureMode: 'browser-read', capturedAt: '2026-10-10T00:00:00.000Z', primaryMimeType: 'text/plain', parts: [], files: [{ sortOrder: 0, fileName: 'x', mimeType: 'image/png', byteLength: 1, lastModified: 0, sha256: 'x' }] } : undefined,
          warnings: rand(5) === 0 ? ['warn'] : [] }
        state.records.push(record)
        if (rand(3) === 0) state.drafts[id] = { title: 't', text: rand(2) ? text : 'edited', tags: rand(2) ? [] : ['tag'] }
        if (rand(4) === 0) state.session.selectedIds.push(id)
      }
      const stable = new Set(state.session.selectedIds)
      const limit = [1, 500, 10000][rand(3)]
      const expected = baseline(state, stable, limit)
      const actual = optimized(state, stable, limit)
      expect(actual).toEqual(expected)
      expect(actual === state).toBe(expected === state)
    }
  })

  it('不同正文的历史不会逐对读取正文比较', () => {
    let reads = 0
    const state = emptyClipboardState()
    for (let index = 0; index < 300; index++) {
      const text = `独立内容 ${index}`
      state.records.push({ id: String(index), contentHash: String(index), capturedAt: '', title: '', get text() { reads++; return text }, plainText: text, sourceLabel: '', status: 'pending', materialId: null, images: [], captureMode: 'native-clipboard' })
    }
    baseline(state)
    expect(reads).toBeGreaterThan(300 * 20)
    reads = 0
    optimized(state)
    expect(reads).toBeLessThan(300 * 5)
  })
})