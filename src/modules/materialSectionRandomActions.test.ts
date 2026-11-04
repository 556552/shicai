import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GenerationHistory, MaterialItem } from './appSupport'
import type { SaveHistoryPayload } from './backendHooks'
import { createMaterialSectionRandomActions } from './materialSectionRandomActions'
import { generateMaterialSectionSelection, type MaterialSection } from './materialSectionRandom'
import { DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES, readMaterialSectionRandomRestore } from './materialSectionRandomPreferences'

const item: MaterialItem = { id: 7, groupId: 3, revision: 1, itemType: 'text', title: '来源正文', value: '正文', enabled: true, weight: 1, contentHash: 'body-v1', assetCount: 0, createdAt: '', updatedAt: '' }
const section = (id: string): MaterialSection => ({ id, title: id, text: `正文 ${id}`, startLine: 1, endLine: 2, reasonLabel: '标题', confidence: 'high' })
function setup() {
  const values = new Map<string, string>()
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) } })
  const dependencies = {
    browserMode: true, applyData: vi.fn(), setNotice: vi.fn(), exportTextFile: vi.fn(),
    saveGenerationHistory: vi.fn<(payload: SaveHistoryPayload) => Promise<{ historyId: number }>>(() => Promise.resolve({ historyId: 42 })), generateServerCandidateSelection: vi.fn(),
    loadMaterialDetail: vi.fn(() => Promise.resolve({ item, assets: [] })), openMaterialDetail: vi.fn(() => Promise.resolve()), openRandomMode: vi.fn(),
  }
  return { dependencies, actions: createMaterialSectionRandomActions(dependencies) }
}
afterEach(() => vi.unstubAllGlobals())

describe('material section random history', () => {
  it('stores the selected pool separately from the generated subset and does not write synthetic paragraph IDs as material IDs', async () => {
    const { actions, dependencies } = setup()
    const candidates = [section('section-a'), section('section-b')]
    const generated = generateMaterialSectionSelection(candidates, 1, false, 'seed')
    await expect(actions.saveHistory({ item, results: [candidates[1]], countRequested: 1, preferences: DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES, seed: 'seed', meta: generated.meta, includedSectionIds: candidates.map((candidate) => candidate.id), contentSignature: 'content:body-v1', splitSignature: 'split-v1' })).resolves.toBe(42)
    expect(dependencies.saveGenerationHistory).toHaveBeenCalledOnce()
    const saved = dependencies.saveGenerationHistory.mock.calls[0][0]
    expect(saved.resultItemIds).toEqual([])
    expect(saved.result).toBe(candidates[1].text)
    expect(saved.ruleSnapshot?.randomSeed).toBe('seed')
    expect(saved.ruleSnapshot?.sourceMeta).toMatchObject({ materialId: 7, includedSectionIds: ['section-a', 'section-b'], contentSignature: 'content:body-v1', splitSignature: 'split-v1' })
  })

  it('restores the source, exact selected IDs and seed before opening the random panel', async () => {
    const { actions, dependencies } = setup()
    const entry: GenerationHistory = {
      id: 1, revision: 1, groupId: 3, groupName: '模块', sourceLabel: '正文随机', countRequested: 1, allowRepeat: false, outputFormat: 'lines', includeIndex: false, hasMedia: false, resultPreview: '正文', resultLength: 2, createdAt: '',
      ruleSnapshot: { countRequested: 1, allowRepeat: false, includeIndex: false, outputFormat: 'lines', outputTemplate: '', useMixedGroups: false, groupRatios: {}, randomSeed: 'history-seed', excludePreviousResult: false, activeMixedGroupIds: [3], groupId: 3, sourceLabel: '正文随机',
        sourceMeta: { source: 'material-detail-sections', materialId: 7, splitMode: 'all', includedSectionIds: ['section-b'], contentSignature: 'content:body-v1', splitSignature: 'split-v1' },
      },
    }
    await expect(actions.restoreHistoryRule(entry, [item])).resolves.toBe(true)
    expect(dependencies.loadMaterialDetail).not.toHaveBeenCalled()
    expect(dependencies.openMaterialDetail).toHaveBeenCalledWith(item)
    expect(dependencies.openRandomMode).toHaveBeenCalledOnce()
    expect(readMaterialSectionRandomRestore(7)).toEqual({ materialId: 7, seed: 'history-seed', includedSectionIds: ['section-b'], contentSignature: 'content:body-v1', splitSignature: 'split-v1' })
  })
})