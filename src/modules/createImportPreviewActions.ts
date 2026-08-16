import type { Dispatch, SetStateAction } from 'react'
import { pickBinaryFileFromBrowser } from '../backend'
import {
  buildImportPreviewRows,
  mergeTaggedText,
  type ImportPreviewState,
  type ImportTarget,
} from '../importPreview'
import {
  IMPORT_FILE_ACCEPT,
  importResultMessage,
  importedValuesFromBinary,
  normalizeImportedText,
  parseMaterialLines,
  type AppData,
  type InvalidationMutationResult,
  type MaterialItem,
  type MutationResult,
  type QuoteItem,
} from './appSupport'
import type {
  useAppBackend,
  useFileBackend,
  useMaterialBackend,
  useQuoteBackend,
} from './backendHooks'
import { runBoundedTasks } from './runBoundedTasks'

type ImportPreviewAppBackend = Pick<ReturnType<typeof useAppBackend>, 'loadAppData'>
type ImportPreviewFileBackend = Pick<ReturnType<typeof useFileBackend>, 'importTextFile'>
type ImportPreviewMaterialBackend = Pick<ReturnType<typeof useMaterialBackend>, 'addItems' | 'updateItem'>
type ImportPreviewQuoteBackend = Pick<ReturnType<typeof useQuoteBackend>, 'addQuotes' | 'updateQuote'>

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
    currentItems: MaterialItem[]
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

function updateConcurrency(value: number | undefined) {
  if (!Number.isFinite(value) || Number(value) <= 0) return DEFAULT_UPDATE_CONCURRENCY
  return Math.min(8, Math.max(1, Math.trunc(Number(value))))
}

/** 编排轻量文本导入的文件读取、差异预览与并发更新。 */
export function createImportPreviewActions({
  backend,
  config,
  navigation,
  runtime,
  selection,
  setters,
  state,
}: CreateImportPreviewActionsOptions) {
  const concurrency = updateConcurrency(config?.updateConcurrency)

  async function readImportFile() {
    const imported = await pickBinaryFileFromBrowser(IMPORT_FILE_ACCEPT)
    if (!imported) {
      if (runtime.browserMode) return null
      const textImport = await backend.file.importTextFile()
      if (!textImport) return null
      return {
        fileName: textImport.fileName,
        values: parseMaterialLines(normalizeImportedText(textImport.content, textImport.fileName)),
      }
    }
    return {
      fileName: imported.fileName,
      values: await importedValuesFromBinary(imported),
    }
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
      const imported = await readImportFile()
      if (!imported) return
      const existingEntries = target === 'materials'
        ? selection.currentItems
            .filter((item) => item.itemType === 'text')
            .map((item) => ({ id: item.id, value: item.value }))
        : selection.quoteItemsForGroup.map((item) => ({ id: item.id, value: item.value }))
      const rows = buildImportPreviewRows(imported.values, existingEntries)
      if (!rows.length) {
        runtime.setNotice('导入文件中没有可用内容')
        return
      }
      setters.setPreview({
        target,
        fileName: imported.fileName,
        rows,
        strategy: 'skip',
      })
    })
  }

  async function confirmImportPreview() {
    if (!state.preview) return
    const preview = state.preview
    const values = preview.rows
      .filter((row) => preview.strategy === 'keep' || row.status === 'new')
      .map((row) => row.value)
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
      if (preview.target === 'materials') {
        if (materialGroupId === null) throw new Error('请先选择素材库')
        const itemById = new Map(selection.currentItems.map((item) => [item.id, item]))
        const changed = (await runBoundedTasks(updates, concurrency, async (row) => {
          const item = row.existingId ? itemById.get(row.existingId) : null
          if (!item) return null
          const nextValue = preview.strategy === 'merge' ? mergeTaggedText(item.value, row.value) : row.value
          const nextEnabled = row.enabled ?? item.enabled
          const nextWeight = row.weight ?? item.weight
          if (
            nextValue.trim() === item.value.trim()
            && nextEnabled === item.enabled
            && nextWeight === item.weight
          ) return null
          return backend.material.updateItem(item.id, nextValue, nextEnabled, nextWeight)
        })).filter((value) => value !== null)
        updatedCount += changed.length
        if (changed.length) result = changed[changed.length - 1]
        if (values.length) {
          result = await backend.material.addItems(
            materialGroupId,
            values.join('\n'),
            preview.strategy !== 'keep',
          )
        }
        if (!result) {
          result = {
            message: '没有内容需要更新',
            data: await backend.app.loadAppData(materialGroupId),
          }
        }
        runtime.applyData(result.data)
        runtime.setNotice(importResultMessage(preview, values.length, updatedCount, result.message))
      } else {
        if (quoteGroupId === null) throw new Error('请先选择语录库')
        const quoteById = new Map(selection.quoteItemsForGroup.map((quote) => [quote.id, quote]))
        const changed = (await runBoundedTasks(updates, concurrency, async (row) => {
          const quote = row.existingId ? quoteById.get(row.existingId) : null
          if (!quote) return null
          const nextValue = preview.strategy === 'merge' ? mergeTaggedText(quote.value, row.value) : row.value
          const nextEnabled = row.enabled ?? quote.enabled
          const nextWeight = row.weight ?? quote.weight
          if (
            nextValue.trim() === quote.value.trim()
            && nextEnabled === quote.enabled
            && nextWeight === quote.weight
          ) return null
          return backend.quote.updateQuote(
            quote.id,
            nextValue,
            nextEnabled,
            nextWeight,
            quote.pinned,
            materialGroupId,
          )
        })).filter((value) => value !== null)
        updatedCount += changed.length
        if (changed.length) result = changed[changed.length - 1]
        if (values.length) {
          result = await backend.quote.addQuotes(
            quoteGroupId,
            values.join('\n'),
            preview.strategy !== 'keep',
            materialGroupId,
          )
        }
        if (!result) {
          result = {
            message: '没有内容需要更新',
            data: await backend.app.loadAppData(materialGroupId),
          }
        }
        runtime.applyData(result.data)
        runtime.setNotice(importResultMessage(preview, values.length, updatedCount, result.message))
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
    navigation.openDocumentImport()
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
