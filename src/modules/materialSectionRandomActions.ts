import { downloadTextFileFromBrowser } from '../backend'
import type { RandomCandidate, RandomPreviousState } from '../randomEngine'
import type {
  AppData,
  GenerationHistory,
  GenerationRuleSnapshot,
  MaterialDetail,
  MaterialItem,
  SaveGenerationHistoryResult,
} from './appSupport'
import type { CompactRandomSelectionResult, SaveHistoryPayload } from './backendHooks'
import type { MaterialSectionExport } from './materialSectionRandom'
import type {
  MaterialSectionHistorySaveRequest,
  MaterialSectionServerRandomRequest,
  MaterialSectionServerRandomResult,
} from './materialSectionRandomPanel'
import {
  normalizeMaterialSectionRandomPreferences,
  writeMaterialSectionRandomRestore,
  writeMaterialSectionRandomPreferences,
} from './materialSectionRandomPreferences'

export type MaterialSectionRandomActionDependencies = {
  browserMode: boolean
  applyData: (data: AppData) => unknown
  setNotice: (message: string) => void
  exportTextFile: (fileName: string, content: string) => Promise<string | null>
  saveGenerationHistory: (payload: SaveHistoryPayload) => Promise<SaveGenerationHistoryResult>
  generateServerCandidateSelection: <T>(payload: {
    candidates: RandomCandidate<T>[]
    rule: MaterialSectionServerRandomRequest['rule']
    previous?: RandomPreviousState
  }) => Promise<CompactRandomSelectionResult>
  loadMaterialDetail: (id: number) => Promise<MaterialDetail>
  openMaterialDetail: (item: MaterialItem) => Promise<void>
  openRandomMode: () => void
}

export function createMaterialSectionRandomActions(dependencies: MaterialSectionRandomActionDependencies) {
  return {
    saveHistory: async (request: MaterialSectionHistorySaveRequest) => {
      const saved = await dependencies.saveGenerationHistory(materialSectionHistoryPayload(request))
      if (saved.data) dependencies.applyData(saved.data)
      return saved.historyId
    },
    generateServer: async (request: MaterialSectionServerRandomRequest): Promise<MaterialSectionServerRandomResult> => {
      return dependencies.generateServerCandidateSelection({
        candidates: request.candidates,
        rule: request.rule,
        previous: {},
      })
    },
    exportFile: async (file: MaterialSectionExport) => {
      if (dependencies.browserMode) {
        downloadTextFileFromBrowser(file.fileName, file.content)
        dependencies.setNotice(`已下载：${file.fileName}`)
        return
      }
      const exportedPath = await dependencies.exportTextFile(file.fileName, file.content)
      if (!exportedPath) throw new Error('已取消导出')
      dependencies.setNotice(`已导出：${exportedPath}`)
    },
    restoreHistoryRule: async (entry: GenerationHistory, availableItems: MaterialItem[]) => {
      const snapshot = entry.ruleSnapshot
      const source = snapshot?.sourceMeta
      if (source?.source !== 'material-detail-sections') return false
      const materialId = Number(source.materialId)
      if (!Number.isFinite(materialId) || materialId <= 0) {
        dependencies.setNotice('这条正文随机历史缺少来源素材，无法恢复规则')
        return true
      }
      try {
        const item = availableItems.find((candidate) => candidate.id === materialId) ??
          (await dependencies.loadMaterialDetail(materialId)).item
        writeMaterialSectionRandomPreferences(normalizeMaterialSectionRandomPreferences({
          splitMode: source.splitMode,
          smartMode: source.smartMode,
          generationCount: snapshot?.countRequested ?? entry.countRequested,
          allowRepeat: snapshot?.allowRepeat ?? entry.allowRepeat,
          separator: source.separator,
          customHeadingRuleText: source.customHeadingRuleText,
        }))
        writeMaterialSectionRandomRestore({
          materialId, seed: snapshot?.randomSeed ?? '',
          ...(Array.isArray(source.includedSectionIds) ? { includedSectionIds: source.includedSectionIds as string[], contentSignature: typeof source.contentSignature === 'string' ? source.contentSignature : undefined, splitSignature: typeof source.splitSignature === 'string' ? source.splitSignature : undefined } : {}),
        })
        await dependencies.openMaterialDetail(item)
        dependencies.openRandomMode()
        dependencies.setNotice('已恢复正文随机规则和来源素材')
      } catch (error) {
        dependencies.setNotice(`正文随机规则恢复失败：${errorMessage(error)}`)
      }
      return true
    },
  }
}

function materialSectionHistoryPayload(request: MaterialSectionHistorySaveRequest): SaveHistoryPayload {
  const title = request.item.title?.trim() || request.results[0]?.title || `素材 ${request.item.id}`
  const sourceLabel = `素材详情：${title}`.slice(0, 120)
  const ruleSnapshot: GenerationRuleSnapshot = {
    countRequested: request.countRequested,
    allowRepeat: request.preferences.allowRepeat,
    includeIndex: false,
    outputFormat: 'lines',
    outputTemplate: '',
    useMixedGroups: false,
    groupRatios: {},
    randomSeed: request.seed,
    randomWeightMode: 'equal',
    excludePreviousResult: false,
    activeMixedGroupIds: [request.item.groupId],
    groupId: request.item.groupId,
    sourceLabel,
    sourceScope: { kind: 'group', groupId: request.item.groupId, categoryId: null },
    sourceMeta: {
      source: 'material-detail-sections',
      materialId: request.item.id,
      splitMode: request.preferences.splitMode,
      smartMode: request.preferences.smartMode,
      separator: request.preferences.separator,
      customHeadingRuleText: request.preferences.customHeadingRuleText,
      engine: request.meta.engine,
      includedSectionIds: request.includedSectionIds,
      contentSignature: request.contentSignature,
      splitSignature: request.splitSignature,
    },
  }
  return {
    groupId: request.item.groupId,
    sourceLabel,
    resultName: `${title} · 正文随机 ${request.results.length} 条`.slice(0, 120),
    countRequested: request.countRequested,
    allowRepeat: request.preferences.allowRepeat,
    outputFormat: 'lines',
    includeIndex: false,
    result: request.results.map((section) => section.text).join('\n\n---\n\n'),
    resultItemIds: [],
    resultMeta: request.meta,
    ruleSnapshot,
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : '未知错误'
}