import {
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from 'react'
import { isBackendAbortError } from '../backend'
import type { MaterialDetailMode } from './materialDetailDialog'
import { createMaterialSectionRandomActions } from './materialSectionRandomActions'
import {
  errorMessage,
  focusableElements,
  materialDetailCacheKey,
  rememberMaterialDetail,
  type AppData,
  type ConfirmAction,
  type MaterialDetail,
  type MaterialDetailViewer,
  type MaterialItem,
  type MaterialVersionEntry,
} from './appSupport'
import {
  materialVersionRestoreText,
  type MaterialDetailVersionState,
} from './appStateHelpers'
import type {
  useFileBackend,
  useGenerationBackend,
  useMaterialBackend,
  useRandomSelectionBackend,
} from './backendHooks'
import type { LearningStartSource } from './learningTypes'

type MaterialDetailBackend = Pick<ReturnType<typeof useMaterialBackend>,
  'getMaterialDetail' | 'loadMaterialVersions' | 'restoreMaterialVersion'
>
type MaterialDetailFileBackend = Pick<ReturnType<typeof useFileBackend>, 'exportTextFile'>
type MaterialDetailGenerationBackend = Pick<ReturnType<typeof useGenerationBackend>, 'saveGenerationHistory'>
type MaterialDetailRandomBackend = Pick<ReturnType<typeof useRandomSelectionBackend>, 'generateServerCandidateSelection'>

type MutableValue<T> = { current: T }
type MaterialDetailVersionAction =
  | { type: 'reset'; preserveMode?: boolean }
  | { type: 'setMode'; mode: MaterialDetailMode }
  | { type: 'loadStart' }
  | { type: 'loadSuccess'; versions: MaterialVersionEntry[] }
  | { type: 'loadError'; message: string }
  | { type: 'select'; versionId: number }
  | { type: 'restoreStart'; versionId: number }
  | { type: 'restoreEnd' }

type UseMaterialDetailActionsOptions = {
  backend: {
    file: MaterialDetailFileBackend
    generation: MaterialDetailGenerationBackend
    material: MaterialDetailBackend
    random: MaterialDetailRandomBackend
  }
  config?: {
    versionLimit?: number
  }
  editor: {
    openComplexMaterialEditor: (item: MaterialItem) => void | Promise<void>
    setEditingItemId: Dispatch<SetStateAction<number | null>>
  }
  navigation: {
    openWorkspaceModule: (module: 'memory') => unknown
  }
  refs: {
    cache: MutableValue<Map<string, MaterialDetail>>
    detailDialog: RefObject<HTMLDivElement | null>
    detailRequest: MutableValue<{ sequence: number; controller: AbortController | null }>
    detailTrigger: MutableValue<HTMLElement | null>
    versionRequest: MutableValue<{ sequence: number; controller: AbortController | null }>
  }
  runtime: {
    applyData: (data: AppData | null | undefined) => unknown
    browserMode: boolean
    focusAfterStateUpdate: (element: HTMLElement | null) => void
    runAction: (action: () => Promise<void>) => Promise<boolean>
    requestConfirm: (action: ConfirmAction) => Promise<boolean>
    setNotice: (message: string) => void
  }
  setters: {
    dispatchVersion: Dispatch<MaterialDetailVersionAction>
    setExpandedKeys: Dispatch<SetStateAction<Set<string>>>
    setPendingLearningSource: Dispatch<SetStateAction<LearningStartSource | null>>
    setViewer: Dispatch<SetStateAction<MaterialDetailViewer | null>>
  }
  state: {
    data: AppData | null
    selectedGroupId: number | null
    version: MaterialDetailVersionState
    viewer: MaterialDetailViewer | null
  }
}

function positiveLimit(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Math.floor(Number(value)) : fallback
}

/** 统一管理素材详情请求、版本恢复、焦点陷阱和正文随机动作。 */
export function useMaterialDetailActions({
  backend,
  config,
  editor,
  navigation,
  refs,
  runtime,
  setters,
  state,
}: UseMaterialDetailActionsOptions) {
  const restoringVersionRef = useRef(false)
  const versionLimit = positiveLimit(config?.versionLimit, 30)
  const dispatchVersion = setters.dispatchVersion
  const invalidateMaterialDetailRequest = useCallback(() => {
    const current = refs.detailRequest.current
    current.controller?.abort()
    const sequence = current.sequence + 1
    refs.detailRequest.current = { sequence, controller: null }
    return sequence
  }, [refs.detailRequest])
  const invalidateMaterialVersionRequest = useCallback(() => {
    const current = refs.versionRequest.current
    current.controller?.abort()
    const sequence = current.sequence + 1
    refs.versionRequest.current = { sequence, controller: null }
    return sequence
  }, [refs.versionRequest])
  const resetMaterialDetailVersionState = useCallback((preserveMode = false) => {
    invalidateMaterialVersionRequest()
    dispatchVersion({ type: 'reset', preserveMode })
  }, [dispatchVersion, invalidateMaterialVersionRequest])

  useEffect(() => () => {
    refs.detailRequest.current.controller?.abort()
    refs.versionRequest.current.controller?.abort()
  }, [refs.detailRequest, refs.versionRequest])

  function toggleMaterialDetailExpanded(key: string) {
    setters.setExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function closeMaterialDetailViewer(restoreFocus = true) {
    const trigger = refs.detailTrigger.current
    invalidateMaterialDetailRequest()
    setters.setViewer(null)
    setters.setExpandedKeys(new Set())
    resetMaterialDetailVersionState()
    refs.detailTrigger.current = null
    if (restoreFocus && trigger?.isConnected) {
      window.requestAnimationFrame(() => runtime.focusAfterStateUpdate(trigger))
    }
  }

  function startLearningFromMaterial() {
    const item = state.viewer?.item
    if (!item) return
    setters.setPendingLearningSource({
      sourceType: 'material',
      sourceId: item.id,
      sourceTitle: item.title?.trim() || item.value.trim().slice(0, 120) || `素材 #${item.id}`,
    })
    closeMaterialDetailViewer(false)
    navigation.openWorkspaceModule('memory')
  }

  function openLearningWorkspace() {
    closeMaterialDetailViewer(false)
    navigation.openWorkspaceModule('memory')
  }

  async function openMaterialDetailViewer(item: MaterialItem, trigger: HTMLElement | null, options?: { preserveMode?: boolean }) {
    // 素材 ID 相同的重试也使用独立代次，防止早期请求覆盖新详情。
    const requestSequence = invalidateMaterialDetailRequest()
    refs.detailTrigger.current = trigger
    resetMaterialDetailVersionState(options?.preserveMode === true)
    const cacheKey = materialDetailCacheKey(item)
    const cached = refs.cache.current.get(cacheKey)
    if (cached) {
      setters.setViewer({ ...cached, loading: false, errorMessage: undefined })
      setters.setExpandedKeys(new Set())
      return
    }

    // 纯文本详情也由服务端返回不可变来源快照。
    setters.setViewer({ item, assets: [], loading: true, errorMessage: undefined })
    setters.setExpandedKeys(new Set())
    const controller = new AbortController()
    refs.detailRequest.current = { sequence: requestSequence, controller }
    try {
      const detail = await backend.material.getMaterialDetail(item.id, { signal: controller.signal })
      if (controller.signal.aborted || refs.detailRequest.current.sequence !== requestSequence) return
      rememberMaterialDetail(refs.cache.current, materialDetailCacheKey(detail.item), detail)
      setters.setViewer({ ...detail, loading: false, errorMessage: undefined })
    } catch (error) {
      if (
        controller.signal.aborted
        || refs.detailRequest.current.sequence !== requestSequence
        || isBackendAbortError(error)
      ) return
      const message = errorMessage(error)
      setters.setViewer((current) =>
        current?.item.id === item.id ? { ...current, loading: false, errorMessage: message } : current,
      )
    } finally {
      if (refs.detailRequest.current.sequence === requestSequence) {
        refs.detailRequest.current = { sequence: requestSequence, controller: null }
      }
    }
  }

  function retryMaterialDetailViewer() {
    const item = state.viewer?.item
    if (!item) return
    void openMaterialDetailViewer(item, refs.detailTrigger.current)
  }

  const materialSectionRandomActions = createMaterialSectionRandomActions({
    browserMode: runtime.browserMode,
    applyData: runtime.applyData,
    setNotice: runtime.setNotice,
    exportTextFile: backend.file.exportTextFile,
    saveGenerationHistory: backend.generation.saveGenerationHistory,
    generateServerCandidateSelection: backend.random.generateServerCandidateSelection,
    loadMaterialDetail: backend.material.getMaterialDetail,
    openMaterialDetail: (item) => openMaterialDetailViewer(item, null),
    openRandomMode: () => setters.dispatchVersion({ type: 'setMode', mode: 'random' }),
  })

  async function loadMaterialDetailVersions(itemId = state.viewer?.item.id) {
    if (!itemId) return
    const requestSequence = invalidateMaterialVersionRequest()
    const controller = new AbortController()
    refs.versionRequest.current = { sequence: requestSequence, controller }
    setters.dispatchVersion({ type: 'loadStart' })
    try {
      const versions = await backend.material.loadMaterialVersions(itemId, versionLimit, { signal: controller.signal })
      if (controller.signal.aborted || refs.versionRequest.current.sequence !== requestSequence) return
      setters.dispatchVersion({ type: 'loadSuccess', versions })
    } catch (error) {
      if (
        controller.signal.aborted
        || refs.versionRequest.current.sequence !== requestSequence
        || isBackendAbortError(error)
      ) return
      setters.dispatchVersion({ type: 'loadError', message: errorMessage(error) })
    } finally {
      if (refs.versionRequest.current.sequence === requestSequence) {
        refs.versionRequest.current = { sequence: requestSequence, controller: null }
      }
    }
  }

  function changeMaterialDetailMode(mode: MaterialDetailMode) {
    setters.dispatchVersion({ type: 'setMode', mode })
    if (mode === 'versions' && state.viewer && !state.version.versions.length && !state.version.loading) {
      void loadMaterialDetailVersions(state.viewer.item.id)
    }
  }

  function selectMaterialVersion(versionId: number) {
    setters.dispatchVersion({ type: 'select', versionId })
  }

  function materialVersionRestoreDisabledReason(version: MaterialVersionEntry) {
    const snapshot = version.before
    if (!snapshot) return '这条记录没有变更前快照，不能恢复'
    if (snapshot.deletedAt) return '这个快照来自已删除状态，不能直接恢复'
    if (!state.viewer) return '素材详情未打开'
    if (state.viewer.loading) return '素材详情仍在读取'
    if (snapshot.id !== state.viewer.item.id) return '版本记录和当前素材不一致'
    const restoreAssetIds = (snapshot.assets ?? []).map((asset) => Number(asset.id)).filter(Boolean)
    const currentAssetIds = new Set(state.viewer.assets.map((asset) => asset.id))
    const missingAssetCount = restoreAssetIds.filter((assetId) => !currentAssetIds.has(assetId)).length
    if (missingAssetCount) return `旧版本引用的 ${missingAssetCount} 张图片已不在当前素材中，不能安全恢复`
    if (!materialVersionRestoreText(snapshot).trim() && !restoreAssetIds.length) return '旧版本没有可恢复内容'
    return null
  }

  function requestRestoreMaterialVersion(version: MaterialVersionEntry) {
    const reason = materialVersionRestoreDisabledReason(version)
    if (reason) {
      runtime.setNotice(reason)
      return
    }
    // 恢复会替换正文；复用全局确认，取消时不触发请求或使当前详情失效。
    void runtime.requestConfirm({
      dialogClassName: 'material-version-restore-dialog',
      eyebrow: '恢复素材版本',
      title: state.viewer?.item.title || version.before?.title || '素材',
      notice: '将使用这次变更前的快照恢复当前素材。',
      description: `${version.createdAt} · ${version.actorLabel || '本机操作'}`,
      confirmText: '恢复',
      onConfirm: () => restoreMaterialVersion(version),
    })
  }

  async function restoreMaterialVersion(version: MaterialVersionEntry) {
    if (restoringVersionRef.current || state.version.restoringVersionId !== null) return
    const reason = materialVersionRestoreDisabledReason(version)
    if (reason) {
      runtime.setNotice(reason)
      return
    }
    const snapshot = version.before
    if (!snapshot) return
    restoringVersionRef.current = true
    const detailRequestSequence = invalidateMaterialDetailRequest()
    setters.dispatchVersion({ type: 'restoreStart', versionId: version.id })
    try {
      await runtime.runAction(async () => {
        const result = await backend.material.restoreMaterialVersion(
          version.id,
          snapshot.id,
          state.viewer?.item.groupId ?? snapshot.groupId ?? state.selectedGroupId ?? null,
        )
        runtime.applyData(result.data)
        refs.cache.current.clear()
        const nextItem = result.data.items.find((item) => item.id === snapshot.id)
        if (!nextItem) {
          if (refs.detailRequest.current.sequence === detailRequestSequence) setters.setViewer(null)
          runtime.setNotice('版本已恢复，但素材已不在当前列表中')
          return
        }
        if (refs.detailRequest.current.sequence !== detailRequestSequence) return
        // 恢复成功后立即更换条目，避免详情回读期间展示旧正文。
        setters.setViewer({ item: nextItem, assets: [], loading: true, errorMessage: undefined })
        const controller = new AbortController()
        refs.detailRequest.current = { sequence: detailRequestSequence, controller }
        let detail: MaterialDetail
        try {
          detail = await backend.material.getMaterialDetail(nextItem.id, { signal: controller.signal })
        } catch (error) {
          if (
            controller.signal.aborted
            || refs.detailRequest.current.sequence !== detailRequestSequence
            || isBackendAbortError(error)
          ) return
          setters.setViewer({
            item: nextItem,
            assets: [],
            loading: false,
            errorMessage: errorMessage(error),
          })
          setters.setExpandedKeys(new Set())
          runtime.setNotice(`已恢复到 ${version.createdAt} 之前的版本，但详情读取失败，请重试`)
          return
        } finally {
          if (refs.detailRequest.current.sequence === detailRequestSequence) {
            refs.detailRequest.current = { sequence: detailRequestSequence, controller: null }
          }
        }
        if (refs.detailRequest.current.sequence !== detailRequestSequence) return
        setters.setViewer({ ...detail, loading: false, errorMessage: undefined })
        setters.setExpandedKeys(new Set())
        setters.dispatchVersion({ type: 'setMode', mode: 'versions' })
        await loadMaterialDetailVersions(nextItem.id)
        runtime.setNotice(`已恢复到 ${version.createdAt} 之前的版本`)
      })
    } finally {
      restoringVersionRef.current = false
      setters.dispatchVersion({ type: 'restoreEnd' })
    }
  }

  function editMaterialFromDetail() {
    const item = state.viewer?.item
    if (!item) return
    closeMaterialDetailViewer(false)
    beginMaterialEdit(item)
  }

  function beginMaterialEdit(item: MaterialItem) {
    // 单条编辑统一保留标题、正文与修订校验，避免纯文本退回行内编辑而丢失字段。
    void editor.openComplexMaterialEditor(item)
  }

  function handleMaterialDetailKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      closeMaterialDetailViewer()
      return
    }
    if (event.key !== 'Tab') return

    const dialog = refs.detailDialog.current
    const focusable = dialog ? focusableElements(dialog) : []
    if (!dialog || !focusable.length) {
      event.preventDefault()
      dialog?.focus()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (event.shiftKey && (!active || active === first || !dialog.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return {
    actions: {
      beginMaterialEdit,
      changeMaterialDetailMode,
      closeMaterialDetailViewer,
      editMaterialFromDetail,
      handleMaterialDetailKeyDown,
      loadMaterialDetailVersions,
      materialVersionRestoreDisabledReason,
      openLearningWorkspace,
      openMaterialDetailViewer,
      restoreMaterialVersion: requestRestoreMaterialVersion,
      retryMaterialDetailViewer,
      selectMaterialVersion,
      startLearningFromMaterial,
      toggleMaterialDetailExpanded,
    },
    materialSectionRandomActions,
    requests: {
      invalidateMaterialDetailRequest,
      invalidateMaterialVersionRequest,
      resetMaterialDetailVersionState,
    },
  }
}
