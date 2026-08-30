import type { Dispatch, SetStateAction } from 'react'
import type { ImportTarget } from '../importPreview'
import type { AppData, ConfirmAction, QuoteItem } from './appSupport'
import type { useFileBackend, useQuoteBackend } from './backendHooks'
import type { QuoteSpotlightPreference } from './quoteSpotlightPreferences'
import { useQuoteSpotlightController } from './useQuoteSpotlightController'
import { useQuoteWorkspaceActions } from './useQuoteWorkspaceActions'
import { useQuoteWorkspaceData } from './useQuoteWorkspaceData'
import { useQuoteWorkspaceState } from './appStateHelpers'
import type { useOfflineEditQueue } from './useOfflineEditQueue'

type QuoteDomainOptions = {
  backend: {
    file: Pick<ReturnType<typeof useFileBackend>, 'exportTextFile'>
    quote: ReturnType<typeof useQuoteBackend>
  }
  browserMode: boolean
  data: AppData | null
  materialGroupId: number | null
  offlineEdits: ReturnType<typeof useOfflineEditQueue>
  preference: QuoteSpotlightPreference
  runtime: {
    applyData: (next: AppData | null | undefined) => unknown
    copyText: (text?: string) => Promise<boolean>
    openImportPreview: (target: ImportTarget) => Promise<void>
    patchOfflineQuoteItem: (id: number, patch: Partial<QuoteItem>) => void
    requestConfirm: (action: ConfirmAction) => Promise<boolean>
    runAction: (action: () => Promise<void>) => Promise<boolean>
    setData: Dispatch<SetStateAction<AppData | null>>
    setNotice: (message: string) => void
    setPreference: Dispatch<SetStateAction<QuoteSpotlightPreference>>
  }
  state: ReturnType<typeof useQuoteWorkspaceState>
}

/** 语录状态、聚光展示和管理动作共用一个领域边界。 */
export function useQuoteDomainController({
  backend,
  browserMode,
  data,
  materialGroupId,
  offlineEdits,
  preference,
  runtime,
  state,
}: QuoteDomainOptions) {
  const view = useQuoteWorkspaceData({
    data,
    currentQuoteId: state.currentQuoteId,
    selectedQuoteGroupId: state.selectedQuoteGroupId,
  })
  const spotlight = useQuoteSpotlightController({
    currentQuote: view.currentQuote,
    currentQuoteId: state.currentQuoteId,
    appSettings: data?.settings ?? null,
    enabledQuoteItems: view.enabledQuoteItems,
    selectableQuoteItems: view.selectableQuoteItems,
    onNotice: runtime.setNotice,
    pickQuote: backend.quote.pickSpotlightQuote,
    preference,
    savePreference: backend.quote.saveSpotlightPreference,
    selectedGroupId: state.selectedQuoteGroupId,
    setAppData: runtime.setData,
    setCurrentQuoteId: state.setCurrentQuoteId,
    setPreference: runtime.setPreference,
    setSelectedGroupId: state.setSelectedQuoteGroupId,
  })
  const workspace = useQuoteWorkspaceActions({
    applyData: runtime.applyData,
    backend: backend.quote,
    copyText: runtime.copyText,
    exportTextFile: backend.file.exportTextFile,
    offlineEdits,
    openImportPreview: () => runtime.openImportPreview('quotes'),
    patchOfflineQuoteItem: runtime.patchOfflineQuoteItem,
    requestConfirm: runtime.requestConfirm,
    runAction: runtime.runAction,
    selectQuoteGroup: spotlight.selectGroup,
    setData: runtime.setData,
    setNotice: runtime.setNotice,
    setters: {
      setCurrentQuoteId: state.setCurrentQuoteId,
      setEditingQuoteId: state.setEditingQuoteId,
      setEditingQuoteValue: state.setEditingQuoteValue,
      setEditingQuoteWeight: state.setEditingQuoteWeight,
      setNewQuoteGroupName: state.setNewQuoteGroupName,
      setQuoteInput: state.setQuoteInput,
      setRenamingQuoteGroupId: state.setRenamingQuoteGroupId,
      setRenameQuoteGroupValue: state.setRenameQuoteGroupValue,
    },
    state: {
      browserMode,
      currentQuote: view.currentQuote,
      currentQuoteId: state.currentQuoteId,
      editingQuoteValue: state.editingQuoteValue,
      editingQuoteWeight: state.editingQuoteWeight,
      newQuoteGroupName: state.newQuoteGroupName,
      quoteInput: state.quoteInput,
      quoteGroups: data?.quoteGroups ?? [],
      quoteItemsForGroup: view.quoteItemsForGroup,
      renameQuoteGroupValue: state.renameQuoteGroupValue,
      renamingQuoteGroupId: state.renamingQuoteGroupId,
      selectedMaterialGroupId: materialGroupId,
      selectedQuoteGroup: view.selectedQuoteGroup,
      selectedQuoteGroupId: state.selectedQuoteGroupId,
      statusOk: data?.status.ok ?? false,
    },
  })

  return {
    preference,
    spotlight,
    state,
    view,
    workspace,
  }
}

export type QuoteDomainController = ReturnType<typeof useQuoteDomainController>
