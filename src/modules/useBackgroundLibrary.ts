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
  optimizedImageUpload,
  randomId,
  validateMaterialImages,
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
import { buildResultAmbientVisual, resolveAmbientImagePalette } from './visualIdentity'
import { subscribeServerChanges } from '../serverEvents'

type BackgroundPageState = Pick<BackgroundAssetPage, 'total' | 'limit' | 'offset' | 'hasMore' | 'nextCursor'>

type UseBackgroundLibraryOptions = {
  /** 中文注释：系统设置「个性化」页签是否可见——背景面板并入设置后的加载与守卫判据。 */
  personalizationActive: boolean
  groupName?: string | null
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

export function validateBackgroundUploadFiles(files: File[], maxFiles = MAX_COMPLEX_IMAGE_BATCH_ITEMS) {
  const configuredMax = Math.trunc(Number(maxFiles))
  const safeMaxFiles = Math.min(1_000, Number.isSafeInteger(configuredMax) && configuredMax > 0 ? configuredMax : 1)
  // 允许前部坏文件被过滤后继续补足有效配额，同时限制一次选择对校验和告警内存的占用。
  const inspectionLimit = Math.min(files.length, Math.max(safeMaxFiles, Math.min(1_000, safeMaxFiles * 4)))
  const result = validateMaterialImages(files.slice(0, inspectionLimit))
  const accepted = result.accepted.slice(0, safeMaxFiles)
  const validOverflow = result.accepted.length - accepted.length
  const uninspected = files.length - inspectionLimit
  return {
    accepted,
    warning: [
      result.warning,
      validOverflow > 0 ? `单次最多导入 ${safeMaxFiles} 张，已跳过其余 ${validOverflow} 张有效图片` : '',
      uninspected > 0 ? `为控制校验开销，另有 ${uninspected} 张未检查` : '',
    ].filter(Boolean).join('；'),
  }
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
  const [uploading, setUploading] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [detailAsset, setDetailAsset] = useState<BackgroundAsset | null>(null)
  const [fullscreenBackground, setFullscreenBackground] = useState<BackgroundAsset | null>(null)
  const [motionEnabled, setMotionEnabled] = useState(readFullscreenBackgroundMotionPreference)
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
  const fullscreenPalette = fullscreenBackground?.palette ?? resultAmbientVisual.palette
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
    const nextQuery = options.query ?? query
    const offset = options.offset ?? (options.append ? assetsLengthRef.current : 0)
    setLoading(true)
    try {
      const nextPage = await backgroundBackend.listBackgroundAssets({
        ...nextQuery,
        limit: BACKGROUND_ASSET_PAGE_SIZE,
        offset,
        ...(options.cursor ? { cursor: options.cursor } : {}),
      })
      if (!loadRequestGate.isCurrent(requestId)) return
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
      if (loadRequestGate.isCurrent(requestId) && !quiet) onNotice(errorMessage(error))
    } finally {
      if (loadRequestGate.isCurrent(requestId)) setLoading(false)
    }
  }, [assetsLengthRef, backgroundBackend, loadRequestGate, onNotice, query, statusOk])

  const pick = useCallback(async (forceRandom = false): Promise<BackgroundRequestOutcome> => {
    if (!statusOk) return 'skipped'
    const requestId = pickRequestGate.begin()
    try {
      const asset = await backgroundBackend.pickBackgroundAsset(
        forceRandom ? `${fullscreenSeed}:${randomId()}` : fullscreenSeed,
        fullscreenBackground?.id ?? null,
      )
      if (!pickRequestGate.isCurrent(requestId)) return 'stale'
      setFullscreenBackground(asset)
      if (asset) mergeAsset(asset)
      return 'applied'
    } catch (error) {
      if (!pickRequestGate.isCurrent(requestId)) return 'stale'
      onNotice(errorMessage(error))
      setFullscreenBackground(null)
      return 'failed'
    }
  }, [backgroundBackend, fullscreenBackground, fullscreenSeed, mergeAsset, onNotice, pickRequestGate, statusOk])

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

  const uploadFiles = useCallback(async (files: File[]) => {
    const { accepted: imageFiles, warning } = validateBackgroundUploadFiles(files, maxBackgroundUploadFiles)
    if (warning) onNotice(warning)
    if (!imageFiles.length || uploadInFlightRef.current) return
    // 原生粘贴事件可能连续触发；同步 ref 用来封闭 loading 状态更新前的间隙。
    uploadInFlightRef.current = true
    setUploading(true)
    try {
      const uploaded: BackgroundAsset[] = []
      for (const file of imageFiles) {
        const image = await optimizedImageUpload(file)
        const paletteSource = image.thumbnailDataBase64 || image.dataBase64
        const palette = await resolveAmbientImagePalette(paletteSource).catch(() => null)
        const asset = await backgroundBackend.uploadBackgroundAsset({
          title: file.name.replace(/\.[^.]+$/, ''),
          image,
          palette,
          motionPreset: 'soft',
        })
        uploaded.push(asset)
        mergeAsset(asset)
      }
      if (!fullscreenBackground && uploaded[0]) setFullscreenBackground(uploaded[0])
      await loadAssets(true, { offset: 0 })
      onNotice(`已导入背景图 ${uploaded.length} 张`)
    } catch (error) {
      onNotice(errorMessage(error))
    } finally {
      uploadInFlightRef.current = false
      setUploading(false)
    }
  }, [backgroundBackend, fullscreenBackground, loadAssets, maxBackgroundUploadFiles, mergeAsset, onNotice])

  const updateAsset = useCallback(async (asset: BackgroundAsset, patch: BackgroundAssetPatch) => {
    try {
      const updated = await backgroundBackend.updateBackgroundAsset(asset.id, patch)
      mergeAsset(updated)
      void loadAssets(true, { offset: 0 })
    } catch (error) {
      onNotice(errorMessage(error))
    }
  }, [backgroundBackend, loadAssets, mergeAsset, onNotice])

  const deleteAsset = useCallback(async (asset: BackgroundAsset) => {
    try {
      const result = await backgroundBackend.deleteBackgroundAsset(asset.id)
      setAssets((current) => current.filter((item) => item.id !== asset.id))
      setFullscreenBackground((current) => (current?.id === asset.id ? null : current))
      setDetailAsset((current) => (current?.id === asset.id ? null : current))
      void loadAssets(true, { offset: 0 })
      onNotice(result.message)
      return true
    } catch (error) {
      onNotice(errorMessage(error))
      return false
    }
  }, [backgroundBackend, loadAssets, onNotice])

  const requestDelete = useCallback((asset: BackgroundAsset) => {
    void requestConfirm({
      eyebrow: '删除背景图',
      title: asset.title || asset.fileName,
      description: '确认删除这张背景图？如果它正在作为当前背景使用，会同时取消当前背景选择。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteAsset(asset),
    })
  }, [deleteAsset, requestConfirm])

  const refreshAfterRestore = useCallback(async () => {
    setAssets([])
    setPage(null)
    setSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
    setFullscreenBackground(null)
    setDetailAsset(null)
    await loadAssets(true, { offset: 0, query })
  }, [loadAssets, query])

  const updateMotion = useCallback((enabled: boolean) => {
    setMotionEnabled(enabled)
    writeFullscreenBackgroundMotionPreference(enabled)
  }, [])

  useEffect(() => {
    if (statusOk) return
    loadRequestGate.invalidate()
    pickRequestGate.invalidate()
    const timer = window.setTimeout(() => {
      setAssets([])
      setPage(null)
      setSummary(DEFAULT_BACKGROUND_ASSET_SUMMARY)
      setLoading(false)
      setFullscreenBackground(null)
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
    if (!statusOk || (!personalizationActive && !libraryOpen)) return
    let refreshTimer = 0
    const unsubscribe = subscribeServerChanges(['backgrounds'], () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => void loadAssets(true, { offset: 0, query }), 100)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(refreshTimer)
    }
  }, [libraryOpen, loadAssets, personalizationActive, query, statusOk])

  useEffect(() => {
    if (!isResultFullscreen || !statusOk || !resultText) return
    if (fullscreenBackground) return
    if (pickedSeedRef.current === fullscreenSeed) return
    pickedSeedRef.current = fullscreenSeed
    void pick().then((outcome) => {
      pickedSeedRef.current = releaseFailedBackgroundSeed(
        pickedSeedRef.current,
        fullscreenSeed,
        outcome,
      )
    })
  }, [fullscreenBackground, fullscreenSeed, isResultFullscreen, pick, resultText, statusOk])

  return {
    assets,
    className,
    detailAsset,
    enabledCount: summary.enabledCount,
    fullscreenBackground,
    libraryOpen,
    loading,
    motionActive,
    motionEnabled,
    page,
    quality,
    query,
    renderProfile,
    resultAmbientVisual,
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
    requestDelete,
    setDetailAsset,
    setFullscreenBackground,
    setLibraryOpen,
    updateAsset,
    updateMotion,
    updateQuery,
    uploadFiles,
  }
}
