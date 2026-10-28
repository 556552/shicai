import {
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { MaterialAsset, MediaHistoryPayload } from '../resultTypes'
import {
  backgroundPaletteStyle,
  DEFAULT_BACKGROUND_ASSET_SUMMARY,
  type BackgroundAsset,
  type BackgroundAssetPage,
  type BackgroundAssetPatch,
  type BackgroundQueryPayload,
} from './backgrounds'
import {
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  resolveBackgroundRenderQuality,
} from './backgroundColorPipeline'
import { useBackgroundBackend } from './backendHooks'
import {
  BACKGROUND_ASSET_PAGE_SIZE,
  defaultBackgroundQuery,
} from './appStateHelpers'
import {
  MAX_COMPLEX_IMAGE_BATCH_ITEMS,
  errorMessage,
  randomId,
  type ConfirmAction,
} from './appSupport'
import {
  readFullscreenBackgroundMotionPreference,
  writeFullscreenBackgroundMotionPreference,
} from './appRuntime'
import {
  useCloseWhenInactive,
  useFullscreenBackgroundRuntime,
  useLatestValueRef,
} from './useAppEnvironment'
import { buildResultAmbientVisual, type AmbientPalette } from './visualIdentity'
import { DEFAULT_FULLSCREEN_FALLBACK_PALETTE, createFullscreenFallbackGradient, type FullscreenPaletteSource } from './fullscreenBackgroundDefaults'
import { subscribeServerChanges } from '../serverEvents'
import type { BackgroundLibraryActions } from './backgroundLibraryActions'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import {
  backgroundSelectionMatches,
  readBackgroundSelection,
  writeBackgroundSelection,
  type BackgroundSelection,
} from './backgroundPreferences'

type BackgroundPageState = Pick<BackgroundAssetPage, 'total' | 'limit' | 'offset' | 'hasMore' | 'nextCursor'>

type UseBackgroundLibraryOptions = {
  /** 中文注释：系统设置「个性化」页签是否可见——背景面板并入设置后的加载与守卫判据。 */
  personalizationActive: boolean
  groupName?: string | null
  /** 仅配置全屏无图来源，已选图片及其取色仍然优先。 */
  fullscreenFallbackPalette?: AmbientPalette
  fullscreenFallbackGradient?: string
  paletteSource?: FullscreenPaletteSource
  isResultFullscreen: boolean
  maxBackgroundUploadFiles?: number
  onNotice: (message: string) => void
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  resultCount: number
  resultHistoryId?: number
  resultMediaAssets: MaterialAsset[]
  resultMediaPayload: MediaHistoryPayload | null
  resultSourceLabel?: string | null
  resultText: string
  statusOk: boolean
}

type LoadBackgroundOptions = {
  append?: boolean
  cursor?: string
  offset?: number
  query?: BackgroundQueryPayload
}

export type BackgroundRequestOutcome = 'applied' | 'failed' | 'skipped' | 'stale'

export function createLatestRequestGate() {
  let latestRequestId = 0
  return {
    begin() {
      latestRequestId += 1
      return latestRequestId
    },
    invalidate() {
      latestRequestId += 1
    },
    isCurrent(requestId: number) {
      return requestId === latestRequestId
    },
  }
}

export function releaseFailedBackgroundSeed(
  currentSeed: string,
  requestedSeed: string,
  outcome: BackgroundRequestOutcome,
) {
  return outcome === 'failed' && currentSeed === requestedSeed ? '' : currentSeed
}

export function mergeBackgroundAssetList(current: BackgroundAsset[], asset: BackgroundAsset) {
  return current.some((item) => item.id === asset.id)
    ? current.map((item) => (item.id === asset.id ? asset : item))
    : [asset, ...current]
}

export function mergeBackgroundAssetPage(
  current: BackgroundAsset[],
  items: BackgroundAsset[],
  append = false,
) {
  if (!append) return items
  const existingIds = new Set(current.map((asset) => asset.id))
  return [...current, ...items.filter((asset) => !existingIds.has(asset.id))]
}

export function patchBackgroundQuery(
  current: BackgroundQueryPayload,
  patch: Partial<BackgroundQueryPayload>,
) {
  return {
    ...current,
    ...patch,
    limit: BACKGROUND_ASSET_PAGE_SIZE,
    offset: 0,
    cursor: undefined,
  }
}

export function createFullscreenBackgroundSeed(
  ambientKey: string,
  historyId: number | undefined,
  resultCount: number,
) {
  return ['fullscreen-background', ambientKey, historyId ?? '', resultCount].join(':')
}

export function useBackgroundLibrary({
  personalizationActive,
  groupName,
  fullscreenFallbackPalette = DEFAULT_FULLSCREEN_FALLBACK_PALETTE,
  fullscreenFallbackGradient,
  paletteSource = 'preset',
  isResultFullscreen,
  maxBackgroundUploadFiles = MAX_COMPLEX_IMAGE_BATCH_ITEMS,
  onNotice,
  requestConfirm,
  resultCount,
  resultHistoryId,
  resultMediaAssets,
  resultMediaPayload,
  resultSourceLabel,
  resultText,
  statusOk,
}: UseBackgroundLibraryOptions) {
  const backgroundBackend = useBackgroundBackend()
  const [assets, setAssets] = useState<BackgroundAsset[]>([])
  const [page, setPage] = useState<BackgroundPageState | null>(null)
  const [summary, setSummary] = useState(DEFAULT_BACKGROUND_ASSET_SUMMARY)
  const [query, setQuery] = useState<BackgroundQueryPayload>(defaultBackgroundQuery)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [detailAsset, setDetailAsset] = useState<BackgroundAsset | null>(null)
  const [fullscreenBackground, setFullscreenBackground] = useState<BackgroundAsset | null>(null)
  const [motionEnabled, setMotionEnabled] = useState(readFullscreenBackgroundMotionPreference)
  const [selection, setSelection] = useState(() => readBackgroundSelection(offlineQueueScope()))
  const [picking, setPicking] = useState(false)
  const scopeRef = useRef(offlineQueueScope())
  const selectionRef = useLatestValueRef(selection)
  const [renderEnvironment, viewportFallback] = useFullscreenBackgroundRuntime()
  const libraryTriggerRef = useRef<HTMLElement | null>(null)
  const pickedSeedRef = useRef('')
  const uploadInFlightRef = useRef(false)
  const assetsLengthRef = useLatestValueRef(assets.length)
  const [loadRequestGate] = useState(createLatestRequestGate)
  const [pickRequestGate] = useState(createLatestRequestGate)

  const resultAmbientVisual = useMemo(
    () => buildResultAmbientVisual({
      groupName,
      resultText,
      resultCount,
      payload: resultMediaPayload,
      assets: resultMediaAssets,
      sourceLabel: resultSourceLabel,
    }),
    [groupName, resultCount, resultMediaAssets, resultMediaPayload, resultSourceLabel, resultText],
  )
  const fullscreenSeed = useMemo(
    () => createFullscreenBackgroundSeed(resultAmbientVisual.key, resultHistoryId, resultCount),
    [resultAmbientVisual.key, resultCount, resultHistoryId],
  )
  const motionActive = isResultFullscreen && motionEnabled && !viewportFallback && !libraryOpen
  // 图片取色优先；无图可用产品预设或显式选择原来的结果配色，结果 seed 保持不变。
  const fallbackPalette = paletteSource === 'result' ? resultAmbientVisual.palette : fullscreenFallbackPalette
  const fullscreenPalette = fullscreenBackground?.palette ?? fallbackPalette
  const fallbackGradient = useMemo(
    () => fullscreenFallbackGradient?.trim() || createFullscreenFallbackGradient(fallbackPalette),
    [fallbackPalette, fullscreenFallbackGradient],
  )
  const renderProfile = useMemo(
    () => createBackgroundRenderProfile(fullscreenPalette, renderEnvironment),
    [fullscreenPalette, renderEnvironment],
  )
  const className = useMemo(
    () => `result-fullscreen ${backgroundRenderProfileClassName(renderProfile)}`,
    [renderProfile],
  )
  const style = useMemo(
    () => ({
      ...backgroundPaletteStyle(fullscreenPalette),
      ...backgroundRenderProfileStyle(renderProfile),
    }),
    [fullscreenPalette, renderProfile],
  )
  const quality = useMemo(
    () => resolveBackgroundRenderQuality(renderEnvironment, motionActive),
    [motionActive, renderEnvironment],
  )

  const mergeAsset = useCallback((asset: BackgroundAsset) => {
    setAssets((current) => mergeBackgroundAssetList(current, asset))
    setFullscreenBackground((current) => (current?.id === asset.id ? asset : current))
    setDetailAsset((current) => (current?.id === asset.id ? asset : current))
  }, [])

  const loadAssets = useCallback(async (quiet = false, options: LoadBackgroundOptions = {}) => {
    if (!statusOk) return
    const requestId = loadRequestGate.begin()
    const scope = scopeRef.current
    const isCurrent = () => loadRequestGate.isCurrent(requestId) && scope === offlineQueueScope()
    const nextQuery = options.query ?? query
    const offset = options.offset ?? (options.append ? assetsLengthRef.current : 0)
    setLoading(true)
    setLoadError(null)
    try {
      const nextPage = await backgroundBackend.listBackgroundAssets({
        ...nextQuery,
        limit: BACKGROUND_ASSET_PAGE_SIZE,
        offset,
        ...(options.cursor ? { cursor: options.cursor } : {}),
      })
      if (!isCurrent()) return
      setAssets((current) => mergeBackgroundAssetPage(current, nextPage.items, options.append))
      setPage({
        total: nextPage.total,
        limit: nextPage.limit,
        offset: nextPage.offset,
        hasMore: nextPage.hasMore,
        nextCursor: nextPage.nextCursor,
      })
      setSummary(nextPage.summary ?? DEFAULT_BACKGROUND_ASSET_SUMMARY)
      setFullscreenBackground((current) => (
        current ? nextPage.items.find((asset) => asset.id === current.id) ?? current : current
      ))
      setDetailAsset((current) => (
        current ? nextPage.items.find((asset) => asset.id === current.id) ?? current : current
      ))
    } catch (error) {
      if (isCurrent()) {
        const message = errorMessage(error)
        // 静默刷新只省略全局通知，保留局部错误，避免读取失败被误判为空库。
        setLoadError(message)
        if (!quiet) onNotice(message)
      }
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [assetsLengthRef, backgroundBackend, loadRequestGate, onNotice, query, statusOk])

  const saveSelection = useCallback((next: BackgroundSelection | null) => {
    selectionRef.current = next
    setSelection(next)
    writeBackgroundSelection(scopeRef.current, next)
  }, [selectionRef])

  const selectBackground = useCallback((asset: BackgroundAsset) => {
    if (!statusOk) return
    // 手动选择与 enabled/weight 的随机池资格分离，且取消仍在途的自动随机响应。
    pickRequestGate.invalidate()
    pickedSeedRef.current = ''
    saveSelection({ id: asset.id, contentHash: asset.contentHash })
    setFullscreenBackground(asset)
    setPicking(false)
  }, [pickRequestGate, saveSelection, statusOk])

  const pick = useCallback(async (forceRandom = false): Promise<BackgroundRequestOutcome> => {
    if (!statusOk) return 'skipped'
    const requestId = pickRequestGate.begin()
    const scope = scopeRef.current
    const fixedSelection = forceRandom ? null : selectionRef.current
    const isCurrent = () => pickRequestGate.isCurrent(requestId) && scope === offlineQueueScope()
    setPicking(true)
    try {
      const asset = fixedSelection
        ? await backgroundBackend.getBackgroundAsset(fixedSelection.id)
        : await backgroundBackend.pickBackgroundAsset(
            forceRandom ? `${fullscreenSeed}:${randomId()}` : fullscreenSeed,
            fullscreenBackground?.id ?? null,
          )
      if (!isCurrent()) return 'stale'
      if (fixedSelection && !backgroundSelectionMatches(fixedSelection, asset)) {
        // 删除、恢复备份后 ID 复用或内容失效时，不把另一张图片当成原先的固定选图。
        saveSelection(null)
        setFullscreenBackground(null)
        pickedSeedRef.current = ''
        onNotice('原选背景已失效，已恢复随机背景')
        return 'applied'
      }
      if (forceRandom) {
        saveSelection(null)
        pickedSeedRef.current = fullscreenSeed
      }
      setFullscreenBackground(asset)
      if (asset) mergeAsset(asset)
      return 'applied'
    } catch (error) {
      if (!isCurrent()) return 'stale'
      onNotice(errorMessage(error))
      // 暂时断网不清除固定选择；下次进入全屏或刷新可重试。
      return 'failed'
    } finally {
      if (isCurrent()) setPicking(false)
    }
  }, [backgroundBackend, fullscreenBackground, fullscreenSeed, mergeAsset, onNotice, pickRequestGate, saveSelection, selectionRef, statusOk])

  const openLibrary = useCallback((event?: ReactMouseEvent<HTMLElement>) => {
    libraryTriggerRef.current = event?.currentTarget
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setLibraryOpen(true)
  }, [])
  const getLibraryTrigger = useCallback(() => libraryTriggerRef.current, [])

  const updateQuery = useCallback((patch: Partial<BackgroundQueryPayload>) => {
    setQuery((current) => patchBackgroundQuery(current, patch))
  }, [])

  const loadMore = useCallback(() => {
    if (!page?.hasMore || loading) return
    void loadAssets(false, { append: true, offset: page.offset + page.limit, cursor: page.nextCursor ?? undefined })
  }, [loadAssets, loading, page])

  const runLibraryAction = useCallback(async <Result,>(action: (actions: BackgroundLibraryActions) => Promise<Result>) => {
    const scope = scopeRef.current
    const isCurrent = () => scope === offlineQueueScope()
    try {
      // 导入、取色与素材写入只在背景库操作时加载，不增加业务首屏依赖。
      const { createBackgroundLibraryActions } = await import('./backgroundLibraryActions')
      if (!isCurrent()) return
      return await action(createBackgroundLibraryActions({
        backend: backgroundBackend,
        isCurrent,
        cancelPendingPick: () => { pickRequestGate.invalidate(); setPicking(false) },
        maxUploadFiles: maxBackgroundUploadFiles,
        mergeAsset,
        onNotice,
        refresh: () => loadAssets(true, { offset: 0 }),
        pickedSeedRef,
        saveSelection,
        selectionRef,
        setAssets,
        setDetailAsset,
        setFullscreenBackground,
      }))
    } catch (error) {
      if (isCurrent()) onNotice(errorMessage(error))
    }
  }, [backgroundBackend, loadAssets, maxBackgroundUploadFiles, mergeAsset, onNotice, pickRequestGate, saveSelection, selectionRef])

  const uploadFiles = useCallback(async (files: File[]) => {
    if (!files.length || uploadInFlightRef.current) return
    // 必须在 import 的第一次 await 前封闭连续粘贴间隙。
    uploadInFlightRef.current = true
    const scope = scopeRef.current
    setUploading(true)
    try {
      await runLibraryAction((actions) => actions.uploadFiles(files))
    } finally {
      if (scope === offlineQueueScope()) {
        uploadInFlightRef.current = false
        setUploading(false)
      }
    }
  }, [runLibraryAction])

  const updateAsset = useCallback((asset: BackgroundAsset, patch: BackgroundAssetPatch) => (
    runLibraryAction((actions) => actions.updateAsset(asset, patch))
  ), [runLibraryAction])

  const deleteAsset = useCallback(async (asset: BackgroundAsset) => (
    Boolean(await runLibraryAction((actions) => actions.deleteAsset(asset)))
  ), [runLibraryAction])

  const requestDelete = useCallback((asset: BackgroundAsset) => {
    void requestConfirm({
      dialogClassName: 'background-delete-dialog',
      eyebrow: '删除背景图',
      title: '删除背景图',
      description: '确认删除这张背景图？如果它正在作为当前背景使用，会同时取消当前背景选择。',
      confirmText: '删除',
      danger: true,
      onConfirm: () => deleteAsset(asset),
    })
  }, [deleteAsset, requestConfirm])

  const refreshAfterRestore = useCallback(async () => {
    pickRequestGate.invalidate()
    pickedSeedRef.current = ''
    saveSelection(null)
    setAssets([])
    setPage(null)
    setLoadError(null)
    setSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
    setFullscreenBackground(null)
    setDetailAsset(null)
    await loadAssets(true, { offset: 0, query })
  }, [loadAssets, pickRequestGate, query, saveSelection])

  const updateMotion = useCallback((enabled: boolean) => {
    setMotionEnabled(enabled)
    writeFullscreenBackgroundMotionPreference(enabled)
  }, [])

  useEffect(() => {
    const resetScope = () => {
      const scope = offlineQueueScope()
      if (scope === scopeRef.current) return
      writeBackgroundSelection(scopeRef.current, null)
      scopeRef.current = scope
      loadRequestGate.invalidate()
      pickRequestGate.invalidate()
      pickedSeedRef.current = ''
      uploadInFlightRef.current = false
      selectionRef.current = readBackgroundSelection(scope)
      setSelection(selectionRef.current)
      setAssets([])
      setPage(null)
      setLoadError(null)
      setSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
      setFullscreenBackground(null)
      setDetailAsset(null)
      setLibraryOpen(false)
      setLoading(false)
      setPicking(false)
      setUploading(false)
    }
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, resetScope)
    return () => window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, resetScope)
  }, [loadRequestGate, pickRequestGate, selectionRef])

  useEffect(() => {
    if (statusOk) return
    loadRequestGate.invalidate()
    pickRequestGate.invalidate()
    const timer = window.setTimeout(() => {
      setAssets([])
      setPage(null)
      setLoadError(null)
      setSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
      setLoading(false)
      setPicking(false)
      setFullscreenBackground(null)
      setDetailAsset(null)
      pickedSeedRef.current = ''
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadRequestGate, pickRequestGate, statusOk])

  useCloseWhenInactive(
    isResultFullscreen || personalizationActive,
    libraryOpen,
    setLibraryOpen,
  )

  useEffect(() => {
    if (!statusOk) return
    if (!personalizationActive && !libraryOpen) return
    const timer = window.setTimeout(() => {
      void loadAssets(true, { offset: 0, query })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [personalizationActive, libraryOpen, loadAssets, query, statusOk])

  useEffect(() => {
    if (!statusOk || (!personalizationActive && !libraryOpen && !isResultFullscreen)) return
    let refreshTimer = 0
    const unsubscribe = subscribeServerChanges(['backgrounds'], () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        if (personalizationActive || libraryOpen) void loadAssets(true, { offset: 0, query })
        if (selectionRef.current) void pick()
      }, 100)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(refreshTimer)
    }
  }, [isResultFullscreen, libraryOpen, loadAssets, personalizationActive, pick, query, selectionRef, statusOk])

  useEffect(() => {
    if (!statusOk || (!isResultFullscreen && !personalizationActive && !libraryOpen)) {
      pickedSeedRef.current = ''
      return
    }
    if (selection && backgroundSelectionMatches(selection, fullscreenBackground)) return
    if (!selection && (!isResultFullscreen || !resultText)) return
    const seed = selection ? `selected-background:${selection.id}:${selection.contentHash}` : fullscreenSeed
    if (pickedSeedRef.current === seed) return
    pickedSeedRef.current = seed
    void pick().then((outcome) => {
      pickedSeedRef.current = releaseFailedBackgroundSeed(pickedSeedRef.current, seed, outcome)
    })
  }, [fullscreenBackground, fullscreenSeed, isResultFullscreen, libraryOpen, personalizationActive, pick, resultText, selection, statusOk])

  return {
    assets,
    className,
    detailAsset,
    enabledCount: summary.enabledCount,
    fallbackGradient,
    fullscreenBackground,
    libraryOpen,
    loadError,
    loading: loading || picking,
    motionActive,
    motionEnabled,
    page,
    quality,
    query,
    renderProfile,
    resultAmbientVisual,
    selectionMode: selection ? 'fixed' as const : 'random' as const,
    style,
    summary,
    totalCount: summary.total || page?.total || assets.length,
    uploading,
    viewportFallback,
    weightTotal: summary.totalWeight,
    loadAssets,
    loadMore,
    getLibraryTrigger,
    openLibrary,
    pick,
    refreshAfterRestore,
    deleteAsset,
    requestDelete,
    setDetailAsset,
    selectBackground,
    setLibraryOpen,
    updateAsset,
    updateMotion,
    updateQuery,
    uploadFiles,
  }
}
