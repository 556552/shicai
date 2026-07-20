import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MoreHorizontal,
  X,
} from 'lucide-react'
import {
  Component,
  lazy,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  Suspense,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  buildDisplayItem,
  buildPendingDisplayItem,
  displayModeLabel,
  normalizeDisplayConfig,
  resolveResultDisplayMode,
  shouldRenderMarkdownDisplay,
  visibleRawText,
  type DisplayInput,
  type DisplayItem,
  type DisplayMarkdownConfig,
  type MaterialGroupDisplayConfig,
  type DisplayReaderConfig,
  type ResultItemDisplayMode,
  type ResultDisplayMode,
} from './displayEngine'
import {
  buildVirtualOffsets,
  displayCacheKey,
  displayInputsCacheKey,
  displayWorkerTimeoutMs,
  findVirtualIndex,
  normalizeDisplayWorkerResponse,
  type DisplayWorkerResponse,
} from './displayRuntime'
import { imageViewerStepIndex, isImageViewerMaterialBoundary } from './imageViewerNavigation'
import { materialAssetImageSrc } from './modules/appSupport'
import {
  type MaterialAsset,
  type MediaHistoryPayload,
  type PreviewImage,
  type ImageViewerState,
  RESULT_DENSITY_OPTIONS,
  type ResultDensity,
} from './resultTypes'
import {
  DialogPortal,
  NativeButton,
  NativeEmptyState,
  NativePopover,
  NativeSegmentedControl,
  NativeSelectField
} from './ui/native'

const DISPLAY_CACHE_LIMIT = 1600
const VIRTUAL_RESULT_THRESHOLD = 30
const VIRTUAL_OVERSCAN = 8
const DISPLAY_WORKER_THRESHOLD = 60
const DISPLAY_WORKER_FIRST_BATCH = 32
const DISPLAY_WORKER_BATCH_SIZE = 80
const DISPLAY_WORKER_TIMEOUT_MS = 4000
const FAILED_IMAGE_SRC_CACHE_LIMIT = 300
const IMAGE_VIEWER_SWIPE_MIN_DISTANCE = 52
const IMAGE_VIEWER_SWIPE_AXIS_RATIO = 1.2
const failedImageSrcCache = new Set<string>()
const emptyVirtualHeights = new Map<number, number>()
const LazyMarkdownDisplay = lazy(() =>
  import('./MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)

export function ResultDensityToggle({
  density,
  onChange,
}: {
  density: ResultDensity
  onChange: (density: ResultDensity) => void
}) {
  return (
    <NativeSegmentedControl
      className="result-density-toggle"
      label="结果密度"
      onChange={onChange}
      options={RESULT_DENSITY_OPTIONS}
      value={density}
    />
  )
}

export function ResultDisplayModeToggle({
  label = '展示方式',
  mode,
  onChange,
}: {
  label?: string
  mode: ResultDisplayMode
  onChange: (mode: ResultDisplayMode) => void
}) {
  return (
    <NativeSelectField
      aria-label="结果展示方式"
      className="result-display-mode"
      label={label}
      onChange={onChange}
      options={(['auto', 'card', 'list', 'table', 'raw'] as const).map(
        (value) => ({
        value,
        label: displayModeLabel(value),
      }))}
      title="结果展示方式"
      value={mode}
    />
  )
}

export function LoadMoreButton({
  hiddenCount,
  pageSize,
  onLoad,
}: {
  hiddenCount: number
  pageSize: number
  onLoad: () => void
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const nextCount = Math.min(pageSize, hiddenCount)
  const lastAutoLoadKeyRef = useRef('')

  useEffect(() => {
    if (hiddenCount <= 0) {
      lastAutoLoadKeyRef.current = ''
      return
    }

    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    const autoLoadKey = `${hiddenCount}:${nextCount}`
    const loadNextPage = () => {
      if (lastAutoLoadKeyRef.current === autoLoadKey) return
      lastAutoLoadKeyRef.current = autoLoadKey
      onLoad()
    }
    const scrollRoot = node.closest('.result-fullscreen-stream, .media-result-box, .text-result-preview')
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadNextPage()
      },
      { root: scrollRoot, rootMargin: '360px 0px', threshold: 0 },
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [hiddenCount, nextCount, onLoad])

  if (hiddenCount <= 0) return null

  return (
    <div ref={sentinelRef} className="load-more-button load-more-sentinel" role="status" aria-live="polite">
      自动加载 {nextCount} 条
    </div>
  )
}

export function MediaResultGrid({
  payload,
  assets,
  visibleLimit,
  density = 'comfortable',
  displayMode = 'auto',
  displayConfig = null,
  displayConfigs = new Map<number, MaterialGroupDisplayConfig>(),
  expandedKeys = new Set<string>(),
  fullscreen = false,
  showMediaDetails = true,
  showDiagnostics = false,
  onFeedback,
  onCopyDisplay,
  onToggleExpanded,
  onOpenImage,
}: {
  payload: MediaHistoryPayload
  assets: MaterialAsset[]
  visibleLimit: number
  density?: ResultDensity
  displayMode?: ResultDisplayMode
  displayConfig?: MaterialGroupDisplayConfig | null
  displayConfigs?: Map<number, MaterialGroupDisplayConfig>
  expandedKeys?: Set<string>
  fullscreen?: boolean
  showMediaDetails?: boolean
  showDiagnostics?: boolean
  onFeedback?: (display: DisplayItem) => void
  onCopyDisplay?: (display: DisplayItem) => void
  onToggleExpanded?: (key: string, display?: DisplayItem) => void
  onOpenImage?: (images: PreviewImage[], index: number) => void
}) {
  const entrySources = useMemo(() => {
    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    const assetsByItemId = new Map<number, MaterialAsset[]>()
    assets.forEach((asset) => {
      const current = assetsByItemId.get(asset.itemId) ?? []
      current.push(asset)
      assetsByItemId.set(asset.itemId, current)
    })

    return payload.sequence.slice(0, visibleLimit).map((itemId, index) => {
      const item = payload.items[String(itemId)] ?? null
      if (!item) {
        return {
          itemId,
          index,
          item,
          displayInput: {
            id: `media-${index}-${itemId}`,
            index,
            missing: true,
            config: displayConfig,
          } satisfies DisplayInput,
          assetSlots: [],
          itemAssets: [],
          availableImageCount: 0,
        }
      }

      const payloadAssetSlots = item.assetIds.map((assetId) => assetMap.get(assetId) ?? null)
      const fallbackAssetSlots = assetsByItemId.get(itemId) ?? []
      const assetSlots =
        payloadAssetSlots.length && payloadAssetSlots.some((asset) => materialAssetImageSrc(asset))
          ? payloadAssetSlots
          : fallbackAssetSlots
      const itemAssets = assetSlots.filter((asset): asset is MaterialAsset => Boolean(asset))
      const availableImageCount = assetSlots.filter((asset) => materialAssetImageSrc(asset)).length

      return {
        itemId,
        index,
        item,
        displayInput: {
          id: `material:${itemId}`,
          index,
          title: item.title,
          text: item.text || itemAssets[0]?.fileName || '',
          itemType: item.itemType,
          assetCount: assetSlots.length,
          config: item.groupId ? displayConfigs.get(item.groupId) ?? displayConfig : displayConfig,
        } satisfies DisplayInput,
        assetSlots,
        itemAssets,
        availableImageCount,
      }
    })
  }, [assets, displayConfig, displayConfigs, payload.items, payload.sequence, visibleLimit])
  const displayInputs = useMemo(() => entrySources.map((source) => source.displayInput), [entrySources])
  const displayInputKey = useMemo(() => displayInputsCacheKey(displayInputs), [displayInputs])
  const displayItems = useDisplayItems(displayInputs)
  const resultImages: PreviewImage[] = []
  const entryModels = entrySources.map((source, sourceIndex) => {
    const display = displayItems[sourceIndex] ?? buildPendingDisplayItem(source.displayInput)
    let itemImageIndex = 0
    const imageIndexes = source.assetSlots.map((asset) => {
      if (!asset) return -1
      const src = materialAssetImageSrc(asset, 'full')
      if (!src) return -1
      const imageIndex = resultImages.length
      const currentItemImageIndex = itemImageIndex
      itemImageIndex += 1
      resultImages.push({
        src,
        thumbnailSrc: materialAssetImageSrc(asset, 'thumbnail') || src,
        fileName: asset.fileName,
        fileSize: asset.fileSize,
        caption: `${source.index + 1}. ${display.title || asset.fileName}`,
        resultIndex: source.index,
        imageIndex: currentItemImageIndex,
        imageCount: source.availableImageCount,
      })
      return imageIndex
    })

    return {
      ...source,
      display,
      imageIndexes,
    }
  })
  const resolvedMode = resolveResultDisplayMode(
    displayMode,
    entryModels.map((model) => model.display),
    payload.sequence.length,
  )
  const [setColumnContainer, virtualColumns] = useResultGridColumns(fullscreen, resolvedMode, density)
  const virtualRowCount = Math.ceil(entryModels.length / virtualColumns)
  const [
    setVirtualContainer,
    virtualStart,
    virtualEnd,
    virtualBefore,
    virtualAfter,
    virtualEnabled,
    measureVirtualItem,
  ] = useVirtualResultWindow(
    virtualRowCount,
    virtualRowHeight(resolvedMode, density),
    entryModels.length > VIRTUAL_RESULT_THRESHOLD,
    `${displayInputKey}:${resolvedMode}:${density}:${virtualColumns}`,
  )
  const setResultContainer = useCallback((element: HTMLDivElement | null) => {
    setColumnContainer(element)
    setVirtualContainer(element)
  }, [setColumnContainer, setVirtualContainer])
  const visibleModels = entryModels.slice(virtualStart * virtualColumns, virtualEnd * virtualColumns)
  const virtualRows = virtualEnabled ? chunkResultRows(visibleModels, virtualColumns) : []
  const renderModel = (model: typeof entryModels[number]) => {
    const cardKey = `media-${model.index}`
    const isExpanded = expandedKeys.has(cardKey)
    const itemMode = resolveItemDisplayMode(displayMode, resolvedMode, model.display)

    return (
      <ResultDisplayCard
        key={`${model.index}-${model.itemId}-${model.assetSlots.map(
          (asset) => asset?.id ?? 'missing').join('-')}`}
        display={model.display}
        mode={itemMode}
        isExpanded={isExpanded}
        readerConfig={displayConfig?.reader}
        markdownConfig={normalizeDisplayConfig(model.displayInput.config).markdown}
        safeRenderer={displayConfig?.featureFlags?.safeRenderer !== false}
        showDiagnostics={showDiagnostics}
        onFeedback={
          () => onFeedback?.(model.display)}
        onCopyDisplay={
          () => onCopyDisplay?.(model.display)}
        assetSlots={model.assetSlots}
        imageIndexes={model.imageIndexes}
        resultImages={resultImages}
        onToggleExpanded={
          () => onToggleExpanded?.(cardKey, model.display)}
        onOpenImage={onOpenImage}
      />
    )
  }

  return (
    <div
      className={`media-result-grid ${fullscreen ? 'fullscreen' : ''} ${showMediaDetails ? '' : 'media-details-hidden'} ${density} mode-${resolvedMode} ${virtualEnabled ? 'virtualized' : ''}`}
      ref={setResultContainer}
    >
      {virtualBefore ? <div className="result-virtual-spacer" style={{ height: virtualBefore }} /> : null}
      {virtualEnabled
        ? virtualRows.map((row, rowOffset) => {
            const rowIndex = virtualStart + rowOffset
            return (
              <div
                className="result-virtual-row"
                key={`media-row-${rowIndex}`}
                ref={(element) => measureVirtualItem(rowIndex, element)}
                style={{ gridTemplateColumns: `repeat(${virtualColumns}, minmax(0, 1fr))` }}
              >
                {row.map(renderModel)}
              </div>
            )
          })
        : entryModels.map(renderModel)}
      {virtualAfter ? <div className="result-virtual-spacer" style={{ height: virtualAfter }} /> : null}
    </div>
  )
}

export function TextResultPreview({
  items,
  visibleLimit,
  density = 'comfortable',
  displayMode = 'auto',
  displayConfig = null,
  expandedKeys = new Set<string>(),
  emptyText = '暂无结果',
  emptyAction,
  fullscreen = false,
  showDiagnostics = false,
  onFeedback,
  onCopyDisplay,
  onToggleExpanded,
}: {
  items: string[]
  visibleLimit?: number
  density?: ResultDensity
  displayMode?: ResultDisplayMode
  displayConfig?: MaterialGroupDisplayConfig | null
  expandedKeys?: Set<string>
  emptyAction?: ReactNode
  emptyText?: string
  fullscreen?: boolean
  showDiagnostics?: boolean
  onFeedback?: (display: DisplayItem) => void
  onCopyDisplay?: (display: DisplayItem) => void
  onToggleExpanded?: (key: string, display?: DisplayItem) => void
}) {
  const visibleRawItems = useMemo(() => items.slice(0, visibleLimit ?? items.length), [items, visibleLimit])
  const displayInputs = useMemo(() => visibleRawItems.map((item, index) => ({
      id: `text-${index}`,
      index,
      text: item,
      itemType: 'text' as const,
      config: displayConfig,
    }),
  ), [displayConfig, visibleRawItems])
  const displayItems = useDisplayItems(displayInputs)
  const displayInputKey = useMemo(() => displayInputsCacheKey(displayInputs), [displayInputs])
  const markdownConfig = useMemo(() => normalizeDisplayConfig(displayConfig).markdown, [displayConfig])
  const resolvedMode = resolveResultDisplayMode(displayMode, displayItems, items.length)
  const [setColumnContainer, virtualColumns] = useResultGridColumns(fullscreen, resolvedMode, density)
  const virtualRowCount = Math.ceil(displayItems.length / virtualColumns)
  const [
    setVirtualContainer,
    virtualStart,
    virtualEnd,
    virtualBefore,
    virtualAfter,
    virtualEnabled,
    measureVirtualItem,
  ] = useVirtualResultWindow(
    virtualRowCount,
    virtualRowHeight(resolvedMode, density),
    displayItems.length > VIRTUAL_RESULT_THRESHOLD,
    `${displayInputKey}:${resolvedMode}:${density}:${virtualColumns}`,
  )
  const setResultContainer = useCallback((element: HTMLDivElement | null) => {
    setColumnContainer(element)
    setVirtualContainer(element)
  }, [setColumnContainer, setVirtualContainer])
  const visibleDisplayItems = displayItems.slice(virtualStart * virtualColumns, virtualEnd * virtualColumns)
  const virtualRows = virtualEnabled ? chunkResultRows(visibleDisplayItems, virtualColumns) : []
  const renderDisplay = (display: DisplayItem) => {
    const cardKey = `text-${display.index}`
    const isExpanded = expandedKeys.has(cardKey)
    const itemMode = resolveItemDisplayMode(displayMode, resolvedMode, display)
    return (
      <ResultDisplayCard
        display={display}
        mode={itemMode}
        isExpanded={isExpanded}
        readerConfig={displayConfig?.reader}
        markdownConfig={markdownConfig}
        safeRenderer={displayConfig?.featureFlags?.safeRenderer !== false}
        showDiagnostics={showDiagnostics}
        onFeedback={
          () => onFeedback?.(display)}
        onCopyDisplay={
          () => onCopyDisplay?.(display)}
        key={`${display.index}-${display.rawText}`}
        onToggleExpanded={
          () => onToggleExpanded?.(cardKey, display)}
      />
    )
  }

  return (
    <div
      className={`text-result-preview ${fullscreen ? 'fullscreen' : ''} ${density} mode-${resolvedMode} ${virtualEnabled ? 'virtualized' : ''}`}
      ref={setResultContainer}
    >
      {displayItems.length ? (
        <div className="text-result-list">
          {virtualBefore ? <div className="result-virtual-spacer" style={{ height: virtualBefore }} /> : null}
          {virtualEnabled
            ? virtualRows.map((row, rowOffset) => {
                const rowIndex = virtualStart + rowOffset
                return (
                  <div
                    className="result-virtual-row"
                    key={`text-row-${rowIndex}`}
                    ref={(element) => measureVirtualItem(rowIndex, element)}
                    style={{ gridTemplateColumns: `repeat(${virtualColumns}, minmax(0, 1fr))` }}
                  >
                    {row.map(renderDisplay)}
                  </div>
                )
              })
            : displayItems.map(renderDisplay)}
          {virtualAfter ? <div className="result-virtual-spacer" style={{ height: virtualAfter }} /> : null}
        </div>
      ) : (
        <NativeEmptyState className="text-result-empty" title="还没有结果" description={emptyText} action={emptyAction} />
      )}
    </div>
  )
}

function useDisplayItems(inputs: DisplayInput[]) {
  const [displayCache] = useState(() => new Map<string, DisplayItem>())
  const inputKey = useMemo(() => displayInputsCacheKey(inputs), [inputs])
  const workerEnabled = shouldUseDisplayWorker(inputs)
  const [workerItems, setWorkerItems] = useState<{ inputKey: string; items: DisplayItem[] } | null>(null)
  const initialWorkerItems = useMemo(() => {
    if (!workerEnabled) return null
    return inputs.map((input, index) =>
      index < DISPLAY_WORKER_FIRST_BATCH ? cachedDisplayItem(displayCache, input) : buildPendingDisplayItem(input),
    )
  }, [displayCache, inputs, workerEnabled])

  useEffect(() => {
    if (!workerEnabled) {
      window.setTimeout(() => setWorkerItems(null), 0)
      return
    }

    let cancelled = false
    const jobId = Date.now()
    let workerTimeoutId: number | null = null

    let worker: Worker
    try {
      worker = new Worker(new URL('./displayWorker.ts', import.meta.url), { type: 'module' })
    } catch {
      window.setTimeout(() => setWorkerItems(null), 0)
      return
    }

    const clearWorkerTimeout = () => {
      if (workerTimeoutId === null) return
      window.clearTimeout(workerTimeoutId)
      workerTimeoutId = null
    }

    workerTimeoutId = window.setTimeout(() => {
      if (cancelled) return
      cancelled = true
      worker.terminate()
      setWorkerItems(null)
    }, Math.max(DISPLAY_WORKER_TIMEOUT_MS, displayWorkerTimeoutMs(inputs)))

    worker.onmessage = (event: MessageEvent<DisplayWorkerResponse>) => {
      if (cancelled) return
      const message = normalizeDisplayWorkerResponse(event.data, jobId, inputs.length)
      if (!message) {
        clearWorkerTimeout()
        worker.terminate()
        setWorkerItems(null)
        return
      }
      if (message.error) {
        clearWorkerTimeout()
        worker.terminate()
        setWorkerItems(null)
        return
      }
      setWorkerItems((current) => {
        const next =
          current?.inputKey === inputKey && current.items.length === inputs.length
            ? [...current.items]
            : [...(initialWorkerItems ?? [])]
        message.items.forEach((item, offset) => {
          next[message.start + offset] = item
          const sourceInput = inputs[message.start + offset]
          if (sourceInput) displayCache.set(displayCacheKey(sourceInput), item)
        })
        trimDisplayCache(displayCache)
        return { inputKey, items: next }
      })
      if (message.done) {
        clearWorkerTimeout()
        worker.terminate()
      }
    }
    worker.onerror = () => {
      clearWorkerTimeout()
      worker.terminate()
      if (!cancelled) setWorkerItems(null)
    }
    try {
      worker.postMessage({ jobId, inputs, batchSize: DISPLAY_WORKER_BATCH_SIZE })
    } catch {
      clearWorkerTimeout()
      worker.terminate()
      window.setTimeout(() => setWorkerItems(null), 0)
    }

    return () => {
      cancelled = true
      clearWorkerTimeout()
      worker.terminate()
    }
  }, [displayCache, initialWorkerItems, inputKey, inputs, workerEnabled])

  return useMemo(() => {
    if (workerEnabled && workerItems?.inputKey === inputKey && workerItems.items.length === inputs.length) {
      return workerItems.items
    }
    if (workerEnabled) return initialWorkerItems ?? []
    return inputs.map((input) => cachedDisplayItem(displayCache, input))
  }, [displayCache, initialWorkerItems, inputKey, inputs, workerEnabled, workerItems])
}

function shouldUseDisplayWorker(inputs: DisplayInput[]) {
  if (inputs.length <= DISPLAY_WORKER_THRESHOLD) return false
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false
  return inputs.some((input) => normalizeDisplayConfig(input.config).featureFlags.worker)
}

function useVirtualResultWindow(total: number, estimatedRowHeight: number, enabled: boolean, resetKey: string) {
  const [containerElement, setContainerElement] = useState<HTMLDivElement | null>(null)
  const [measurementState, setMeasurementState] = useState(() => ({
    key: resetKey,
    values: new Map<number, number>(),
  }))
  const measuredHeights = measurementState.key === resetKey ? measurementState.values : emptyVirtualHeights
  const measuredHeightsRef = useRef({ key: resetKey, values: measuredHeights })
  const observers = useRef(new Map<number, ResizeObserver>())
  const scrollStateRef = useRef<{ element: HTMLElement | null; firstVisible: number }>({
    element: null,
    firstVisible: 0,
  })
  const setVirtualContainer = useCallback((element: HTMLDivElement | null) => {
    setContainerElement(element)
  }, [])
  const initialRange = initialVirtualRange(total, estimatedRowHeight, enabled)
  const [range, setRange] = useState(() => ({ key: resetKey, ...initialRange }))
  const offsets = useMemo(
    () => buildVirtualOffsets(total, estimatedRowHeight, measuredHeights),
    [estimatedRowHeight, measuredHeights, total],
  )

  useEffect(() => {
    measuredHeightsRef.current = { key: resetKey, values: measuredHeights }
  }, [measuredHeights, resetKey])

  const measureVirtualItem = useCallback((index: number, element: HTMLElement | null) => {
    const existingObserver = observers.current.get(index)
    if (existingObserver) {
      existingObserver.disconnect()
      observers.current.delete(index)
    }
    if (!element || !enabled) return

    const updateHeight = () => {
      const nextHeight = Math.ceil(element.getBoundingClientRect().height)
      const currentMeasurements = measuredHeightsRef.current.key === resetKey
        ? measuredHeightsRef.current.values
        : emptyVirtualHeights
      const currentHeight = currentMeasurements.get(index)
      if (nextHeight > 0 && Math.abs((currentHeight ?? 0) - nextHeight) > 1) {
        const previousHeight = currentHeight ?? estimatedRowHeight
        if (index < scrollStateRef.current.firstVisible && scrollStateRef.current.element) {
          scrollStateRef.current.element.scrollTop += nextHeight - previousHeight
        }
        const nextMeasurements = new Map(currentMeasurements)
        nextMeasurements.set(index, nextHeight)
        measuredHeightsRef.current = { key: resetKey, values: nextMeasurements }
        setMeasurementState({ key: resetKey, values: nextMeasurements })
      }
    }

    updateHeight()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight)
      observer.observe(element)
      observers.current.set(index, observer)
    } else {
      window.requestAnimationFrame(updateHeight)
    }
  }, [enabled, estimatedRowHeight, resetKey])

  useEffect(() => () => {
    observers.current.forEach((observer) => observer.disconnect())
    observers.current.clear()
  }, [])

  useEffect(() => {
    const container = containerElement
    if (!container || !enabled) return

    const scroller = nearestScrollableParent(container)
    let frame = 0
    const update = () => {
      frame = 0
      const containerTop = container.getBoundingClientRect().top
      const scrollerRect = scroller.getBoundingClientRect()
      const scrollTop = Math.max(0, scrollerRect.top - containerTop)
      const viewportHeight = scroller.clientHeight || window.innerHeight
      const firstVisible = findVirtualIndex(offsets, scrollTop)
      const lastVisible = findVirtualIndex(offsets, scrollTop + viewportHeight)
      const start = Math.max(0, firstVisible - VIRTUAL_OVERSCAN)
      const end = Math.min(total, lastVisible + VIRTUAL_OVERSCAN + 1)
      const nextRange = {
        key: resetKey,
        start,
        end,
        before: offsets[start] ?? 0,
        after: Math.max(0, (offsets[total] ?? 0) - (offsets[end] ?? 0)),
      }
      scrollStateRef.current = { element: scroller, firstVisible }
      setRange((current) => {
        if (
          current.key === nextRange.key &&
          current.start === nextRange.start &&
          current.end === nextRange.end &&
          current.before === nextRange.before &&
          current.after === nextRange.after
        ) {
          return current
        }
        return nextRange
      })
    }
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }

    scheduleUpdate()
    scroller.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      if (scrollStateRef.current.element === scroller) {
        scrollStateRef.current = { element: null, firstVisible: 0 }
      }
    }
  }, [containerElement, enabled, offsets, resetKey, total])

  const effectiveRange = enabled
    ? (range.key === resetKey ? range : initialRange)
    : { start: 0, end: total, before: 0, after: 0 }

  return [
    setVirtualContainer,
    effectiveRange.start,
    effectiveRange.end,
    effectiveRange.before,
    effectiveRange.after,
    enabled,
    measureVirtualItem,
  ] as const
}

function useResultGridColumns(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [columns, setColumns] = useState(() => resultGridColumnCount(
    fullscreen,
    mode,
    density,
    initialResultGridWidth(fullscreen),
  ))

  useLayoutEffect(() => {
    if (!container) return
    const update = () => {
      const next = resultGridColumnCount(fullscreen, mode, density, container.clientWidth)
      setColumns((current) => current === next ? current : next)
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(container)
    return () => observer.disconnect()
  }, [container, density, fullscreen, mode])

  return [setContainer, columns] as const
}

function initialResultGridWidth(fullscreen: boolean) {
  if (!fullscreen || typeof window === 'undefined') return 0
  return Math.min(1480, Math.max(0, window.innerWidth - 96))
}

function resultGridColumnCount(
  fullscreen: boolean,
  mode: Exclude<ResultDisplayMode, 'auto'>,
  density: ResultDensity,
  width: number,
) {
  if (!fullscreen || mode !== 'card' || width <= 0) return 1
  const minWidth = density === 'compact' ? 320 : density === 'presentation' ? 720 : density === 'comfortable' ? 520 : 440
  const gap = density === 'compact' ? 8 : density === 'presentation' ? 22 : density === 'comfortable' ? 18 : 14
  return Math.max(1, Math.min(4, Math.floor((width + gap) / (minWidth + gap))))
}

function chunkResultRows<T>(items: T[], columns: number) {
  const rows: T[][] = []
  for (let index = 0; index < items.length; index += columns) rows.push(items.slice(index, index + columns))
  return rows
}

function initialVirtualRange(total: number, estimatedRowHeight: number, enabled: boolean) {
  const end = enabled ? Math.min(total, VIRTUAL_OVERSCAN * 2 + 1) : total
  return {
    start: 0,
    end,
    before: 0,
    after: enabled ? Math.max(0, total - end) * estimatedRowHeight : 0,
  }
}

function nearestScrollableParent(element: HTMLElement) {
  let current: HTMLElement | null = element.parentElement
  while (current) {
    const style = window.getComputedStyle(current)
    if (/(auto|scroll)/.test(`${style.overflow}${style.overflowY}${style.overflowX}`)) return current
    current = current.parentElement
  }
  return document.documentElement
}

function virtualRowHeight(mode: Exclude<ResultDisplayMode, 'auto'>, density: ResultDensity) {
  const densityOffset = density === 'compact' ? -18 : density === 'presentation' ? 48 : density === 'comfortable' ? 18 : 0
  const base = mode === 'raw' ? 190 : mode === 'table' ? 150 : 104
  return Math.max(72, base + densityOffset)
}

function cachedDisplayItem(cache: Map<string, DisplayItem>, input: DisplayInput) {
  const key = displayCacheKey(input)
  const cached = cache.get(key)
  if (cached) return cached
  const item = buildDisplayItem(input)
  cache.set(key, item)
  trimDisplayCache(cache)
  return item
}

function trimDisplayCache(cache: Map<string, DisplayItem>) {
  while (cache.size > DISPLAY_CACHE_LIMIT) {
    const firstKey = cache.keys().next().value
    if (!firstKey) return
    cache.delete(firstKey)
  }
}

function resolveItemDisplayMode(
  requestedMode: ResultDisplayMode,
  resolvedMode: Exclude<ResultDisplayMode, 'auto'>,
  display: DisplayItem,
): ResultItemDisplayMode {
  if (requestedMode !== 'auto') return resolvedMode
  if (display.preferredMode === 'raw' || resolvedMode === 'raw') return 'raw'
  if (resolvedMode === 'list') return 'list'
  return display.preferredMode
}

function ResultDisplayCard({
  display,
  mode,
  isExpanded,
  readerConfig,
  markdownConfig,
  safeRenderer = true,
  showDiagnostics,
  assetSlots = [],
  imageIndexes = [],
  resultImages = [],
  onFeedback,
  onCopyDisplay,
  onToggleExpanded,
  onOpenImage,
  measureRef,
}: {
  display: DisplayItem
  mode: ResultItemDisplayMode
  isExpanded: boolean
  readerConfig?: DisplayReaderConfig
  markdownConfig?: DisplayMarkdownConfig
  safeRenderer?: boolean
  showDiagnostics?: boolean
  assetSlots?: Array<MaterialAsset | null>
  imageIndexes?: number[]
  resultImages?: PreviewImage[]
  onFeedback?: () => void
  onCopyDisplay?: () => void
  onToggleExpanded?: () => void
  onOpenImage?: (images: PreviewImage[], index: number) => void
  measureRef?: (element: HTMLElement | null) => void
}) {
  const [actionsOpen, setActionsOpen] = useState(false)
  const hasMedia = Boolean(assetSlots.length || display.kind === 'media' || display.kind === 'mixed')
  const rawText = visibleRawText(display)
  const normalizedTitle = normalizeDisplayFragment(display.title)
  const visibleFields = display.fields.filter((field) => {
    if (field.label !== '编号' && field.label !== '模块') return true
    const value = normalizeDisplayFragment(field.value)
    return !value || !normalizedTitle.includes(value)
  })
  const subtitle = display.subtitle
    .split(' · ')
    .filter((part) => part !== displayKindLabel(display.kind))
    .join(' · ')
  const listSummary = normalizeDisplayFragment(display.summary) === normalizedTitle ? display.body : display.summary
  const showRaw = mode === 'raw' || (isExpanded && Boolean(rawText))
  const showReader = mode === 'reader'
  const showFields = mode !== 'raw' && mode !== 'reader' && mode !== 'list' && visibleFields.length > 0
  const showFieldTable = showFields && (mode === 'table' || display.kind === 'table')
  const bodyText = showRaw
    ? rawText
    : showReader
      ? display.body || display.summary || rawText
      : mode === 'list' || showFields
        ? ''
        : display.body
  const titleRepeatedByBody = display.kind === 'code'
  const showMarkdown = !showRaw && shouldRenderMarkdownDisplay(bodyText, display.kind, markdownConfig)
  const normalizedRawText = normalizeDisplayFragment(rawText)
  const rawTextAlreadyVisible = normalizedRawText === normalizedTitle ||
    normalizedRawText === normalizeDisplayFragment(bodyText) ||
    (mode === 'list' && normalizedRawText === normalizeDisplayFragment(listSummary))
  const canExpand =
    mode !== 'raw' &&
    Boolean(rawText) &&
    !rawTextAlreadyVisible &&
    (display.duplicateBody ||
      display.fields.length > 0 ||
      rawText.length > 180 ||
      rawText.split(/\r\n|\r|\n/).length > 5)
  const compactContent = !hasMedia && display.kind === 'plain' && rawText.length <= 180 && rawText.split(/\r\n|\r|\n/).length <= 3 && !showFields && !showMarkdown
  const cardClass = [
    'media-result-card',
    `kind-${display.kind}`,
    `mode-${mode}`,
    `layout-${display.layoutHint}`,
    hasMedia ? 'has-media' : 'text-only',
    isExpanded ? 'expanded' : '',
    display.quality.score < 75 ? 'low-quality' : '',
    readerConfig?.fontScale ? `reader-font-${readerConfig.fontScale}` : '',
    readerConfig?.lineHeight ? `reader-line-${readerConfig.lineHeight}` : '',
    compactContent ? 'compact-content' : '',
  ].filter(Boolean).join(' ')

  const card = (
    <article className={cardClass} ref={measureRef}>
        <div className="media-result-content">
          <div className="media-result-card-head">
            <div>
              <span className="media-result-card-meta">
                <span>{display.index + 1}</span>
                <span>{displayKindLabel(display.kind)}</span>
                {subtitle ? <em>{subtitle}</em> : null}
              </span>
              {!titleRepeatedByBody ? <strong>{display.title}</strong> : null}
              {display.quality.score < 75 ? (
                <small className="display-quality-note" title={display.riskFlags.join(', ')}>
                  展示评分 {display.quality.score}，建议查看原文
                </small>
              ) : null}
            </div>
            {onCopyDisplay || onFeedback ? (
              <span
                className="display-card-menu-anchor"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setActionsOpen(false)
                }}
              >
                <NativePopover
                  open={actionsOpen}
                  placement="bottom-end"
                  aria-label={`第 ${display.index + 1} 条结果操作`}
                  anchor={(
                    <NativeButton className="native-icon-action" type="button" aria-label={`第 ${display.index + 1} 条结果更多操作`} aria-expanded={actionsOpen} onClick={() => setActionsOpen((open) => !open)}>
                      <MoreHorizontal size={17} />
                    </NativeButton>
                  )}
                >
                  <div className="display-card-menu">
                    {onCopyDisplay ? <NativeButton type="button" onClick={() => { setActionsOpen(false); onCopyDisplay() }}>复制</NativeButton> : null}
                    {onFeedback ? <NativeButton type="button" onClick={() => { setActionsOpen(false); onFeedback() }}>展示反馈</NativeButton> : null}
                  </div>
                </NativePopover>
              </span>
            ) : null}
          </div>

          {mode === 'list' && !showRaw && listSummary ? (
            <p className="display-summary">{listSummary}</p>
          ) : null}

          {showFieldTable ? (
            <div className="display-field-table">
              {visibleFields.map(
                (field, index) => (
                <div key={`${field.label}-${index}`}>
                  <span>{field.label}</span>
                  <strong>{field.value}</strong>
                </div>
              ))}
            </div>
          ) : showFields ? (
            <div className="display-field-list">
              {visibleFields.map(
                (field, index) => (
                <span key={`${field.label}-${index}`}>
                  <em>{field.label}</em>
                  {field.value}
                </span>
              ))}
            </div>
          ) : null}

          {bodyText ? (
            showMarkdown ? (
              <Suspense fallback={<pre>{bodyText}</pre>}>
                <LazyMarkdownDisplay source={bodyText} config={markdownConfig} />
              </Suspense>
            ) : (
              <pre className={showRaw ? 'display-raw-text' : ''}>{highlightReaderText(bodyText, readerConfig)}</pre>
            )
          ) : null}

          {canExpand ? (
            <NativeButton
              className="result-expand-button"
              type="button"
              aria-expanded={isExpanded}
              onClick={onToggleExpanded}
            >
              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span>{isExpanded ? '收起原文' : '查看原文'}</span>
            </NativeButton>
          ) : null}

          {showDiagnostics ? <DisplayDiagnosticsPanel display={display} /> : null}

          {hasMedia ? (
            <ResultImages
              assetSlots={assetSlots}
              imageIndexes={imageIndexes}
              resultImages={resultImages}
              onOpenImage={onOpenImage}
            />
          ) : null}
        </div>
      </article>
  )

  return safeRenderer ? <DisplayCardBoundary display={display}>{card}</DisplayCardBoundary> : card
}

function normalizeDisplayFragment(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

function displayKindLabel(kind: DisplayItem['kind']) {
  return ({
    code: '代码',
    list: '列表',
    markdown: '文稿',
    media: '媒体',
    mixed: '混合',
    table: '表格',
    text: '文本',
  } as Partial<Record<DisplayItem['kind'], string>>)[kind] ?? '内容'
}

function highlightReaderText(text: string, readerConfig?: DisplayReaderConfig) {
  const keywords = readerConfig?.highlightKeywords?.filter(Boolean).slice(0, 8) ?? []
  if (!keywords.length) return text
  const pattern = new RegExp(`(${keywords.map(escapeRegExp).join('|')})`, 'gi')
  return text.split(pattern).map((part, index) =>
    keywords.some((keyword) => part.toLowerCase() === keyword.toLowerCase())
      ? <mark key={`${part}-${index}`}>{part}</mark>
      : part,
  )
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function DisplayDiagnosticsPanel({ display }: { display: DisplayItem }) {
  return (
    <details className="display-diagnostics">
      <summary>展示诊断</summary>
      <dl>
        <div><dt>kind</dt><dd>{display.kind}</dd></div>
        <div><dt>mode</dt><dd>{display.preferredMode}</dd></div>
        <div><dt>score</dt><dd>{display.quality.score}</dd></div>
        <div><dt>risk</dt><dd>{display.riskFlags.join(', ') || 'none'}</dd></div>
        <div><dt>algo</dt><dd>{display.diagnostics.algorithmVersion}</dd></div>
      </dl>
      <ul>
        {display.rules.map(
          (rule) => (
          <li key={rule.id}>
            <strong>{rule.label}</strong>
            <span>{rule.reason}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

class DisplayCardBoundary extends Component<
  { display: DisplayItem; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      const rawText = visibleRawText(this.props.display)
      return (
        <article className="media-result-card mode-raw layout-raw display-card-error">
          <span className="media-result-index">{this.props.display.index + 1}</span>
          <div className="media-result-content">
            <div className="media-result-card-head">
              <div>
                <strong>展示失败，已切换原文</strong>
                <em>{this.props.display.subtitle}</em>
              </div>
            </div>
            <pre className="display-raw-text">{rawText}</pre>
          </div>
        </article>
      )
    }
    return this.props.children
  }
}

function ResultImageThumb({
  asset,
  imageIndex,
  resultImages,
  src,
  onOpenImage,
}: {
  asset: MaterialAsset
  imageIndex: number
  resultImages: PreviewImage[]
  src: string
  onOpenImage?: (images: PreviewImage[], index: number) => void
}) {
  const [failedSrc, setFailedSrc] = useState(() => (failedImageSrcCache.has(src) ? src : ''))

  useEffect(() => {
    const timer = window.setTimeout(() => setFailedSrc(failedImageSrcCache.has(src) ? src : ''), 0)
    return () => window.clearTimeout(timer)
  }, [src])

  if (failedSrc === src) {
    return (
      <div className="material-image-missing" title={asset.fileName}>
        图片文件缺失
      </div>
    )
  }

  return (
    <div
      className="media-result-image-frame"
      onWheel={
        (event) => {
        // Keep large image scrolling inside the preview viewport.
        event.stopPropagation()
      }}
    >
      <NativeButton
        className="media-result-image-button"
        type="button"
        title={asset.fileName}
        onClick={
          () => {
          if (imageIndex >= 0) onOpenImage?.(resultImages, imageIndex)
        }}
        disabled={imageIndex < 0}
      >
        <img
          src={src}
          alt={asset.fileName}
          loading="lazy"
          decoding="async"
          onError={
            () => {
            rememberFailedImageSrc(src)
            setFailedSrc(src)
          }}
        />
        <span>{asset.fileName}</span>
      </NativeButton>
    </div>
  )
}

function rememberFailedImageSrc(src: string) {
  failedImageSrcCache.add(src)
  while (failedImageSrcCache.size > FAILED_IMAGE_SRC_CACHE_LIMIT) {
    const first = failedImageSrcCache.values().next().value
    if (!first) return
    failedImageSrcCache.delete(first)
  }
}

function ResultImages({
  assetSlots,
  imageIndexes,
  resultImages,
  onOpenImage,
}: {
  assetSlots: Array<MaterialAsset | null>
  imageIndexes: number[]
  resultImages: PreviewImage[]
  onOpenImage?: (images: PreviewImage[], index: number) => void
}) {
  return (
    <div className={`media-result-images count-${Math.min(assetSlots.length, 4)}`}>
      {assetSlots.length ? (
        assetSlots.map(
          (asset, assetIndex) => {
          const src = materialAssetImageSrc(asset, 'thumbnail')
          return src && asset ? (
            <ResultImageThumb
              asset={asset}
              imageIndex={imageIndexes[assetIndex]}
              resultImages={resultImages}
              src={src}
              key={asset.id}
              onOpenImage={onOpenImage}
            />
          ) : (
            <div className="material-image-missing" key={`missing-${assetIndex}`}>
              图片缺失
            </div>
          )
        })
      ) : (
        <div className="material-image-missing">图片资产缺失</div>
      )}
    </div>
  )
}

export function LocalImagePreview({ file, onOpen }: { file: File; onOpen?: (source: string) => void }) {
  const source = useMemo(() => URL.createObjectURL(file), [file])

  useEffect(() => {
    return () => URL.revokeObjectURL(source)
  }, [source])

  return (
    <img
      src={source}
      alt={file.name}
      loading="lazy"
      decoding="async"
      onClick={
        () => onOpen?.(source)}
    />
  )
}

export function ImagePreviewViewer({
  viewer,
  onClose,
  onMove,
}: {
  viewer: ImageViewerState
  onClose: () => void
  onMove: (index: number) => void
}) {
  const image = viewer.images[viewer.index]
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  // 预览时优先展示素材内容，详情工具栏按需展开。
  const [toolbarVisible, setToolbarVisible] = useState(false)
  const dragStartRef = useRef<{
    x: number
    y: number
    offsetX: number
    offsetY: number
    pointerType: string
  } | null>(null)
  const previousResultImageIndex = imageResultJumpIndex(viewer.images, viewer.index, -1)
  const nextResultImageIndex = imageResultJumpIndex(viewer.images, viewer.index, 1)
  const thumbIndexes = useMemo(
    () => previewThumbIndexes(viewer.images.length, viewer.index),
    [viewer.images.length, viewer.index],
  )
  // 连续触发统一读取即时索引，避免同一渲染帧重复跳到同一张。
  const currentIndexRef = useRef(viewer.index)
  const moveTo = useCallback((nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= viewer.images.length) return
    currentIndexRef.current = nextIndex
    onMove(nextIndex)
  }, [onMove, viewer.images.length])
  const moveBy = useCallback((direction: -1 | 1) => {
    moveTo(imageViewerStepIndex(currentIndexRef.current, viewer.images.length, direction))
  }, [moveTo, viewer.images.length])

  useEffect(() => {
    currentIndexRef.current = viewer.index
  }, [viewer.index])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setScale(1)
      setOffset({ x: 0, y: 0 })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [image?.src])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const target = event.target instanceof HTMLElement ? event.target : null
        if (event.altKey || event.ctrlKey || event.metaKey || target?.closest('input, textarea, select, [contenteditable="true"]')) return
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        moveBy(event.key === 'ArrowLeft' ? -1 : 1)
        return
      }
      if (event.key === '[' && previousResultImageIndex >= 0) moveTo(previousResultImageIndex)
      if (event.key === ']' && nextResultImageIndex >= 0) moveTo(nextResultImageIndex)
      if (event.key === '0') {
        setScale(1)
        setOffset({ x: 0, y: 0 })
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [
    nextResultImageIndex,
    moveBy,
    moveTo,
    onClose,
    previousResultImageIndex,
  ])

  if (!image) return null

  const updateScale = (nextScale: number) => {
    const clamped = Math.min(5, Math.max(1, nextScale))
    setScale(clamped)
    if (clamped === 1) setOffset({ x: 0, y: 0 })
  }

  const handleWheel = (event: ReactWheelEvent) => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) return
    event.preventDefault()
    updateScale(scale + (event.deltaY > 0 ? -0.2 : 0.2))
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (scale <= 1 && event.pointerType !== 'touch') return
    dragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
      pointerType: event.pointerType,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (scale <= 1) return
    setOffset({ x: start.offsetX + dx, y: start.offsetY + dy })
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current
    dragStartRef.current = null
    if (!start || scale > 1 || start.pointerType !== 'touch') return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    // 未放大时仅响应明确的横向滑动，避免手指轻微移动导致误翻页。
    if (Math.abs(dx) < IMAGE_VIEWER_SWIPE_MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * IMAGE_VIEWER_SWIPE_AXIS_RATIO) return
    moveBy(dx < 0 ? 1 : -1)
  }

  const handlePointerCancel = () => {
    dragStartRef.current = null
  }

  return (
    <DialogPortal>
    <section
      className={`image-viewer-overlay${toolbarVisible ? '' : ' toolbar-hidden'}`}
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      onClick={
        (event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      {toolbarVisible ? <div className="image-viewer-toolbar">
        <div>
          <span>
            {viewer.index + 1} / {viewer.images.length}
          </span>
          <strong>{image.caption || image.fileName}</strong>
          <em>
            {image.fileName}
            {image.fileSize ? ` · ${formatFileSize(image.fileSize)}` : ''}
          </em>
          {image.resultIndex !== undefined && image.imageIndex !== undefined && image.imageCount ? (
            <span className="image-viewer-group-info">
              第 {image.resultIndex + 1} 条结果 · 第 {image.imageIndex + 1}/{image.imageCount} 张图
            </span>
          ) : null}
        </div>
        <div className="button-row">
          <NativeButton
            className="image-viewer-group-button"
            title="上一条素材"
            onClick={
              () => moveTo(previousResultImageIndex)}
            disabled={previousResultImageIndex < 0}
          >
            <ChevronLeft size={16} />
            <span>上一条素材</span>
          </NativeButton>
          <NativeButton
            className="image-viewer-group-button"
            title="下一条素材"
            onClick={
              () => moveTo(nextResultImageIndex)}
            disabled={nextResultImageIndex < 0}
          >
            <span>下一条素材</span>
            <ChevronRight size={16} />
          </NativeButton>
          <NativeButton className="native-icon-action" title="缩小" onClick={
            () => updateScale(scale - 0.25)}>
            -
          </NativeButton>
          <NativeButton className="native-icon-action" title="重置" onClick={
            () => updateScale(1)}>
            {Math.round(scale * 100)}%
          </NativeButton>
          <NativeButton className="native-icon-action" title="放大" onClick={
            () => updateScale(scale + 0.25)}>
            +
          </NativeButton>
          <NativeButton
            className="native-action-button image-viewer-group-button"
            title="收起图片信息"
            aria-label="隐藏工具栏"
            aria-expanded="true"
            onClick={() => setToolbarVisible(false)}
          >
            <ChevronUp size={20} />
            <span>收起</span>
          </NativeButton>
          <NativeButton className="native-icon-action" title="关闭" aria-label="关闭图片预览" onClick={onClose}>
            <X size={20} />
          </NativeButton>
        </div>
      </div> : null}
      {!toolbarVisible ? (
        <div className="image-viewer-collapsed-actions">
          <NativeButton
            className="native-action-button image-viewer-group-button"
            title="显示图片信息"
            aria-label="显示工具栏"
            aria-expanded="false"
            onClick={() => setToolbarVisible(true)}
          >
            <ChevronDown size={20} />
            <span>图片信息</span>
          </NativeButton>
          <NativeButton className="native-icon-action" title="关闭" aria-label="关闭图片预览" onClick={onClose}>
            <X size={20} />
          </NativeButton>
        </div>
      ) : null}
      <NativeButton
        className="image-viewer-nav previous"
        title="上一张（键盘 ←）"
        aria-label="上一张"
        aria-keyshortcuts="ArrowLeft"
        onClick={
          () => moveBy(-1)}
        disabled={viewer.index === 0}
      >
        <ChevronLeft aria-hidden="true" />
      </NativeButton>
      <div
        className="image-viewer-stage"
        onClick={
          (event) => {
          if (event.target === event.currentTarget) onClose()
        }}
        onWheel={handleWheel}
      >
        <img
          src={image.src}
          alt={image.fileName}
          title="双击缩放；移动端可左右滑动换图"
          decoding="async"
          draggable={false}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            cursor: scale > 1 ? 'grab' : 'zoom-in',
          }}
          onClick={
            (event) => {
            event.stopPropagation()
          }}
          onDoubleClick={
            (event) => {
            event.stopPropagation()
            updateScale(scale > 1 ? 1 : 2)
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
        />
      </div>
      {viewer.images.length > 1 ? (
        <div className="image-viewer-strip">
          {thumbIndexes.map(
            (thumbIndex, itemIndex) =>
            thumbIndex < 0 ? (
              <span className="image-viewer-thumb-gap" key={`gap-${itemIndex}`}>...</span>
            ) : (
              <NativeButton
                className={imageViewerThumbClass(viewer.images, thumbIndex, viewer.index, thumbIndexes[itemIndex - 1])}
                type="button"
                title={viewer.images[thumbIndex].caption || viewer.images[thumbIndex].fileName}
                onClick={
                  () => moveTo(thumbIndex)}
                key={thumbIndex}
              >
                <img
                  src={viewer.images[thumbIndex].thumbnailSrc ?? viewer.images[thumbIndex].src}
                  alt={viewer.images[thumbIndex].fileName}
                  loading="lazy"
                  decoding="async"
                />
                <span>{thumbIndex + 1}</span>
              </NativeButton>
            ),
          )}
        </div>
      ) : null}
      <NativeButton
        className="image-viewer-nav next"
        title="下一张（键盘 →）"
        aria-label="下一张"
        aria-keyshortcuts="ArrowRight"
        onClick={
          () => moveBy(1)}
        disabled={viewer.index >= viewer.images.length - 1}
      >
        <ChevronRight aria-hidden="true" />
      </NativeButton>
    </section>
    </DialogPortal>
  )
}

function previewThumbIndexes(total: number, current: number) {
  if (total <= 18) return Array.from({ length: total }, (_, index) => index)

  const indexes = new Set([0, total - 1])
  for (let index = current - 6; index <= current + 6; index += 1) {
    if (index >= 0 && index < total) indexes.add(index)
  }

  const sorted = [...indexes].sort((left, right) => left - right)
  const result: number[] = []
  for (const index of sorted) {
    const previous = result[result.length - 1]
    if (previous !== undefined && index - previous === 2) {
      result.push(previous + 1)
    } else if (previous !== undefined && index - previous > 2) {
      result.push(-1)
    }
    result.push(index)
  }
  return result
}

function imageResultJumpIndex(images: PreviewImage[], current: number, direction: -1 | 1) {
  const currentResultIndex = images[current]?.resultIndex
  if (currentResultIndex === undefined) return -1

  let targetResultIndex: number | undefined
  for (
    let index = current + direction;
    index >= 0 && index < images.length;
    index += direction
  ) {
    const resultIndex = images[index].resultIndex
    if (resultIndex !== undefined && resultIndex !== currentResultIndex) {
      targetResultIndex = resultIndex
      break
    }
  }
  if (targetResultIndex === undefined) return -1
  return images.findIndex((image) => image.resultIndex === targetResultIndex)
}

function imageViewerThumbClass(
  images: PreviewImage[],
  thumbIndex: number,
  currentIndex: number,
  previousThumbIndex: number | undefined,
) {
  return [
    'image-viewer-thumb',
    thumbIndex === currentIndex ? 'active' : '',
    previousThumbIndex !== undefined
      && previousThumbIndex >= 0
      && isImageViewerMaterialBoundary(images, previousThumbIndex, thumbIndex)
      ? 'material-start'
      : '',
  ].filter(Boolean).join(' ')
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
