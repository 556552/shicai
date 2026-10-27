import type { Dispatch, SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import {
  dateStamp,
  errorMessage,
  formatQuoteSaveNotice,
  parseMaterialLines,
  type AppData,
  type ConfirmAction,
  type QuoteClickResult,
  type QuoteExportFormat,
  type QuoteGroup,
  type QuoteItem,
} from './appSupport'
import type { useFileBackend, useQuoteBackend } from './backendHooks'
import type { useQuoteWorkspaceState } from './appStateHelpers'
import type { useOfflineEditQueue } from './useOfflineEditQueue'

type QuoteWorkspaceBackend = Pick<ReturnType<typeof useQuoteBackend>,
  | 'addQuotes'
  | 'createQuoteGroup'
  | 'deleteQuote'
  | 'deleteQuoteGroup'
  | 'exportQuoteGroup'
  | 'recordQuoteClick'
  | 'renameQuoteGroup'
  | 'updateQuote'
>

type QuoteWorkspaceOfflineEdits = Pick<ReturnType<typeof useOfflineEditQueue>,
  | 'enqueue'
  | 'queue'
  | 'runMutation'
  | 'runQueueableSave'
>

type QuoteWorkspaceSetters = Pick<ReturnType<typeof useQuoteWorkspaceState>,
  | 'setCurrentQuoteId'
  | 'setEditingQuoteId'
  | 'setEditingQuoteValue'
  | 'setEditingQuoteWeight'
  | 'setNewQuoteGroupName'
  | 'setRenamingQuoteGroupId'
  | 'setRenameQuoteGroupValue'
  | 'setQuoteInput'
>

type QuoteWorkspaceActionState = {
  browserMode: boolean
  currentQuote: QuoteItem | null
  currentQuoteId: number | null
  editingQuoteValue: string
  editingQuoteWeight: number
  newQuoteGroupName: string
  quoteInput: string
  quoteGroups: QuoteGroup[]
  quoteItemsForGroup: QuoteItem[]
  renameQuoteGroupValue: string
  renamingQuoteGroupId: number | null
  selectedMaterialGroupId: number | null
  selectedQuoteGroup: QuoteGroup | null
  selectedQuoteGroupId: number | null
  statusOk: boolean
}

type UseQuoteWorkspaceActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: QuoteWorkspaceBackend
  copyText: (text: string) => Promise<unknown>
  exportTextFile: ReturnType<typeof useFileBackend>['exportTextFile']
  offlineEdits: QuoteWorkspaceOfflineEdits
  openImportPreview: () => Promise<void>
  patchOfflineQuoteItem: (id: number, patch: Partial<QuoteItem>) => void
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  selectQuoteGroup: (groupId: number | null) => void
  setData: Dispatch<SetStateAction<AppData | null>>
  setNotice: (message: string) => void
  setters: QuoteWorkspaceSetters
  state: QuoteWorkspaceActionState
}

/** 管理语录乐观计数、分组与条目写入、离线队列及导出动作。 */
export function useQuoteWorkspaceActions({
  applyData,
  backend,
  copyText,
  exportTextFile,
  offlineEdits,
  openImportPreview,
  patchOfflineQuoteItem,
  requestConfirm,
  runAction,
  selectQuoteGroup,
  setData,
  setNotice,
  setters,
  state,
}: UseQuoteWorkspaceActionsOptions) {
  const {
    setCurrentQuoteId,
    setEditingQuoteId,
    setEditingQuoteValue,
    setEditingQuoteWeight,
    setNewQuoteGroupName,
    setQuoteInput,
    setRenamingQuoteGroupId,
    setRenameQuoteGroupValue,
  } = setters
  const {
    browserMode,
    currentQuote,
    currentQuoteId,
    editingQuoteValue,
    editingQuoteWeight,
    newQuoteGroupName,
    quoteInput,
    quoteGroups,
    quoteItemsForGroup,
    renameQuoteGroupValue,
    renamingQuoteGroupId,
    selectedMaterialGroupId,
    selectedQuoteGroup,
    selectedQuoteGroupId,
    statusOk,
  } = state

  async function copyCurrentQuote() {
    if (!currentQuote?.value.trim()) return
    await copyText(currentQuote.value)
  }

  function updateQuoteClickState(result: QuoteClickResult) {
    setData((current) => {
      if (!current) return current
      let changed = false
      const quoteItems = current.quoteItems.map((item) => {
        if (item.id !== result.id) return item
        changed = true
        return {
          ...item,
          clickCount: Math.max(item.clickCount ?? 0, result.clickCount),
          lastClickedAt: result.lastClickedAt,
        }
      })
      return changed ? { ...current, quoteItems } : current
    })
  }

  function adjustQuoteClickState(id: number, delta: number) {
    setData((current) => {
      if (!current) return current
      let changed = false
      const quoteItems = current.quoteItems.map((item) => {
        if (item.id !== id) return item
        changed = true
        return {
          ...item,
          clickCount: Math.max(0, (item.clickCount ?? 0) + delta),
        }
      })
      return changed ? { ...current, quoteItems } : current
    })
  }

  function bumpQuoteClickState(id: number) {
    adjustQuoteClickState(id, 1)
  }

  function rollbackQuoteClickState(id: number) {
    adjustQuoteClickState(id, -1)
  }

  async function recordCurrentQuoteClick() {
    if (!currentQuote?.value.trim() || !statusOk) return
    const id = currentQuote.id
    bumpQuoteClickState(id)
    try {
      const result = await backend.recordQuoteClick(id)
      updateQuoteClickState(result)
    } catch (error) {
      rollbackQuoteClickState(id)
      setNotice(errorMessage(error))
    }
  }

  async function createQuoteGroup() {
    const name = newQuoteGroupName.trim()
    if (!name) return
    await runAction(async () => {
      const result = await backend.createQuoteGroup(name, selectedMaterialGroupId)
      setNewQuoteGroupName('')
      applyData(result.data)
      const nextGroup = result.data.quoteGroups.find((group) => group.name === name)
      selectQuoteGroup(nextGroup?.id ?? result.data.quoteGroups[0]?.id ?? null)
      setNotice(result.message)
    })
  }

  async function renameQuoteGroup() {
    if (renamingQuoteGroupId === null || !renameQuoteGroupValue.trim()) return
    await runAction(async () => {
      const result = await backend.renameQuoteGroup(renamingQuoteGroupId, renameQuoteGroupValue, selectedMaterialGroupId)
      setRenamingQuoteGroupId(null)
      setRenameQuoteGroupValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteQuoteGroup(group: QuoteGroup) {
    await runAction(async () => {
      const result = await backend.deleteQuoteGroup(group.id, selectedMaterialGroupId)
      if (selectedQuoteGroupId === group.id) {
        const remaining = quoteGroups.filter((item) => item.id !== group.id)
        selectQuoteGroup(remaining[0]?.id ?? null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteQuoteGroup(group: QuoteGroup) {
    void requestConfirm({
      eyebrow: '删除语录库',
      title: group.name,
      description: `确认删除这个语录库？其中 ${group.itemCount} 条语录会一起移入最近删除，可在回收站恢复。`,
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteQuoteGroup(group),
    })
  }

  async function addQuotes() {
    if (selectedQuoteGroupId === null) {
      setNotice('请先选择语录库')
      return
    }
    const lines = parseMaterialLines(quoteInput)
    if (!lines.length) {
      setNotice('没有可保存的语录')
      return
    }
    const existingValues = new Set(quoteItemsForGroup.map((item) => item.value))
    const seenInInput = new Set<string>()
    const duplicateValues: string[] = []
    const duplicateValueSet = new Set<string>()
    const valuesToSave: string[] = []

    for (const line of lines) {
      if (existingValues.has(line) || seenInInput.has(line)) {
        if (!duplicateValueSet.has(line)) {
          duplicateValueSet.add(line)
          duplicateValues.push(line)
        }
        continue
      }
      seenInInput.add(line)
      valuesToSave.push(line)
    }

    if (!valuesToSave.length) {
      setNotice(formatQuoteSaveNotice(0, duplicateValues))
      return
    }

    const saved = await offlineEdits.runQueueableSave(async (requestId) => {
      const result = await backend.addQuotes(selectedQuoteGroupId, valuesToSave.join('\n'), true, selectedMaterialGroupId, requestId)
      applyData(result.data)
      if (Array.isArray(result.insertedValues) && result.message !== '保存请求已处理') {
        const insertedValues = new Set(result.insertedValues)
        const serverDuplicates = valuesToSave.filter((value) => !insertedValues.has(value))
        setNotice(formatQuoteSaveNotice(result.insertedValues.length, [...duplicateValues, ...serverDuplicates]))
      } else {
        const localDuplicateNotice = duplicateValues.length ? formatQuoteSaveNotice(0, duplicateValues) : ''
        setNotice([result.message, localDuplicateNotice].filter(Boolean).join('；'))
      }
    }, async (requestId) => {
      await offlineEdits.enqueue({
        target: 'quote',
        groupId: selectedQuoteGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
        materialGroupId: selectedMaterialGroupId,
      }, valuesToSave.length, duplicateValues, requestId)
    })
    // 保存只消费本次提交的草稿，响应等待期间新输入的内容继续保留。
    if (saved) setQuoteInput((current) => current === quoteInput ? '' : current)
  }

  async function importQuotes() {
    await openImportPreview()
  }

  async function updateQuoteItem(quote: QuoteItem, partial: Partial<QuoteItem>) {
    const nextQuote = {
      value: partial.value ?? quote.value,
      enabled: partial.enabled ?? quote.enabled,
      weight: partial.weight ?? quote.weight,
      pinned: partial.pinned ?? quote.pinned,
    }
    return offlineEdits.runMutation({
      target: 'quote',
      command: 'update_quote',
      payload: {
        id: quote.id,
        ...nextQuote,
        materialGroupId: selectedMaterialGroupId,
      },
      description: '语录编辑、标签或权重',
      entityKey: `quote:${quote.id}`,
      expectedRevision: quote.revision,
      ancestor: { ...quote },
    }, async (requestId) => {
      const result = await backend.updateQuote(
        quote.id,
        nextQuote.value,
        nextQuote.enabled,
        nextQuote.weight,
        nextQuote.pinned,
        selectedMaterialGroupId,
        quote.revision,
        requestId,
      )
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      patchOfflineQuoteItem(quote.id, nextQuote)
    })
  }

  function startEditQuote(quote: QuoteItem) {
    setEditingQuoteId(quote.id)
    setEditingQuoteValue(quote.value)
    setEditingQuoteWeight(quote.weight)
  }

  async function saveEditingQuote(quote: QuoteItem) {
    if (!editingQuoteValue.trim()) return
    const saved = await updateQuoteItem(quote, {
      value: editingQuoteValue,
      weight: editingQuoteWeight,
    })
    if (!saved) return
    setEditingQuoteId(null)
    setEditingQuoteValue('')
    setEditingQuoteWeight(1)
  }

  async function deleteQuoteItem(quote: QuoteItem) {
    await runAction(async () => {
      const result = await backend.deleteQuote(quote.id, selectedMaterialGroupId, quote.revision)
      if (currentQuoteId === quote.id) {
        setCurrentQuoteId(null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeleteQuoteItem(quote: QuoteItem) {
    void requestConfirm({
      eyebrow: '删除语录',
      title: quote.value.split(/\r\n|\r|\n/)[0] || '语录',
      description: '确认删除这条语录？删除后不会影响素材库或历史记录。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteQuoteItem(quote),
    })
  }

  async function exportQuoteGroup(format: QuoteExportFormat = 'text') {
    if (!selectedQuoteGroup) {
      setNotice('当前语录库没有可导出的语录')
      return
    }
    await runAction(async () => {
      // AppData 只缓存有限条目，导出必须由后端读取完整语录库。
      const exported = await backend.exportQuoteGroup(selectedQuoteGroup.id, format)
      if (!exported.total) {
        setNotice('当前语录库没有可导出的语录')
        return
      }
      const extension = format === 'json' ? 'json' : 'txt'
      const fileName = quoteExportFileName(selectedQuoteGroup.name, dateStamp(), extension)
      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(
          fileName,
          exported.content,
          format === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',
        )
        setNotice(`已下载 ${exported.total} 条语录：${exportedName}`)
        return
      }
      const exportedPath = await exportTextFile(fileName, exported.content)
      if (exportedPath) {
        setNotice(`已导出 ${exported.total} 条语录：${exportedPath}`)
      }
    })
  }

  return {
    addQuotes,
    copyCurrentQuote,
    createQuoteGroup,
    exportQuoteGroup,
    importQuotes,
    offlineQuoteEdits: offlineEdits.queue,
    recordCurrentQuoteClick,
    renameQuoteGroup,
    requestDeleteQuoteGroup,
    requestDeleteQuoteItem,
    saveEditingQuote,
    startEditQuote,
    updateQuoteItem,
  }
}

export function quoteExportFileName(groupName: string, stamp: string, extension: 'txt' | 'json') {
  const safeGroupName = groupName
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\p{Cc}/gu, '-')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 80) || 'quote-library'
  return `quotes-${safeGroupName}-${stamp}.${extension}`
}
