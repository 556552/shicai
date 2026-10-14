import { errorMessage, type LastSave, type MaterialItem, type MutationResult } from './appSupport'
import type { useMaterialBackend } from './backendHooks'
import type { useOfflineEditQueue } from './useOfflineEditQueue'
import { resolveInsertedMaterialSave, uniqueLinesForSave, type MaterialTextSaveResult } from './materialSaveResult'

type MaterialTextWriteOptions = {
  autoDeduplicate: boolean
  library: { currentItems: MaterialItem[]; itemInventoryComplete?: boolean }
  backend: Pick<ReturnType<typeof useMaterialBackend>, 'addItems'>
  offline: Pick<ReturnType<typeof useOfflineEditQueue>, 'enqueue' | 'runQueueableSave'>
  onSaved: (result: MutationResult, save: LastSave | null) => void
  onNotice: (message: string) => void
}

/** 手工与生成素材共用写入；仅实际保存时加载，回执、离线状态与计数口径一致。 */
export async function saveMaterialText(lines: string[], groupId: number, { autoDeduplicate, library, backend, offline, onSaved, onNotice }: MaterialTextWriteOptions): Promise<MaterialTextSaveResult> {
  const failed = (message: string): MaterialTextSaveResult => ({ status: 'failed', savedCount: 0, skippedCount: 0, message })
  if (!lines.length || lines.some((line) => !line.trim() || /[\r\n\u2028\u2029]/.test(line) || line.includes(String.fromCharCode(0)))) return failed('每条素材必须是非空的单行文本')
  const existingValues = library.itemInventoryComplete === false ? null : new Set(library.currentItems.map((item) => item.value))
  const { duplicateValues, valuesToSave } = uniqueLinesForSave(lines, existingValues, autoDeduplicate)
  const skippedLocally = lines.length - valuesToSave.length
  if (!valuesToSave.length) {
    const message = `没有新增素材，跳过 ${skippedLocally} 条重复内容`
    onNotice(message)
    return { status: 'empty', savedCount: 0, skippedCount: skippedLocally, message }
  }
  let outcome = failed('保存未完成，请保留预览后重试')
  const saved = await offline.runQueueableSave(async (requestId) => {
    try {
      const result = await backend.addItems(groupId, valuesToSave.join('\n'), autoDeduplicate, requestId)
      const lastSave = resolveInsertedMaterialSave(groupId, valuesToSave, result)
      const savedCount = lastSave?.itemIds.length ?? 0
      const skippedCount = skippedLocally + (autoDeduplicate ? valuesToSave.length - savedCount : 0)
      const message = `已保存 ${savedCount} 条素材${skippedCount ? `，跳过 ${skippedCount} 条重复内容` : ''}`
      onSaved(result, lastSave)
      onNotice(message)
      outcome = { status: savedCount ? 'saved' : 'empty', savedCount, skippedCount, message }
    } catch (error) { outcome = failed(errorMessage(error)); throw error }
  }, async (requestId) => {
    try {
      await offline.enqueue({ target: 'material', groupId, rawText: valuesToSave.join('\n'), autoDeduplicate }, valuesToSave.length, duplicateValues, requestId)
      outcome = { status: 'queued', savedCount: 0, skippedCount: skippedLocally, message: `已离线暂存 ${valuesToSave.length} 条素材，联网后自动同步` }
    } catch (error) { outcome = failed(errorMessage(error)); throw error }
  })
  return saved ? outcome : failed(outcome.message)
}