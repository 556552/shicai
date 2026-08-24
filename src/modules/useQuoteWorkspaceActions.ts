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
  | 'recordQuoteClick'
  | 'renameQuoteGroup'
  | 'updateQuote'
>

type QuoteWorkspaceOfflineEdits = Pick<ReturnType<typeof useOfflineEditQueue>,
  | 'enqueue'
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
      description: `确认删除这个语录库？其中 ${group.itemCount} 条语录会一起删除，此操作不可撤销。`,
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

    await offlineEdits.runQueueableSave(async (requestId) => {
      const result = await backend.addQuotes(selectedQuoteGroupId, valuesToSave.join('\n'), true, selectedMaterialGroupId, requestId)
      setQuoteInput('')
      applyData(result.data)
      setNotice(formatQuoteSaveNotice(valuesToSave.length, duplicateValues))
    }, async (requestId) => {
      await offlineEdits.enqueue({
        target: 'quote',
        groupId: selectedQuoteGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
        materialGroupId: selectedMaterialGroupId,
      }, valuesToSave.length, duplicateValues, requestId)
      setQuoteInput('')
    })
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
    await offlineEdits.runMutation({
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
    await updateQuoteItem(quote, {
      value: editingQuoteValue,
      weight: editingQuoteWeight,
    })
    setEditingQuoteId(null)
    setEditingQuoteValue('')
    setEditingQuoteWeight(1)
  }

  async function deleteQuoteItem(quote: QuoteItem) {
    await runAction(async () => {
      const result = await backend.deleteQuote(quote.id, selectedMaterialGroupId)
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

  async function exportQuoteGroup() {
    if (!selectedQuoteGroup || !quoteItemsForGroup.length) {
      setNotice('当前语录库没有可导出的语录')
      return
    }
    const content = quoteItemsForGroup
      .slice()
      .reverse()
      .map((item) => item.value)
      .join('\n')
    const fileName = `quotes-${selectedQuoteGroup.name}-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, content)
      setNotice(`已下载语录：${exportedName}`)
      return
    }
    await runAction(async () => {
      const exportedPath = await exportTextFile(fileName, content)
      if (exportedPath) {
        setNotice(`已导出语录：${exportedPath}`)
      }
    })
  }

  return {
    addQuotes,
    copyCurrentQuote,
    createQuoteGroup,
    exportQuoteGroup,
    importQuotes,
    recordCurrentQuoteClick,
    renameQuoteGroup,
    requestDeleteQuoteGroup,
    requestDeleteQuoteItem,
    saveEditingQuote,
    startEditQuote,
    updateQuoteItem,
  }
}
