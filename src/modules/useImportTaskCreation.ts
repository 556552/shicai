import { useRef, type Dispatch, type SetStateAction } from 'react'
import type { DocumentSaveResult } from '../documentImport'
import { createDocumentOcrJobPlan } from '../documentOcr'
import {
  MAX_COMPLEX_BATCH_BYTES,
  MAX_COMPLEX_MATERIAL_ITEMS,
  complexDraftBatches,
  enrichImportItemsWithWorker,
  errorMessage,
  estimateComplexDrafts,
  importClientItemId,
  importSourceName,
  importStorageWarning,
  randomId,
  type ComplexSaveDraft,
  type UploadProgress,
} from './appSupport'
import type { useImportBackend } from './backendHooks'
import { stageImportBatchAssets } from './importAssetStaging'
import { upsertImportSession } from './importTaskSupport'
import type { ImportTaskSession } from './importTypes'
import { offlineQueueScope } from './offlineQueueScope'

const IMPORT_ASSET_STAGE_CONCURRENCY = Math.min(6, Math.max(1, Math.trunc(Number(import.meta.env.VITE_IMPORT_ASSET_STAGE_CONCURRENCY) || 3)))

type MutableValue<T> = { current: T }
type ImportTaskCreationBackend = Pick<ReturnType<typeof useImportBackend>,
  | 'checkImportCapacity'
  | 'createImportSession'
  | 'enqueueImportSession'
  | 'stageImportItemAssetBinary'
  | 'stageImportItemAssetsBinary'
  | 'updateImportSession'
  | 'upsertImportItems'
>

type UseImportTaskCreationOptions = {
  backend: ImportTaskCreationBackend
  cancelRequestedRef: MutableValue<boolean>
  currentSessionRef: MutableValue<ImportTaskSession | null>
  refreshSessions: () => Promise<void>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  setSessions: Dispatch<SetStateAction<ImportTaskSession[]>>
  setUploadProgress: Dispatch<SetStateAction<UploadProgress | null>>
}

/** 创建导入任务并完成素材暂存、检查点更新与后台入队。 */
export function useImportTaskCreation({
  backend,
  cancelRequestedRef,
  currentSessionRef,
  refreshSessions,
  runAction,
  setNotice,
  setSessions,
  setUploadProgress,
}: UseImportTaskCreationOptions) {
  const pendingEnqueue = useRef<{ scope: string; groupId: number; drafts: ComplexSaveDraft[]; session: ImportTaskSession } | null>(null)

  async function enqueuePreparedImport(session: ImportTaskSession, drafts: ComplexSaveDraft[], groupId: number) {
    const attempt = { scope: offlineQueueScope(), groupId, drafts: [...drafts], session }
    // 入队请求可能已成功但回执丢失；重试只确认这个任务，不能另建一次导入。
    pendingEnqueue.current = attempt
    const queuedSession = await backend.enqueueImportSession(session.id)
    if (attempt.scope !== offlineQueueScope()) throw new Error('工作区已更换，请在原工作区检查导入任务')
    if (pendingEnqueue.current === attempt) pendingEnqueue.current = null
    currentSessionRef.current = queuedSession
    setSessions((current) => upsertImportSession(current, queuedSession))
  }

  async function createImportTaskForDrafts(drafts: ComplexSaveDraft[], activeGroupId: number) {
    const sessionKey = `import-${randomId()}`
    const sourceFileName = importSourceName(drafts)
    const estimated = estimateComplexDrafts(drafts)
    const hasPerItemTarget = drafts.some((draft) => draft.targetGroupId && draft.targetGroupId !== activeGroupId)
    const ocrJobPlan = createDocumentOcrJobPlan(
      drafts.map((draft, index) => ({
        clientItemId: importClientItemId(index),
        text: draft.text,
        images: draft.images,
        pageNumber: draft.pageNumber,
        sourceMeta: draft.sourceMeta,
      })),
      undefined,
      { jobId: `${sessionKey}-ocr` },
    )
    const session = await backend.createImportSession({
      sessionKey,
      targetGroupId: activeGroupId,
      status: 'preparing',
      sourceType: drafts.some((draft) => draft.images.length) ? 'document-media' : 'document-text',
      sourceFileName,
      sourceFileSize: estimated.imageBytes,
      config: {
        version: 1,
        maxItems: MAX_COMPLEX_MATERIAL_ITEMS,
        maxBatchBytes: MAX_COMPLEX_BATCH_BYTES,
        source: 'complex_material_save',
        ocr: ocrJobPlan,
      },
      targetPolicy: { mode: hasPerItemTarget ? 'per_item' : 'single', fallbackGroupId: activeGroupId },
      totalCount: drafts.length,
      estimatedBytes: estimated.requestBytes,
      checkpoint: {
        savedCount: 0,
        batchIndex: 0,
        ocr: {
          jobId: ocrJobPlan.jobId,
          totalTasks: ocrJobPlan.totalTasks,
          reviewTasks: ocrJobPlan.reviewTasks,
          retryableTasks: ocrJobPlan.retryableTasks,
        },
      },
    })
    const items = drafts.map((draft, index) => ({
      clientItemId: importClientItemId(index),
      targetGroupId: draft.targetGroupId ?? activeGroupId,
      status: draft.images.length ? 'compressed' : 'draft',
      itemType: draft.images.length ? (draft.text.trim() ? 'mixed' : 'image') : 'text',
      title: draft.title,
      text: draft.text,
      textPreview: draft.text.slice(0, 1200),
      tags: draft.tags ?? [],
      sourceMeta: {
        ...(draft.sourceMeta ?? {}),
        sourceLabel: draft.sourceLabel ?? sourceFileName,
        pageNumber: draft.pageNumber ?? null,
        imageCount: draft.images.length,
        targetGroupId: draft.targetGroupId ?? activeGroupId,
      },
      originalSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      compressedSize: draft.images.reduce((sum, file) => sum + file.size, 0),
      sortOrder: index,
      sourceArtifact: draft.sourceArtifact,
    }))
    await backend.upsertImportItems(session.id, await enrichImportItemsWithWorker(drafts, items))
    currentSessionRef.current = session
    setSessions((current) => upsertImportSession(current, session))
    return {
      session,
      clientItemIds: items.map((item) => item.clientItemId),
    }
  }

  async function safeUpdateImportSession(
    session: ImportTaskSession | null,
    payload: Partial<Pick<ImportTaskSession, 'status' | 'preparedCount' | 'uploadedCount' | 'savedCount' | 'skippedCount' | 'failedCount' | 'checkpoint' | 'errorMessage'>>,
  ) {
    if (!session) return
    try {
      const updated = await backend.updateImportSession(session.id, payload)
      currentSessionRef.current = updated
      setSessions((current) => upsertImportSession(current, updated))
    } catch {
      // 导入任务记录失败不能阻断素材保存。
    }
  }

  async function saveComplexDraftEntries(
    drafts: ComplexSaveDraft[],
    activeGroupId: number,
    successMessage?: string,
  ): Promise<DocumentSaveResult> {
    if (!drafts.length) return { ok: false, savedCount: 0 }
    if (drafts.length > MAX_COMPLEX_MATERIAL_ITEMS) {
      setNotice(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
      return { ok: false, savedCount: 0, failedMessage: `一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材` }
    }
    const pending = pendingEnqueue.current
    if (pending && pending.scope === offlineQueueScope() && pending.groupId === activeGroupId
      && pending.drafts.length === drafts.length && drafts.every((draft, index) => draft === pending.drafts[index])) {
      const ok = await runAction(async () => {
        await enqueuePreparedImport(pending.session, drafts, activeGroupId)
        setNotice(successMessage ?? `已确认 ${drafts.length} 条素材的后台导入任务`)
        setUploadProgress(null)
      })
      void refreshSessions()
      return { ok, savedCount: 0, ...(ok ? { queuedCount: drafts.length } : { failedMessage: '导入入队尚未确认，草稿已保留，可以重试' }) }
    }
    const storageWarning = await importStorageWarning(drafts, backend.checkImportCapacity)
    if (storageWarning) {
      setNotice(storageWarning)
      return { ok: false, savedCount: 0, failedMessage: storageWarning }
    }
    const savedCount = 0
    let queuedCount = 0
    let failedMessage = ''
    let cancelled = false
    const skippedCount = 0
    let queued = false
    let importTask: Awaited<ReturnType<typeof createImportTaskForDrafts>> | null = null
    cancelRequestedRef.current = false
    await runAction(async () => {
      let uploadedImages = 0
      let processedItems = 0
      const totalImages = drafts.reduce((sum, draft) => sum + draft.images.length, 0)
      const totalSteps = drafts.length + totalImages
      const batches = complexDraftBatches(drafts)
      try {
        importTask = await createImportTaskForDrafts(drafts, activeGroupId)
        await safeUpdateImportSession(importTask.session, {
          status: 'preparing',
          preparedCount: drafts.length,
          checkpoint: { batchIndex: 0, savedCount: 0 },
        })
      } catch (error) {
        failedMessage = `导入任务创建失败：${errorMessage(error)}`
        setNotice(failedMessage)
        return
      }
      try {
        let batchStartIndex = 0
        for (const [batchIndex, batch] of batches.entries()) {
          if (cancelRequestedRef.current) {
            cancelled = true
            break
          }
          const batchClientIds = importTask?.clientItemIds.slice(batchStartIndex, batchStartIndex + batch.length) ?? []
          if (importTask && batchClientIds.length) {
            uploadedImages = await stageImportBatchAssets({
              sessionId: importTask.session.id,
              groups: batch.map((draft, index) => ({ clientItemId: batchClientIds[index], files: draft.images })),
              concurrency: IMPORT_ASSET_STAGE_CONCURRENCY,
              isCancelled: () => cancelRequestedRef.current,
              onProgress: setUploadProgress,
              progress: { batchIndex, batchTotal: batches.length, processedItems, uploadedImages, totalSteps },
              stageAsset: backend.stageImportItemAssetBinary,
              stageBatch: backend.stageImportItemAssetsBinary,
            })
          }
          if (cancelRequestedRef.current) cancelled = true
          if (!cancelled) {
            processedItems += batch.length
            setUploadProgress({
              done: Math.min(totalSteps, processedItems + uploadedImages), total: totalSteps,
              label: `第 ${batchIndex + 1}/${batches.length} 批`,
              phase: `正在准备第 ${batchIndex + 1}/${batches.length} 批`, cancelable: true,
            })
          }
          if (cancelled || !batchClientIds.length || !importTask) break
          setUploadProgress({
            done: Math.min(totalSteps, processedItems + uploadedImages),
            total: totalSteps,
            label: `第 ${batchIndex + 1}/${batches.length} 批，${batch.length} 条`,
            phase: '正在写入后台队列',
            cancelable: true,
          })
          await safeUpdateImportSession(importTask.session, {
            status: 'preparing',
            uploadedCount: processedItems,
            checkpoint: { batchIndex: batchIndex + 1, stagedCount: processedItems },
          })
          batchStartIndex += batch.length
        }
        if (cancelled) {
          await safeUpdateImportSession(importTask?.session ?? null, {
            status: 'cancelled',
            savedCount,
            skippedCount,
            checkpoint: { savedCount, skippedCount },
          })
          setNotice(`已取消暂存，已处理 ${processedItems} 条，剩余 ${drafts.length - processedItems} 条保留在当前列表`)
          return
        }
        if (!importTask) return
        await enqueuePreparedImport(importTask.session, drafts, activeGroupId)
        queued = true
        queuedCount = drafts.length
        setNotice(successMessage ?? `已暂存 ${drafts.length} 条素材并提交后台导入队列`)
        setUploadProgress(null)
      } catch (error) {
        failedMessage = `导入暂存失败：${errorMessage(error)}`
        await safeUpdateImportSession(importTask?.session ?? null, {
          status: 'failed',
          uploadedCount: processedItems,
          checkpoint: { stagedCount: processedItems, uploadedImages },
          errorMessage: failedMessage,
        })
        setUploadProgress(null)
        setNotice(`${failedMessage}，未保存项仍保留在当前列表`)
      }
    })
    void refreshSessions()
    if (failedMessage) return { ok: false, savedCount, failedMessage }
    return { ok: queued && !cancelled, savedCount, queuedCount: queuedCount || undefined, cancelled }
  }

  return { saveComplexDraftEntries }
}
