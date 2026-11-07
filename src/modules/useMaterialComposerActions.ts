import type {
  ClipboardEvent,
  Dispatch,
  KeyboardEvent as ReactKeyboardEvent,
  RefObject,
  SetStateAction,
} from 'react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  saveDocumentDraftBatches,
  type DocumentImportDraft,
  type DocumentSaveResult,
} from '../documentImport'
import { withCanonicalSourceText } from '../sourceArtifact'
import { clipboardImageFiles } from './materialRichPaste'
import {
  createSmartSeparatorPreview,
  errorMessage,
  formatSaveNotice,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_IMAGES_PER_MATERIAL,
  normalizeSmartSeparatorSettings,
  parseMaterialLines,
  randomId,
  smartSeparatorNotice,
  validateMaterialImages,
  writeSmartSeparatorSettings,
  type AppData,
  type ComplexSaveDraft,
  type LastSave,
  type MaterialItem,
} from './appSupport'
import { resolveInsertedMaterialSave, type MaterialTextSaveResult } from './materialSaveResult'
import type { useMaterialBackend } from './backendHooks'
import type { MaterialComposerState } from './appStateHelpers'
import { yieldToMainThread } from './appRuntime'
import { SMART_SEPARATOR_PREVIEW_DEBOUNCE_MS } from './appRuntimeConstants'
import { useComplexMaterialPaste } from './useComplexMaterialPaste'
import type { useOfflineEditQueue } from './useOfflineEditQueue'
import type { MaterialTextWriteAttempt } from './materialTextWriter'
import { loadMaterialTextWriter } from './materialTextWriterLoader'
import { offlineQueueScope } from './offlineQueueScope'

type MaterialComposerBackend = Pick<ReturnType<typeof useMaterialBackend>, 'addComplexItems' | 'addItems' | 'batchDeleteItems'>
type OfflineMaterialSaves = Pick<ReturnType<typeof useOfflineEditQueue>, 'enqueue' | 'runQueueableSave'>

type ComposerState = Pick<MaterialComposerState,
  | 'bulkInput'
  | 'complexDrafts'
  | 'complexImages'
  | 'complexSeparator'
  | 'complexSourceArtifact'
  | 'complexText'
  | 'complexTitle'
  | 'expandedComplexDraftIds'
  | 'smartSeparatorPreview'
  | 'smartSeparatorSettings'
>

type ComposerSetters = {
  setBulkInput: Dispatch<SetStateAction<MaterialComposerState['bulkInput']>>
  setComplexDrafts: Dispatch<SetStateAction<MaterialComposerState['complexDrafts']>>
  setComplexImages: Dispatch<SetStateAction<MaterialComposerState['complexImages']>>
  setComplexSeparator: Dispatch<SetStateAction<MaterialComposerState['complexSeparator']>>
  setComplexSourceArtifact: Dispatch<SetStateAction<MaterialComposerState['complexSourceArtifact']>>
  setComplexText: Dispatch<SetStateAction<MaterialComposerState['complexText']>>
  setComplexTitle: Dispatch<SetStateAction<MaterialComposerState['complexTitle']>>
  setExpandedComplexDraftIds: Dispatch<SetStateAction<MaterialComposerState['expandedComplexDraftIds']>>
  setMaterialInputMode: Dispatch<SetStateAction<MaterialComposerState['materialInputMode']>>
  setSmartSeparatorPreview: Dispatch<SetStateAction<MaterialComposerState['smartSeparatorPreview']>>
  setSmartSeparatorSettings: Dispatch<SetStateAction<MaterialComposerState['smartSeparatorSettings']>>
}

type SaveComplexDraftEntries = (
  drafts: ComplexSaveDraft[],
  activeGroupId: number,
  successMessage?: string,
) => Promise<DocumentSaveResult>

type UseMaterialComposerActionsOptions = {
  autoDeduplicate: boolean
  backend: MaterialComposerBackend
  library: {
    busy: boolean
    currentItems: MaterialItem[]
    /** 当前列表已覆盖整库且无服务端筛选时，才能用本地值做预去重。 */
    itemInventoryComplete?: boolean
    selectedGroupId: number | null
    dialogOpen?: boolean
    statusOk: boolean
  }
  limits?: {
    maxComplexItems?: number
    maxImagesPerMaterial?: number
  }
  offline: OfflineMaterialSaves
  persistence: {
    applyData: (data: AppData | null | undefined) => unknown
    runAction: (action: () => Promise<void>) => Promise<boolean>
    saveComplexDraftEntries: SaveComplexDraftEntries
  }
  refs: {
    bulkInputSnapshot: { current: string }
    bulkTextarea: RefObject<HTMLTextAreaElement | null>
    complexImageInput: RefObject<HTMLInputElement | null>
    complexTextarea: RefObject<HTMLTextAreaElement | null>
  }
  setters: ComposerSetters & {
    setLastSave: Dispatch<SetStateAction<LastSave | null>>
    setNotice: (message: string) => void
  }
  state: ComposerState & {
    lastSave: LastSave | null
  }
  ui: {
    focusAfterStateUpdate: (element: HTMLElement | null) => void
  }
}

function positiveLimit(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Math.floor(Number(value)) : fallback
}

/** 编排纯文本、图文、智能分隔和文档草稿的素材写入动作。 */
export function useMaterialComposerActions({
  autoDeduplicate,
  backend,
  library,
  limits,
  offline,
  persistence,
  refs,
  setters,
  state,
  ui,
}: UseMaterialComposerActionsOptions) {
  const maxComplexItems = positiveLimit(limits?.maxComplexItems, MAX_COMPLEX_MATERIAL_ITEMS)
  const composerStateRef = useRef({ state, library })
  useLayoutEffect(() => { composerStateRef.current = { state, library } }, [state, library])
  const addingDraftRef = useRef(false)
  const savingDraftsRef = useRef(false)
  const complexSaveAttemptRef = useRef<{ signature: string; requestId: string } | null>(null)
  const smartSeparatorPreviewTimerRef = useRef(0)
  const pendingSmartSeparatorPreviewRef = useRef(false)
  const pendingTextSaveRef = useRef(false)
  const textWriteAttemptRef = useRef<MaterialTextWriteAttempt | null>(null)
  useEffect(() => () => window.clearTimeout(smartSeparatorPreviewTimerRef.current), [])
  const maxImagesPerMaterial = positiveLimit(limits?.maxImagesPerMaterial, MAX_IMAGES_PER_MATERIAL)

  function addComplexImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setters.setNotice(warning)
    setters.setComplexImages((current) => {
      const next = [...current]
      const existing = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`))
      for (const file of accepted) {
        const key = `${file.name}:${file.size}:${file.lastModified}`
        if (!existing.has(key) && next.length < maxImagesPerMaterial) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= maxImagesPerMaterial) {
        setters.setNotice(`单条素材最多选择 ${maxImagesPerMaterial} 张图片`)
      }
      return next
    })
  }

  const {
    handleBulkMaterialPaste,
    handleComplexTextPaste,
    sourceArtifactRef,
    waitForPendingPaste,
  } = useComplexMaterialPaste({
    contextKey: `${library.selectedGroupId ?? 'none'}:${library.dialogOpen ? 'dialog' : 'workspace'}`,
    bulkInput: state.bulkInput,
    complexText: state.complexText,
    bulkTextareaRef: refs.bulkTextarea,
    complexTextAreaRef: refs.complexTextarea,
    setBulkInput: setters.setBulkInput,
    setComplexText: setters.setComplexText,
    sourceArtifact: state.complexSourceArtifact,
    setSourceArtifact: setters.setComplexSourceArtifact,
    addImages: addComplexImages,
    switchToComplex: () => setters.setMaterialInputMode('complex'),
    setNotice: setters.setNotice,
    focusComplex: () => window.requestAnimationFrame(() => ui.focusAfterStateUpdate(refs.complexTextarea.current)),
  })

  function applyDataPreservingDraft(data: AppData | null | undefined) {
    const draft = refs.bulkTextarea.current?.value ?? state.bulkInput
    persistence.applyData(data)
    setters.setBulkInput(() => { refs.bulkInputSnapshot.current = ''; return draft })
  }

  /** 手工输入与生成序列共用纯文本写入、离线排队及真实新增回执。 */
  async function saveMaterialValues(lines: string[], activeGroupId: number): Promise<MaterialTextSaveResult> {
    const failed = (message: string): MaterialTextSaveResult => ({ status: 'failed', savedCount: 0, skippedCount: 0, message })
    if (pendingTextSaveRef.current || library.busy) return failed('正在保存，请稍候')
    if (activeGroupId !== library.selectedGroupId) return failed('素材库已切换，请重新打开生成窗口')
    pendingTextSaveRef.current = true
    try {
      // 有界写入逻辑延迟到明确保存，首屏不加载去重与离线结果编排。
      const { saveMaterialText } = await loadMaterialTextWriter()
      return await saveMaterialText(lines, activeGroupId, {
        autoDeduplicate, library, backend, offline, attempt: textWriteAttemptRef,
        onSaved: (result, lastSave) => {
          if (lastSave) setters.setLastSave(lastSave)
          // 写入和撤回只刷新库内容，尚未提交的手工草稿继续保留。
          applyDataPreservingDraft(result.data)
        },
        onNotice: setters.setNotice,
      })
    } catch (error) { return failed(errorMessage(error)) }
    finally { pendingTextSaveRef.current = false }
  }

  async function addMaterials() {
    if (library.selectedGroupId === null) {
      setters.setNotice('请先选择素材库')
      ui.focusAfterStateUpdate(refs.bulkTextarea.current)
      return
    }
    const inputValue = refs.bulkTextarea.current?.value ?? state.bulkInput
    const lines = parseMaterialLines(inputValue)
    if (!lines.length) {
      setters.setNotice('没有可保存的素材')
      ui.focusAfterStateUpdate(refs.bulkTextarea.current)
      return
    }
    const result = await saveMaterialValues(lines, library.selectedGroupId)
    if (result.status === 'saved' && (refs.bulkTextarea.current?.value ?? state.bulkInput) === inputValue) {
      setters.setBulkInput('')
    }
    if (result.status === 'failed') setters.setNotice(result.message)
    ui.focusAfterStateUpdate(refs.bulkTextarea.current)
  }

  function handleComplexPaste(event: ClipboardEvent) {
    const files = clipboardImageFiles(event, 'pasted-image')
    if (!files.length) return
    event.preventDefault()
    addComplexImages(files)
    setters.setNotice(`已粘贴 ${files.length} 张图片`)
  }

  async function addCurrentComplexDraft() {
    if (addingDraftRef.current) return
    addingDraftRef.current = true
    const groupId = composerStateRef.current.library.selectedGroupId
    const textarea = refs.complexTextarea.current
    try {
      await waitForPendingPaste()
      // 等待粘贴期间图片也会进入状态，不能沿用点击时的空图片列表。
      if (composerStateRef.current.library.selectedGroupId !== groupId || refs.complexTextarea.current !== textarea) return
      const currentState = composerStateRef.current.state
      const text = refs.complexTextarea.current?.value ?? currentState.complexText
      if (!text.trim() && !currentState.complexImages.length) {
        setters.setNotice('请输入文本或选择图片')
        ui.focusAfterStateUpdate(refs.complexTextarea.current)
        return
      }
      if (currentState.complexDrafts.length >= maxComplexItems) {
        setters.setNotice(`一次最多保存 ${maxComplexItems} 条复杂素材`)
        ui.focusAfterStateUpdate(refs.complexTextarea.current)
        return
      }
      setters.setComplexDrafts((current) => [
        ...current,
        {
          id: randomId(),
          title: currentState.complexTitle.trim(),
          text,
          images: currentState.complexImages,
          sourceArtifact: withCanonicalSourceText(sourceArtifactRef.current, text, currentState.complexImages),
        },
      ])
      setters.setComplexTitle('')
      setters.setComplexText('')
      sourceArtifactRef.current = null
      setters.setComplexSourceArtifact(null)
      setters.setComplexImages([])
      setters.setNotice('已加入待保存列表')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
    } finally { addingDraftRef.current = false }
  }

  function smartSeparateComplexText() {
    const sourceText = refs.complexTextarea.current?.value ?? state.complexText
    if (!sourceText.trim()) {
      setters.setNotice('请输入需要智能分隔的文本')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }
    const settings = normalizeSmartSeparatorSettings({
      ...state.smartSeparatorSettings,
      separator: state.complexSeparator,
    })
    setters.setSmartSeparatorPreview(createSmartSeparatorPreview(sourceText, settings))
  }

  // 中文注释：分隔符与最小/最大字数都是逐键触发的输入，而 smartInsertSeparators 要对整篇文档重新分段，
  // 长文调参时每敲一个键就是一次全量重算。这里让参数立即落地保证输入框跟手，重分段延后到停止调参后再跑一次。
  function updateSmartSeparatorPreview(partial: Partial<MaterialComposerState['smartSeparatorSettings']>) {
    setters.setSmartSeparatorPreview((current) => {
      if (!current) return current
      return { ...current, settings: normalizeSmartSeparatorSettings({ ...current.settings, ...partial }) }
    })
    window.clearTimeout(smartSeparatorPreviewTimerRef.current)
    pendingSmartSeparatorPreviewRef.current = true
    smartSeparatorPreviewTimerRef.current = window.setTimeout(() => {
      pendingSmartSeparatorPreviewRef.current = false
      setters.setSmartSeparatorPreview((current) => (
        current ? createSmartSeparatorPreview(current.sourceText, current.settings) : current
      ))
    }, SMART_SEPARATOR_PREVIEW_DEBOUNCE_MS)
  }

  function saveSmartSeparatorSettings(settings: MaterialComposerState['smartSeparatorSettings']) {
    const normalized = normalizeSmartSeparatorSettings(settings)
    setters.setSmartSeparatorSettings(normalized)
    setters.setComplexSeparator(normalized.separator)
    writeSmartSeparatorSettings(normalized)
    setters.setNotice('已保存智能分隔配置')
  }

  function applySmartSeparatorPreview() {
    const preview = state.smartSeparatorPreview
    if (!preview) return
    // 防抖期间点应用时结果还停留在上一组参数上，这里取消待执行的重算并按当前参数补算一次，
    // 保证落地文本与随之保存的配置一致；已落地的情况直接复用，不多付一次全量分段。
    window.clearTimeout(smartSeparatorPreviewTimerRef.current)
    const settled = pendingSmartSeparatorPreviewRef.current
      ? createSmartSeparatorPreview(preview.sourceText, preview.settings)
      : preview
    pendingSmartSeparatorPreviewRef.current = false
    saveSmartSeparatorSettings(settled.settings)
    setters.setComplexText(settled.result.text)
    setters.setSmartSeparatorPreview(null)
    setters.setNotice(smartSeparatorNotice(
      settled.result,
      state.complexDrafts.length + settled.result.blockCount > maxComplexItems,
    ))
    ui.focusAfterStateUpdate(refs.complexTextarea.current)
  }

  function splitComplexTextIntoDrafts() {
    const separator = state.complexSeparator
    if (!separator) {
      setters.setNotice('请输入分隔符')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }
    if (state.complexImages.length) {
      setters.setNotice('批量拆分文本时请先将当前图片组加入待保存列表')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }

    const blocks = (refs.complexTextarea.current?.value ?? state.complexText)
      .split(separator)
      .map((block) => block.trim())
      .filter(Boolean)
    if (!blocks.length) {
      setters.setNotice('没有可以拆分的文本块')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }
    if (state.complexDrafts.length + blocks.length > maxComplexItems) {
      setters.setNotice(`一次最多保存 ${maxComplexItems} 条复杂素材`)
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }
    setters.setComplexDrafts((current) => [
      ...current,
      ...blocks.map((text) => ({
        id: randomId(),
        title: blocks.length === 1 ? state.complexTitle.trim() : '',
        text,
        images: [],
      })),
    ])
    setters.setComplexTitle('')
    setters.setComplexText('')
    setters.setComplexSourceArtifact(null)
    setters.setNotice(`已加入 ${blocks.length} 条文本块`)
    ui.focusAfterStateUpdate(refs.complexTextarea.current)
  }

  function updateComplexDraftTitle(draftId: string, title: string) {
    setters.setComplexDrafts((current) => current.map((draft) =>
      draft.id === draftId ? { ...draft, title: title.slice(0, 200) } : draft,
    ))
  }

  function toggleComplexDraftPreview(draftId: string) {
    setters.setExpandedComplexDraftIds((current) => {
      const next = new Set(current)
      if (next.has(draftId)) next.delete(draftId)
      else next.add(draftId)
      return next
    })
  }

  function removeComplexDraft(draftId: string) {
    setters.setExpandedComplexDraftIds((current) => {
      const next = new Set(current)
      next.delete(draftId)
      return next
    })
    setters.setComplexDrafts((current) => current.filter((draft) => draft.id !== draftId))
  }

  async function saveComplexMaterials() {
    if (savingDraftsRef.current) return
    const { state: current, library: currentLibrary } = composerStateRef.current
    const activeGroupId = currentLibrary.selectedGroupId
    if (activeGroupId === null) {
      setters.setNotice('请先选择素材库')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }
    const drafts = current.complexDrafts
    if (!drafts.length) {
      setters.setNotice('请先把素材加入待保存列表')
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
      return
    }
    savingDraftsRef.current = true
    try {
      let acceptedCount = 0
      const imageCount = drafts.reduce((sum, draft) => sum + (draft.images?.length ?? 0), 0)
      // 无图共用服务端幂等回执；回包丢失后的相同输入重试沿用请求 ID。
      if (imageCount === 0) {
        const entries = drafts.map((draft) => ({ title: draft.title, text: draft.text, tags: draft.tags, sourceMeta: draft.sourceMeta, sourceArtifact: draft.sourceArtifact, images: [] }))
        const signature = JSON.stringify({ scope: offlineQueueScope(), activeGroupId, autoDeduplicate, entries })
        if (complexSaveAttemptRef.current?.signature !== signature) complexSaveAttemptRef.current = { signature, requestId: randomId() }
        const requestId = complexSaveAttemptRef.current.requestId
        let confirmed = false
        const saved = await persistence.runAction(async () => {
          const result = await backend.addComplexItems(activeGroupId, entries, autoDeduplicate, requestId)
          confirmed = true
          complexSaveAttemptRef.current = null
          const lastSave = resolveInsertedMaterialSave(activeGroupId, entries.map((entry) => entry.text), result)
          if (lastSave) setters.setLastSave(lastSave)
          // 完整回包会更新当前库；用户已切库时仅保留保存回执，避免重置新库草稿。
          if (composerStateRef.current.library.selectedGroupId === activeGroupId) persistence.applyData(result.data)
          setters.setNotice(result.message || formatSaveNotice(lastSave?.itemIds.length ?? 0, []))
        })
        if (!saved && !confirmed) return
        acceptedCount = drafts.length
      } else {
        const saveResult = await persistence.saveComplexDraftEntries(drafts, activeGroupId)
        acceptedCount = saveResult.savedCount + (saveResult.queuedCount ?? 0)
      }
      if (!acceptedCount) return
      // 网络期间列表可新增或调整顺序，只移除本次受理的草稿；编辑区从未包含在这次提交中。
      const accepted = new Map(drafts.slice(0, acceptedCount).map((draft) => [draft.id, draft]))
      setters.setComplexDrafts((latest) => latest.filter((draft) => accepted.get(draft.id) !== draft))
      setters.setExpandedComplexDraftIds((latest) => new Set([...latest].filter((id) => !accepted.has(id) || composerStateRef.current.state.complexDrafts.some((draft) => draft.id === id && accepted.get(id) !== draft))))
      ui.focusAfterStateUpdate(refs.complexTextarea.current)
    } finally { savingDraftsRef.current = false }
  }

  function addDocumentDrafts(drafts: DocumentImportDraft[]) {
    if (!drafts.length) {
      setters.setNotice('没有可加入的文档块')
      return false
    }
    const available = Math.max(0, maxComplexItems - state.complexDrafts.length)
    if (drafts.length > available) {
      setters.setNotice(`待保存列表最多 ${maxComplexItems} 条，当前还能加入 ${available} 条；可在文档弹窗中直接保存`)
      return false
    }
    setters.setComplexDrafts((current) => [
      ...current,
      ...drafts.map((draft) => ({
        id: randomId(),
        title: draft.title,
        text: draft.text,
        images: draft.images,
        tags: draft.tags,
        sourceLabel: draft.sourceLabel,
        pageNumber: draft.pageNumber,
        targetGroupId: draft.targetGroupId,
        sourceMeta: draft.sourceMeta,
      })),
    ])
    setters.setMaterialInputMode('complex')
    setters.setNotice(`已加入 ${drafts.length} 个文档块到待保存列表`)
    ui.focusAfterStateUpdate(refs.complexTextarea.current)
    return true
  }

  async function saveDocumentDrafts(drafts: DocumentImportDraft[]) {
    if (library.selectedGroupId === null) {
      setters.setNotice('请先选择素材库')
      return { ok: false, savedCount: 0, failedMessage: '请先选择素材库' }
    }
    const activeGroupId = library.selectedGroupId
    // 文档切片不设总量硬上限，保存时按单任务容量稳定分批。
    return saveDocumentDraftBatches(drafts, maxComplexItems, (batch, savedBeforeBatch, totalCount) =>
      persistence.saveComplexDraftEntries(batch, activeGroupId, totalCount > batch.length
        ? `已从文档分批暂存 ${savedBeforeBatch + batch.length}/${totalCount} 条素材`
        : `已从文档直接保存 ${totalCount} 条素材`), yieldToMainThread)
  }

  function handleComplexTitleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!library.statusOk || library.busy || event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    void addCurrentComplexDraft()
  }

  function handleComplexTextKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!library.statusOk || library.busy || event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      void addCurrentComplexDraft()
    }
  }

  function handleComplexSeparatorKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!library.statusOk || library.busy || event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    splitComplexTextIntoDrafts()
  }

  function handleComplexDraftListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!library.statusOk || library.busy || event.nativeEvent.isComposing) return
    const target = event.target instanceof HTMLElement ? event.target : null
    if (event.key === 'Enter') {
      if (target?.closest('button')) return
      event.preventDefault()
      void saveComplexMaterials()
    }
    if (event.key === 'Delete') {
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      const row = target?.closest<HTMLElement>('[data-complex-draft-id]')
      const draftId = row?.dataset.complexDraftId
      if (!draftId) return
      event.preventDefault()
      removeComplexDraft(draftId)
    }
  }

  async function undoLastSave() {
    if (!state.lastSave?.itemIds.length || library.busy || pendingTextSaveRef.current) return false
    const previousSave = state.lastSave
    return persistence.runAction(async () => {
      const result = await backend.batchDeleteItems(previousSave.itemIds, previousSave.groupId)
      setters.setLastSave(null)
      applyDataPreservingDraft(result.data)
      setters.setNotice(`已撤回上次保存，删除 ${previousSave.itemIds.length} 条素材`)
    })
  }

  return {
    actions: {
      addComplexImages,
      addCurrentComplexDraft,
      addDocumentDrafts,
      addMaterials,
      applySmartSeparatorPreview,
      handleBulkMaterialPaste,
      handleComplexDraftListKeyDown,
      handleComplexPaste,
      handleComplexSeparatorKeyDown,
      handleComplexTextKeyDown,
      handleComplexTextPaste,
      handleComplexTitleKeyDown,
      removeComplexDraft,
      saveComplexMaterials,
      saveMaterialValues,
      saveDocumentDrafts,
      saveSmartSeparatorSettings,
      smartSeparateComplexText,
      splitComplexTextIntoDrafts,
      toggleComplexDraftPreview,
      undoLastSave,
      updateComplexDraftTitle,
      updateSmartSeparatorPreview,
    },
    refs: {
      complexImageInput: refs.complexImageInput,
      sourceArtifact: sourceArtifactRef,
    },
  }
}
