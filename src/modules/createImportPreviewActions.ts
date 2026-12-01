import type { Dispatch, SetStateAction } from 'react'
import { decodeImportText } from '../decodeImportText'
import { loadMaterialImportMatches, materialImportUpdates } from './materialImportMatches'
import { pickBinaryFileFromBrowser } from '../backend'
import {
  buildImportPreviewRows,
  createQuoteImportBudget,
  mergeTaggedText,
  parseQuoteLibraryArchive,
  resolveQuoteImportLimits,
  type ImportIncomingEntry,
  type ImportPreviewRow,
  type ImportPreviewState,
  type ImportTarget,
  type QuoteImportLimits,
} from '../importPreview'
import {
  IMPORT_FILE_ACCEPT,
  importResultMessage,
  importedValuesFromBinary,
  normalizeImportedText,
  parseMaterialLines,
  type AppData,
  type InvalidationMutationResult,
  type MutationResult,
  type QuoteItem,
} from './appSupport'
import type {
  useAppBackend,
  useFileBackend,
  useMaterialBackend,
  useQuoteBackend,
} from './backendHooks'
import { createOfflineEditRequestId } from './offlineEditQueue'
import { runBoundedTasks } from './runBoundedTasks'

type ImportPreviewAppBackend = Pick<ReturnType<typeof useAppBackend>, 'loadAppData'>
type ImportPreviewFileBackend = Pick<ReturnType<typeof useFileBackend>, 'importTextFile'>
type ImportPreviewMaterialBackend = Pick<ReturnType<typeof useMaterialBackend>, 'addItems' | 'updateItem' | 'loadItemsForGroupsPage'>
type ImportPreviewQuoteBackend = Pick<ReturnType<typeof useQuoteBackend>, 'addQuoteItems' | 'loadQuotePage' | 'updateQuote'>

type CreateImportPreviewActionsOptions = {
  backend: {
    app: ImportPreviewAppBackend
    file: ImportPreviewFileBackend
    material: ImportPreviewMaterialBackend
    quote: ImportPreviewQuoteBackend
  }
  config?: {
    updateConcurrency?: number
  }
  navigation: {
    openDocumentImport: () => void
  }
  runtime: {
    applyData: (data: AppData | null | undefined) => unknown
    browserMode: boolean
    runAction: (action: () => Promise<void>) => Promise<boolean>
    setNotice: (message: string) => void
  }
  selection: {
    quoteItemsForGroup: QuoteItem[]
    selectedGroupId: number | null
    selectedQuoteGroupId: number | null
  }
  setters: {
    setPreview: Dispatch<SetStateAction<ImportPreviewState | null>>
  }
  state: {
    preview: ImportPreviewState | null
  }
}

const DEFAULT_UPDATE_CONCURRENCY = Math.min(
  8,
  Math.max(1, Math.trunc(Number(import.meta.env.VITE_IMPORT_PREVIEW_UPDATE_CONCURRENCY) || 4)),
)
const QUOTE_IMPORT_PAGE_SIZE = 2_000
const QUOTE_IMPORT_WRITE_BATCH_SIZE = 1_000

function updateConcurrency(value: number | undefined) {
  if (!Number.isFinite(value) || Number(value) <= 0) return DEFAULT_UPDATE_CONCURRENCY
  return Math.min(8, Math.max(1, Math.trunc(Number(value))))
}

/** 导入冲突预览必须覆盖完整语录库，不能把首屏 AppData 缓存当作全量数据。 */
export async function loadQuoteImportEntries(
  loadQuotePage: ImportPreviewQuoteBackend['loadQuotePage'],
  groupId: number,
  limitOverrides: Partial<QuoteImportLimits> = {},
) {
  const budget = createQuoteImportBudget(limitOverrides)
  const entries: QuoteItem[] = []
  const seenIds = new Set<number>()
  const seenCursors = new Set<string>()
  let cursor: string | undefined
  let offset = 0

  while (true) {
    const page = await loadQuotePage({
      groupId,
      searchTerm: '',
      statusFilter: 'all',
      tagFilter: '',
      sortMode: 'created_desc',
      limit: QUOTE_IMPORT_PAGE_SIZE,
      offset,
      ...(cursor ? { cursor } : {}),
    })
    if (
      !Array.isArray(page?.items)
      || !Number.isSafeInteger(page.total)
      || page.total < 0
      || typeof page.hasMore !== 'boolean'
    ) {
      throw new Error('语录导入预览读取失败')
    }
    if (page.total > budget.limits.maxEntries || entries.length + page.items.length > budget.limits.maxEntries) {
      throw new Error(`语录导入条目超过上限 ${budget.limits.maxEntries}`)
    }
    for (const item of page.items) {
      if (
        !Number.isSafeInteger(item.id)
        || item.id <= 0
        || !Number.isSafeInteger(item.revision)
        || item.revision <= 0
        || item.groupId !== groupId
        || typeof item.value !== 'string'
        || typeof item.enabled !== 'boolean'
        || !Number.isFinite(item.weight)
        || typeof item.pinned !== 'boolean'
        || (item.tags !== undefined && (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== 'string')))
        || seenIds.has(item.id)
      ) {
        throw new Error('语录导入预览分页响应无效')
      }
      budget.addEntry(item.value, item.tags ?? [], `语录 ${item.id}`)
      seenIds.add(item.id)
      entries.push(item)
    }
    if (!page.hasMore) return entries
    if (!page.items.length) throw new Error('语录导入预览分页未前进')
    offset += page.items.length
    const nextCursor = typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : undefined
    if (nextCursor && seenCursors.has(nextCursor)) throw new Error('语录导入预览分页游标重复')
    if (nextCursor) seenCursors.add(nextCursor)
    cursor = nextCursor
  }
}

/** 编排轻量文本导入的文件读取、差异预览与并发更新。 */
export function createImportPreviewActions({
  backend,
  config,
  runtime,
  selection,
  setters,
  state,
}: CreateImportPreviewActionsOptions) {
  const concurrency = updateConcurrency(config?.updateConcurrency)
  const quoteImportLimits = resolveQuoteImportLimits()

  async function readImportFile(target: ImportTarget = 'materials') {
    const imported = await pickBinaryFileFromBrowser(
      IMPORT_FILE_ACCEPT,
      target === 'quotes'
        ? { maxBytes: quoteImportLimits.maxTextBytes, label: '语录导入文件' }
        : {},
    )
    if (!imported) {
      if (runtime.browserMode) return null
      const textImport = await backend.file.importTextFile()
      if (!textImport) return null
      const archiveEntries = target === 'quotes'
        ? parseQuoteLibraryArchive(textImport.content, textImport.fileName, quoteImportLimits)
        : null
      return {
        fileName: textImport.fileName,
        values: archiveEntries ?? parseMaterialLines(normalizeImportedText(textImport.content, textImport.fileName)),
      }
    }
    if (target === 'quotes' && !/\.xlsx$/i.test(imported.fileName)) {
      const content = decodeImportText(imported.content)
      const entries = parseQuoteLibraryArchive(content, imported.fileName, quoteImportLimits)
      return { fileName: imported.fileName, values: entries ?? parseMaterialLines(normalizeImportedText(content, imported.fileName)) }
    }
    return { fileName: imported.fileName, values: await importedValuesFromBinary(imported) }
  }

  async function openImportPreview(target: ImportTarget) {
    if (target === 'materials' && selection.selectedGroupId === null) {
      runtime.setNotice('请先选择素材库')
      return
    }
    if (target === 'quotes' && selection.selectedQuoteGroupId === null) {
      runtime.setNotice('请先选择语录库')
      return
    }
    await runtime.runAction(async () => {
      const imported = await readImportFile(target)
      if (!imported) return
      const groupId = target === 'materials' ? selection.selectedGroupId : selection.selectedQuoteGroupId
      if (groupId === null) return
      const existingEntries = target === 'materials'
        ? await loadMaterialImportMatches(backend.material.loadItemsForGroupsPage, groupId, imported.values)
        : (await loadQuoteImportEntries(
            backend.quote.loadQuotePage,
            groupId,
            quoteImportLimits,
          ))
            .map((item) => ({
              id: item.id,
              value: item.value,
              tags: item.tags,
              enabled: item.enabled,
              weight: item.weight,
              pinned: item.pinned,
              revision: item.revision,
            }))
      const rows = buildImportPreviewRows(imported.values, existingEntries)
      if (!rows.length) {
        runtime.setNotice('导入文件中没有可用内容')
        return
      }
      setters.setPreview({
        target,
        fileName: imported.fileName,
        groupId,
        rows,
        strategy: 'skip',
      })
    })
  }

  async function confirmImportPreview() {
    if (!state.preview) return
    const preview = state.preview
    const rowsToInsert = preview.rows
      .filter((row) => preview.strategy === 'keep' || row.status === 'new')
    const values = rowsToInsert.map((row) => row.value)
    const updates = preview.rows.filter((row) =>
      (preview.strategy === 'merge' || preview.strategy === 'replace')
      && row.status === 'existing'
      && row.existingId,
    )
    if (!values.length && !updates.length) {
      runtime.setNotice('没有内容需要导入或更新')
      setters.setPreview(null)
      return
    }

    const materialGroupId = selection.selectedGroupId
    const quoteGroupId = selection.selectedQuoteGroupId
    await runtime.runAction(async () => {
      let result: MutationResult | InvalidationMutationResult | null = null
      let updatedCount = 0
      try {
        if (preview.target === 'materials') {
          if (materialGroupId === null) throw new Error('请先选择素材库')
          if (preview.groupId !== undefined && preview.groupId !== materialGroupId) throw new Error('素材库已切换，请重新导入')
          const changes = materialImportUpdates(updates, preview.strategy === 'merge')
          await runBoundedTasks(changes, concurrency, (item) =>
            backend.material.updateItem(item.id, item.value, item.enabled, item.weight, item.revision))
          updatedCount = changes.length
          const added = values.length
            ? await backend.material.addItems(materialGroupId, values.join('\n'), preview.strategy !== 'keep', createOfflineEditRequestId())
            : null
          runtime.applyData(added?.data ?? await backend.app.loadAppData(materialGroupId))
          runtime.setNotice(importResultMessage(preview, added?.insertedValues?.length ?? added?.insertedIds?.length ?? 0,
            updatedCount, added?.message ?? (updatedCount ? `已更新 ${updatedCount} 条素材` : '没有内容需要更新')))
        } else {
          if (quoteGroupId === null) throw new Error('请先选择语录库')
          if (preview.groupId !== undefined && preview.groupId !== quoteGroupId) throw new Error('语录库已切换，请重新导入')
          const quoteById = new Map(selection.quoteItemsForGroup.map((quote) => [quote.id, quote]))
          // 同一语录按文件顺序合并后只写一次，避免预览版本在多行之间自行冲突。
          const updatesById = new Map<number, ImportPreviewRow[]>()
          for (const row of updates) {
            const id = row.existingId as number
            const rows = updatesById.get(id) ?? []
            rows.push(row)
            updatesById.set(id, rows)
          }
          const changed = (await runBoundedTasks([...updatesById.values()], concurrency, async (rows) => {
            const row = rows[0]
            const quote = row.existingId ? quoteById.get(row.existingId) : null
            const existingValue = quote?.value ?? row.existingValue
            if (!row.existingId || !existingValue) return null
            const existingEnabled = quote?.enabled ?? row.existingEnabled ?? true
            const existingWeight = quote?.weight ?? row.existingWeight ?? 1
            const existingPinned = quote?.pinned ?? row.existingPinned ?? false
            const existingTags = quote?.tags ?? row.existingTags ?? []
            const expectedRevision = quote?.revision ?? row.existingRevision
            let nextValue = existingValue
            let nextEnabled = existingEnabled
            let nextWeight = existingWeight
            let nextPinned = existingPinned
            let nextTags: string[] | undefined
            for (const incoming of rows) {
              nextValue = preview.strategy === 'merge' ? mergeTaggedText(nextValue, incoming.value) : incoming.value
              nextEnabled = incoming.enabled ?? nextEnabled
              nextWeight = incoming.weight ?? nextWeight
              nextPinned = incoming.pinned ?? nextPinned
              if (incoming.tags !== undefined) nextTags = preview.strategy === 'merge'
                ? uniqueStrings([...(nextTags ?? existingTags), ...incoming.tags])
                : incoming.tags
            }
            if (
              nextValue.trim() === existingValue.trim()
              && nextEnabled === existingEnabled
              && nextWeight === existingWeight
              && nextPinned === existingPinned
              && (nextTags === undefined || sameStrings(nextTags, existingTags))
            ) return null
            return backend.quote.updateQuote(
              row.existingId,
              nextValue,
              nextEnabled,
              nextWeight,
              nextPinned,
              materialGroupId,
              expectedRevision,
              createOfflineEditRequestId(),
              nextTags,
            )
          })).filter((value) => value !== null)
          updatedCount += changed.length
          if (changed.length) result = changed[changed.length - 1]

          let insertedCount = 0
          const quoteRows = rowsToInsert.map((row): ImportIncomingEntry & { enabled: boolean; weight: number; pinned: boolean } => ({
            value: row.value,
            ...(row.tags === undefined ? {} : { tags: row.tags }),
            enabled: row.enabled ?? true,
            weight: row.weight ?? 1,
            pinned: row.pinned ?? false,
          }))
          // 单批保持在共享命令数组上限以内，也避免大归档一次占满请求体与数据库事务。
          for (let offset = 0; offset < quoteRows.length; offset += QUOTE_IMPORT_WRITE_BATCH_SIZE) {
            const batch = quoteRows.slice(offset, offset + QUOTE_IMPORT_WRITE_BATCH_SIZE)
            result = await backend.quote.addQuoteItems(
              quoteGroupId,
              batch,
              preview.strategy !== 'keep',
              materialGroupId,
              createOfflineEditRequestId(),
            )
            insertedCount += Array.isArray(result.insertedValues) ? result.insertedValues.length : batch.length
          }
          if (!result) {
            result = {
              message: '没有内容需要更新',
              data: await backend.app.loadAppData(materialGroupId),
            }
          }
          // 多条更新并发返回的 AppData 快照没有完成顺序保证；更新场景统一回源读取最终状态。
          const latestData = updates.length
            ? await backend.app.loadAppData(materialGroupId)
            : result.data ?? await backend.app.loadAppData(materialGroupId)
          runtime.applyData(latestData)
          const fallbackMessage = quoteRows.length > QUOTE_IMPORT_WRITE_BATCH_SIZE
            ? `已新增 ${insertedCount} 条语录`
            : result.message
          runtime.setNotice(importResultMessage(preview, insertedCount, updatedCount, fallbackMessage))
        }
      } catch (error) {
        // 部分请求可能已经落库；关闭带旧 revision 的预览，并尽力恢复服务器最终状态。
        try {
          runtime.applyData(await backend.app.loadAppData(materialGroupId))
        } catch {
          // 保留原始写入错误给 runAction 展示，后续常规资源刷新仍会再次回源。
        }
        setters.setPreview(null)
        throw error
      }
      setters.setPreview(null)
    })
  }

  function closeImportPreview() {
    setters.setPreview(null)
  }

  function changeImportPreviewStrategy(strategy: ImportPreviewState['strategy']) {
    setters.setPreview((current) => current ? { ...current, strategy } : current)
  }

  function importText() {
    return openImportPreview('materials')
  }

  return {
    actions: {
      changeImportPreviewStrategy,
      closeImportPreview,
      confirmImportPreview,
      importText,
      openImportPreview,
      readImportFile,
    },
  }
}

function uniqueStrings(values: string[]) {
  return [...new Set(values)]
}

function sameStrings(left: string[], right: string[]) {
  if (left.length !== right.length) return false
  const rightValues = new Set(right)
  return left.every((value) => rightValues.has(value))
}
