import type { Dispatch, SetStateAction } from 'react'
import { MAX_IMAGE_UPLOADS_PER_REQUEST } from '../../shared/commandSchemaUtils.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { sniffImageMimeType } from '../../shared/imageMime.mjs'
import { BackendResponseError } from '../backend'
import { complexDraftBatches, materialImagePayloads, randomId, type ComplexMaterialPayload, type MutationResult } from './appSupport'
import type { useMaterialBackend } from './backendHooks'
import { offlineQueueScope } from './offlineQueueScope'
import type { TemporaryMaterial } from './simpleGeneration'

type SaveBatch = { items: TemporaryMaterial[]; requestId: string; entries?: ComplexMaterialPayload[] }
type SaveBackend = Pick<ReturnType<typeof useMaterialBackend>, 'addComplexItems'>
type SaveCallbacks = {
  onProgress?: (processed: number, total: number) => void
  onSaved?: (result: MutationResult) => void | Promise<void>
}

export type TemporaryMaterialSaveAttempt = {
  groupId: number
  autoDeduplicate: boolean
  scope: string
  totalCount: number
  batches: SaveBatch[]
  completedBatches: number
  processedCount: number
  savedCount: number
  skippedCount: number
  refreshFailed: boolean
  busy: boolean
  hasRequested: boolean
  canReset: boolean
  maxRequestBytes: number
}

export type TemporaryMaterialLibraryCreation = {
  requestId: string
  scope: string
  name: string
  categoryId: number | null
  parentGroupId: number | null
  contentMode?: 'direct' | 'modules' | 'mixed'
  items: TemporaryMaterial[]
  autoDeduplicate: boolean
  hasRequested: boolean
  canReset: boolean
}
export type TemporaryMaterialSaveSession = { targetPath: string; targetName?: string } & (
  | { attempt: TemporaryMaterialSaveAttempt; creation?: never }
  | { attempt: null; creation: TemporaryMaterialLibraryCreation }
)
/** 保存位置的未确认请求与素材写入分开保留，关闭来源弹窗后仍可沿用原编号确认。 */
export type TemporaryMaterialPositionCreation = {
  requestId: string; scope: string; kind: 'category' | 'parent'; name: string; categoryId: number | null
  parentGroupId: number | null; contentMode: 'direct' | 'modules' | 'mixed'; path: string; targetName: string; hasRequested: boolean; canReset: boolean
}
export type TemporaryMaterialSaveState = {
  session: TemporaryMaterialSaveSession | null
  onChange: Dispatch<SetStateAction<TemporaryMaterialSaveSession | null>>
  positionCreation: TemporaryMaterialPositionCreation | null
  onPositionCreationChange: Dispatch<SetStateAction<TemporaryMaterialPositionCreation | null>>
}

/** 只有服务端明确拒绝首次写入，才能释放原请求并重新选择位置。 */
export function temporaryMaterialRequestRejected(error: unknown) {
  return error instanceof BackendResponseError && [400, 403, 404, 413, 422].includes(error.status)
}

/** 新建目标前先检查输入，避免同步校验失败后留下无法恢复的空库。 */
export function validateTemporaryMaterialSaveItems(items: TemporaryMaterial[]) {
  if (!items.length) throw new Error('没有可保存的临时素材')
  for (const item of items) {
    if (!item.value.trim() && !item.images.length) throw new Error('素材内容不能为空')
    if (item.images.length > MAX_IMAGE_UPLOADS_PER_REQUEST) throw new Error(`单条素材直接保存最多支持 ${MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请减少图片后重试`)
  }
}

/** 输入快照与请求编号一起保留；即使响应丢失，重试仍是同一次保存。 */
export function createTemporaryMaterialSaveAttempt(items: TemporaryMaterial[], groupId: number, autoDeduplicate = false, options: { maxRequestBytes?: number } = {}): TemporaryMaterialSaveAttempt {
  if (!Number.isSafeInteger(groupId) || groupId <= 0) throw new Error('请选择有效的素材库')
  validateTemporaryMaterialSaveItems(items)
  // 默认预留服务端 JSON 请求余量；调用方可按部署容量覆盖预算。
  const maxRequestBytes = options.maxRequestBytes ?? 24 * 1024 * 1024
  if (!Number.isSafeInteger(maxRequestBytes) || maxRequestBytes <= 1024) throw new Error('保存请求容量配置无效')
  const snapshots = items.map((item) => ({ ...item, images: [...item.images], text: item.value }))
  const batches: SaveBatch[] = []
  for (const drafts of complexDraftBatches(snapshots)) {
    let batch: TemporaryMaterial[] = []
    let images = 0
    for (const item of drafts) {
      if (batch.length && images + item.images.length > MAX_IMAGE_UPLOADS_PER_REQUEST) {
        batches.push({ items: batch, requestId: randomId() }); batch = []; images = 0
      }
      batch.push(item); images += item.images.length
    }
    if (batch.length) batches.push({ items: batch, requestId: randomId() })
  }
  return { groupId, autoDeduplicate, scope: offlineQueueScope(), totalCount: items.length, batches, completedBatches: 0,
    processedCount: 0, savedCount: 0, skippedCount: 0, refreshFailed: false, busy: false, hasRequested: false, canReset: true, maxRequestBytes }
}

async function prepareBatch(attempt: TemporaryMaterialSaveAttempt, batch: SaveBatch, batchIndex: number) {
  const entries: ComplexMaterialPayload[] = []
  for (const [index, item] of batch.items.entries()) {
    // 文件选择器的 MIME 不代表真实内容；共享服务端签名检查，坏图片也必须在落库前发现。
    for (const file of item.images) {
      const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
      if (sniffImageMimeType(header) !== file.type) throw new Error(`图片内容与格式不一致：${file.name}`)
    }
    entries.push({ clientId: `${batch.requestId}:${index}`, title: item.title, text: item.value, images: await materialImagePayloads(item.images) })
  }
  // 与真实传输共用 schema，长文件名等错误在任何写入前暴露，保留草稿可修改。
  const normalized = validateCommandPayload('add_complex_items', {
    groupId: attempt.groupId, entries, autoDeduplicate: attempt.autoDeduplicate, requestId: batch.requestId,
  }).entries
  // 缩略图和 JSON 转义也占请求容量，按实际编码字节拆分，绝不拆散单条素材。
  const encoder = new TextEncoder()
  const prepared: SaveBatch[] = []
  let current: SaveBatch = { items: [], entries: [], requestId: batch.requestId }
  let bytes = 1024
  for (const [index, entry] of normalized.entries()) {
    const entryBytes = encoder.encode(JSON.stringify(entry)).byteLength + 1
    if (entryBytes + 1024 > attempt.maxRequestBytes) throw new Error('单条素材超过直接保存的请求容量，请减少图片或文本后重试')
    if (bytes + entryBytes > attempt.maxRequestBytes) {
      prepared.push(current); current = { items: [], entries: [], requestId: randomId() }; bytes = 1024
    }
    current.items.push(batch.items[index]); current.entries!.push(entry); bytes += entryBytes
  }
  prepared.push(current)
  attempt.batches.splice(batchIndex, 1, ...prepared)
}

function confirmedCounts(result: MutationResult, entries: ComplexMaterialPayload[], autoDeduplicate: boolean) {
  const expected = new Set(entries.map((entry) => entry.clientId))
  const outcomes = result.outcomes
  const ids = result.insertedIds
  const values = result.insertedValues
  const invalid = () => new Error('保存回执不完整，请重试确认结果；本次请求不会重复新增')
  if (!Array.isArray(outcomes) || outcomes.length !== entries.length || !Array.isArray(ids) || !Array.isArray(values)
    || ids.length !== values.length || new Set(ids).size !== ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)
    || values.some((value) => typeof value !== 'string')) throw invalid()
  const savedIds = new Set<number>()
  let skippedCount = 0
  for (const outcome of outcomes) {
    if (!expected.delete(outcome.clientId) || !Number.isSafeInteger(outcome.itemId) || outcome.itemId <= 0) throw invalid()
    if (outcome.status === 'saved') {
      if (savedIds.has(outcome.itemId)) throw invalid()
      savedIds.add(outcome.itemId)
    } else if (outcome.status === 'duplicate' && autoDeduplicate) skippedCount += 1
    else throw invalid()
  }
  if (expected.size || savedIds.size !== ids.length || ids.some((id) => !savedIds.has(id))) throw invalid()
  return { savedCount: savedIds.size, skippedCount }
}

/** 逐批同步落库，以服务端回执确认进度；已确认批次不会因界面刷新失败而重写。 */
export async function saveTemporaryMaterialAttempt(attempt: TemporaryMaterialSaveAttempt, backend: SaveBackend, callbacks: SaveCallbacks = {}) {
  if (attempt.busy) throw new Error('正在保存，请稍候')
  const checkScope = () => { if (attempt.scope !== offlineQueueScope()) throw new Error('工作区已更换，请在原工作区确认保存结果') }
  const progress = () => { try { callbacks.onProgress?.(attempt.processedCount, attempt.totalCount) } catch { /* 反馈失败不影响写入回执。 */ } }
  checkScope()
  attempt.busy = true
  try {
    progress()
    // 临时池已有总容量上限；仅编码一次并预检全部批次，避免后段坏数据把已落库会话锁死。
    for (let index = attempt.completedBatches; index < attempt.batches.length; index += 1) {
      checkScope()
      const batch = attempt.batches[index]
      if (!batch.entries) await prepareBatch(attempt, batch, index)
    }
    while (attempt.completedBatches < attempt.batches.length) {
      checkScope()
      const batch = attempt.batches[attempt.completedBatches]
      const entries = batch.entries!
      const firstRequest = !attempt.hasRequested
      attempt.hasRequested = true; attempt.canReset = false
      let result: MutationResult
      try {
        result = await backend.addComplexItems(attempt.groupId, entries, attempt.autoDeduplicate, batch.requestId)
      } catch (error) {
        // 只有首次请求明确未受理才能更换目标；丢失响应后再收到 4xx 仍可能已经写入。
        attempt.canReset = firstRequest && attempt.completedBatches === 0
          && temporaryMaterialRequestRejected(error)
        throw error
      }
      const counts = confirmedCounts(result, entries, attempt.autoDeduplicate)
      attempt.savedCount += counts.savedCount; attempt.skippedCount += counts.skippedCount
      attempt.processedCount += batch.items.length; attempt.completedBatches += 1
      // 已确认批次释放图片编码，失败批次继续保留原始 payload 供幂等重试。
      delete batch.entries
      checkScope()
      try { await callbacks.onSaved?.(result) } catch { attempt.refreshFailed = true }
      progress()
    }
    return { savedCount: attempt.savedCount, skippedCount: attempt.skippedCount, refreshFailed: attempt.refreshFailed }
  } finally { attempt.busy = false }
}