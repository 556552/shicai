import { errorMessage, type LastSave, type MaterialItem, type MutationResult } from './appSupport'
import type { useMaterialBackend } from './backendHooks'
import type { useOfflineEditQueue } from './useOfflineEditQueue'
import { resolveInsertedMaterialSave, uniqueLinesForSave, type MaterialTextSaveResult } from './materialSaveResult'
import { createOfflineEditRequestId } from './offlineEditQueue'
import { offlineQueueScope } from './offlineQueueScope'

export type MaterialTextWriteAttempt = {
  scope: string
  groupId: number
  autoDeduplicate: boolean
  sourceText: string
  rawText: string
  requestId: string
  valuesToSave: string[]
  duplicateValues: string[]
  skippedLocally: number
}

type MaterialTextWriteOptions = {
  autoDeduplicate: boolean
  library: { currentItems: MaterialItem[]; itemInventoryComplete?: boolean }
  backend: Pick<ReturnType<typeof useMaterialBackend>, 'addItems'>
  offline: Pick<ReturnType<typeof useOfflineEditQueue>, 'enqueue' | 'runQueueableSave'>
  onSaved: (result: MutationResult, save: LastSave | null) => void
  onNotice: (message: string) => void
  attempt?: { current: MaterialTextWriteAttempt | null }
}

/** 手工与生成素材共用写入；仅实际保存时加载，回执、离线状态与计数口径一致。 */
export async function saveMaterialText(lines: string[], groupId: number, { autoDeduplicate, library, backend, offline, onSaved, onNotice, attempt }: MaterialTextWriteOptions): Promise<MaterialTextSaveResult> {
  const failed = (message: string): MaterialTextSaveResult => ({ status: 'failed', savedCount: 0, skippedCount: 0, message })
  if (!lines.length || lines.some((line) => !line.trim() || /[\r\n\u2028\u2029]/.test(line) || line.includes(String.fromCharCode(0)))) return failed('每条素材必须是非空的单行文本')
  const scope = offlineQueueScope()
  const sourceText = lines.join('\n')
  let request = attempt?.current
  // 未确认的同一次保存沿用原始去重决定与请求 ID；库存刷新不能把重试改成另一批。
  if (!request || request.scope !== scope || request.groupId !== groupId || request.autoDeduplicate !== autoDeduplicate || request.sourceText !== sourceText) {
    const existingValues = library.itemInventoryComplete === false ? null : new Set(library.currentItems.map((item) => item.value))
    const { duplicateValues, valuesToSave } = uniqueLinesForSave(lines, existingValues, autoDeduplicate)
    request = { scope, groupId, autoDeduplicate, sourceText, rawText: valuesToSave.join('\n'), requestId: createOfflineEditRequestId(), valuesToSave, duplicateValues, skippedLocally: lines.length - valuesToSave.length }
    if (attempt) attempt.current = request
  }
  const { valuesToSave, duplicateValues, skippedLocally, rawText, requestId } = request
  function notify(outcome: MaterialTextSaveResult) {
    try { onNotice(outcome.message) }
    catch { outcome.message += '；反馈显示未完成，请刷新查看' }
    return outcome
  }
  if (!valuesToSave.length) {
    if (attempt) attempt.current = null
    return notify({ status: 'empty', savedCount: 0, skippedCount: skippedLocally, message: `没有新增素材，跳过 ${skippedLocally} 条重复内容` })
  }
  let outcome = failed('保存未完成，请保留预览后重试')
  let confirmed: { result: MutationResult; save: LastSave | null } | null = null
  const saved = await offline.runQueueableSave(async () => {
    try {
      const result = await backend.addItems(groupId, rawText, autoDeduplicate, requestId)
      const ids = result.insertedIds
      const values = result.insertedValues
      // 不能把缺失回执当成零新增，更不能用重复、越界 ID 错算数量或撤回对象。
      if (!Array.isArray(ids) || !Array.isArray(values) || values.length !== ids.length
        || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length
        || ids.length > valuesToSave.length || (!autoDeduplicate && ids.length !== valuesToSave.length)
        || values.some((value) => typeof value !== 'string')) throw new Error('保存回执不完整，请重试确认结果；本次请求不会重复新增')
      const lastSave = resolveInsertedMaterialSave(groupId, valuesToSave, result)
      const savedCount = lastSave?.itemIds.length ?? 0
      const skippedCount = skippedLocally + (autoDeduplicate ? valuesToSave.length - savedCount : 0)
      const message = `已保存 ${savedCount} 条素材${skippedCount ? `，跳过 ${skippedCount} 条重复内容` : ''}`
      confirmed = { result, save: lastSave }
      outcome = { status: savedCount ? 'saved' : 'empty', savedCount, skippedCount, message }
    } catch (error) { outcome = failed(errorMessage(error)); throw error }
  }, async () => {
    try {
      await offline.enqueue({ target: 'material', groupId, rawText, autoDeduplicate }, valuesToSave.length, duplicateValues, requestId)
      outcome = { status: 'queued', savedCount: 0, skippedCount: skippedLocally, message: `已离线暂存 ${valuesToSave.length} 条素材，联网后自动同步` }
    } catch (error) { outcome = failed(errorMessage(error)); throw error }
  }, requestId)
  if (!saved) return failed(outcome.message)
  if (attempt) attempt.current = null
  // 已提交后的界面反馈失败不再进入网络失败/离线分支，也不再允许作为失败批次重复写入。
  if (confirmed) {
    const { result, save } = confirmed
    try { onSaved(result, save) }
    catch { outcome.message += '；素材列表刷新未完成，请刷新查看' }
  }
  return notify(outcome)
}