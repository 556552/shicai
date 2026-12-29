import { ResultTableHeader, ResultTableRow } from './resultTableView'
import { DisplayDiagnosticsPanel } from './resultDiagnostics'
import { displayKindLabel } from './resultPresentationLabels'
import {
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
} from 'lucide-react'
import {
  Component,
  lazy,
  memo,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useImageResolutionUpgrade } from './modules/useImageResolutionUpgrade'
import {
  buildPendingDisplayItem,
  forcedMarkdownDisplayConfig,
  markdownFallbackNotice,
  markdownRenderDecision,
  normalizeDisplayConfig,
  readerTypographyClassNames,
  richTextPreviewMarkdownConfig,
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
  boundedSynchronousDisplayItem,
  clearDisplayCache,
  DISPLAY_SYNC_TEXT_BUDGET,
  displayInputsExceedSyncBudget,
  displayInputsRuntimeKey,
  displayRuntimeCacheKey,
  displayWorkerTimeoutMs,
  findVirtualIndex,
  initialDisplayWorkerItems,
  normalizeDisplayWorkerResponse,
  setDisplayCacheEntry,
  trimDisplayCache,
} from './displayRuntime'
import { subscribeDisplayWorker } from './displayWorkerClient'
import { formatFileSize, materialAssetImageSrc } from './modules/appSupport'
import { copyRenderedElement, DISPLAY_CARD_SELECTOR } from './richCopy'
import { runUiAction } from './ui/asyncAction'
import type { ImagePreviewViewerProps } from './modules/resultViewImageViewer'
import { ResultDocumentItem } from './resultDocumentView'
import { splitResultDocument } from './resultDocumentContent'
import { resolveResultViewMode, resolveItemDisplayMode, resultGridContentMinWidth, virtualRowHeight } from './resultGridLayout'
import { useResultGridColumns } from './useResultGridColumns'
import {
  type MaterialAsset,
  type MediaHistoryPayload,
  type PreviewImage,
  type ResultDensity,
} from './resultTypes'
import {
  NativeButton,
  NativeEmptyState,
  NativePopover,
} from './ui/native'
import './styles/apple-media-result-images.css'

export { LocalImagePreview, LoadMoreButton, ResultDensityToggle, ResultDisplayModeToggle } from './modules/resultViewControls'

const VIRTUAL_RESULT_THRESHOLD = 30
const VIRTUAL_OVERSCAN = 8
const DISPLAY_WORKER_THRESHOLD = 60
const DISPLAY_WORKER_FIRST_BATCH = 32
const DISPLAY_WORKER_BATCH_SIZE = 80
const DISPLAY_WORKER_TIMEOUT_MS = 4000
const FAILED_IMAGE_SRC_CACHE_LIMIT = 300
const failedImageSrcCache = new Set<string>()
const emptyVirtualHeights = new Map<number, number>()
const EMPTY_EXPANDED_KEYS = new Set<string>()
export type ResultTextViewMode = 'auto' | 'markdown' | 'raw'
const LazyMarkdownDisplay = lazy(() =>
  import('./MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)
const LazyDisplayPlainBody = lazy(() =>
  import('./DisplayLinkifiedText').then((module) => ({ default: module.DisplayPlainBody })),
)
const LazyImagePreviewViewer = lazy(() =>
  import('./modules/resultViewImageViewer').then((module) => ({ default: module.ImagePreviewViewer })),
)

export function ImagePreviewViewer(props: ImagePreviewViewerProps) {
  return (
    <Suspense fallback={null}>
      <LazyImagePreviewViewer {...props} />
    </Suspense>
  )
}

export function MediaResultGrid({
  payload,
  assets,
  visibleLimit,
  density = 'comfortable',
  columnCount,
  displayMode = 'auto',
  displayConfig = null,
  displayConfigs = new Map<number, MaterialGroupDisplayConfig>(),
  sourceGroupNames,
  richTextPreview = false,
  textViewMode = 'auto',
  expandedKeys = EMPTY_EXPANDED_KEYS,
  fullscreen = false,
  renderMarker,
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
  columnCount?: number
  displayMode?: ResultDisplayMode
  displayConfig?: MaterialGroupDisplayConfig | null
  displayConfigs?: Map<number, MaterialGroupDisplayConfig>
  sourceGroupNames?: Map<number, string>
  richTextPreview?: boolean
  textViewMode?: ResultTextViewMode
  expandedKeys?: Set<string>
  fullscreen?: boolean
  renderMarker?: (index: number) => ReactNode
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
  const displayInputKey = useMemo(() => displayInputsRuntimeKey(displayInputs), [displayInputs])
  const displayItems = useDisplayItems(displayInputs)
  const { entryModels, resultImages } = useMemo(() => {
    const images: PreviewImage[] = []
    const models = entrySources.map((source, sourceIndex) => {
      const display = displayItems[sourceIndex] ?? buildPendingDisplayItem(source.displayInput)
      let itemImageIndex = 0
      const imageIndexes = source.assetSlots.map((asset) => {
        if (!asset) return -1
        const src = materialAssetImageSrc(asset, 'full')
        if (!src) return -1
        const imageIndex = images.length
        const currentItemImageIndex = itemImageIndex
        itemImageIndex += 1
        images.push({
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
      const itemDisplayConfig = normalizeDisplayConfig(source.displayInput.config)
      const itemMarkdownConfig = itemDisplayConfig.markdown
      const resolvedMarkdownConfig = {
        ...(textViewMode === 'markdown'
          ? forcedMarkdownDisplayConfig(itemMarkdownConfig)
          : richTextPreview
            ? richTextPreviewMarkdownConfig(itemMarkdownConfig)
            : itemMarkdownConfig),
        linkify: itemDisplayConfig.reader.linkify !== false,
      }

      return {
        ...source,
        display,
        imageIndexes,
        itemDisplayConfig,
        resolvedMarkdownConfig,
        plainPresentation: !fullscreen && displayMode === 'auto' && !source.displayInput.config?.presetId && !source.displayInput.config?.fieldMappings?.length && (!source.displayInput.config?.defaultMode || source.displayInput.config.defaultMode === 'auto'),
      }
    })
    return { entryModels: models, resultImages: images }
  }, [displayItems, displayMode, entrySources, fullscreen, richTextPreview, textViewMode])
  const resolvedMode = resolveResultViewMode(
    displayMode,
    entryModels.map((model) => model.display),
    payload.sequence.length,
    fullscreen,
    density,
  )
  const contentMinWidth = useMemo(() => resultGridContentMinWidth(displayItems, entrySources.some((source) => source.assetSlots.length > 0 || Boolean(source.item && source.item.itemType !== 'text'))), [displayItems, entrySources])
  const [setColumnContainer, virtualColumns] = useResultGridColumns(fullscreen, resolvedMode, density, columnCount, contentMinWidth)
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
    // 素材详情应始终展示排版后的图文；原始文本仍由复制和编辑入口保留。
    const isExpanded = textViewMode === 'auto' && !richTextPreview && expandedKeys.has(cardKey)
    const itemMode = textViewMode === 'raw'
      ? 'raw'
      : textViewMode === 'markdown'
        ? 'reader'
        : resolveItemDisplayMode(displayMode, resolvedMode, model.display)

    const card = (
      <ResultDisplayCard
        cardKey={cardKey}
        plainPresentation={model.plainPresentation}
        fullscreen={fullscreen}
        renderMarker={renderMarker}
        // 详情复用全屏布局，但显式 Markdown 和富文本预览仍按用户选择渲染。
        showFullSource={fullscreen && !richTextPreview && textViewMode !== 'markdown'}
        showMediaDetails={showMediaDetails}
        sourceLabel={model.item?.groupId ? sourceGroupNames?.get(model.item.groupId) : undefined}
        sourceType={model.item?.itemType}
        key={`${model.index}-${model.itemId}-${model.assetSlots.length}`}
        display={model.display}
        mode={itemMode}
        isExpanded={isExpanded}
        readerConfig={model.itemDisplayConfig.reader}
        markdownConfig={model.resolvedMarkdownConfig}
        forceMarkdown={textViewMode === 'markdown'}
        allowComplexMarkdown={richTextPreview || textViewMode === 'markdown'}
        safeRenderer={model.itemDisplayConfig.featureFlags.safeRenderer !== false}
        showDiagnostics={showDiagnostics}
        onFeedback={onFeedback}
        onCopyDisplay={onCopyDisplay}
        assetSlots={model.assetSlots}
        imageIndexes={model.imageIndexes}
        resultImages={resultImages}
        onToggleExpanded={onToggleExpanded}
        onOpenImage={onOpenImage}
      />
    )
    return fullscreen && resolvedMode === 'table' ? <ResultTableRow key={model.display.id} display={model.display} tags={model.item?.tags}>{card}</ResultTableRow> : card
  }

  return (
    <div
      className={`media-result-grid ${fullscreen ? 'fullscreen' : ''} ${showMediaDetails ? '' : 'media-details-hidden'} ${density} mode-${resolvedMode} ${virtualEnabled ? 'virtualized' : ''} ${fullscreen ? `result-collection collection-${resolvedMode}` : ''}`}
      role={fullscreen && resolvedMode === 'table' ? 'table' : undefined}
      aria-rowcount={fullscreen && resolvedMode === 'table' ? payload.sequence.length + 1 : undefined}
      ref={setResultContainer}
      style={fullscreen && !virtualEnabled && resolvedMode === 'card' ? { gridTemplateColumns: `repeat(${virtualColumns}, minmax(0, 1fr))` } : undefined}
    >
      {fullscreen && resolvedMode === 'table' ? <ResultTableHeader config={displayConfig} /> : null}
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
  columnCount,
  displayMode = 'auto',
  displayConfig = null,
  expandedKeys = EMPTY_EXPANDED_KEYS,
  emptyText = '还没有生成结果',
  emptyAction,
  footer,
  fullscreen = false,
  renderMarker,
  showDiagnostics = false,
  onFeedback,
  onCopyDisplay,
  onToggleExpanded,
}: {
  items: string[]
  visibleLimit?: number
  density?: ResultDensity
  columnCount?: number
  displayMode?: ResultDisplayMode
  displayConfig?: MaterialGroupDisplayConfig | null
  expandedKeys?: Set<string>
  emptyAction?: ReactNode
  emptyText?: ReactNode
  footer?: ReactNode
  fullscreen?: boolean
  renderMarker?: (index: number) => ReactNode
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
  const displayInputKey = useMemo(() => displayInputsRuntimeKey(displayInputs), [displayInputs])
  const markdownConfig = useMemo(() => normalizeDisplayConfig(displayConfig).markdown, [displayConfig])
  const resolvedMode = resolveResultViewMode(displayMode, displayItems, items.length, fullscreen, density)
  const contentMinWidth = useMemo(() => resultGridContentMinWidth(displayItems), [displayItems])
  const [setColumnContainer, virtualColumns] = useResultGridColumns(fullscreen, resolvedMode, density, columnCount, contentMinWidth)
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
  const plainPresentation = !fullscreen && displayMode === 'auto' && !displayConfig?.presetId && !displayConfig?.fieldMappings?.length && (!displayConfig?.defaultMode || displayConfig.defaultMode === 'auto')
  const renderDisplay = (display: DisplayItem) => {
    const cardKey = `text-${display.index}`
    const isExpanded = expandedKeys.has(cardKey)
    const itemMode = resolveItemDisplayMode(displayMode, resolvedMode, display)
    const card = (
      <ResultDisplayCard
        cardKey={cardKey}
        fullscreen={fullscreen}
        renderMarker={renderMarker}
        showFullSource={fullscreen}
        plainPresentation={plainPresentation}
        display={display}
        mode={itemMode}
        isExpanded={isExpanded}
        readerConfig={displayConfig?.reader}
        markdownConfig={markdownConfig}
        safeRenderer={displayConfig?.featureFlags?.safeRenderer !== false}
        showDiagnostics={showDiagnostics}
        onFeedback={onFeedback}
        onCopyDisplay={onCopyDisplay}
        key={`${display.index}-${display.id}`}
        onToggleExpanded={onToggleExpanded}
      />
    )
    return fullscreen && resolvedMode === 'table' ? <ResultTableRow key={display.id} display={display}>{card}</ResultTableRow> : card
  }

  return (
    <div
      className={`text-result-preview ${fullscreen ? 'fullscreen' : ''} ${density} mode-${resolvedMode} ${virtualEnabled ? 'virtualized' : ''} ${fullscreen ? `result-collection collection-${resolvedMode}` : ''}`}
      ref={setResultContainer}
    >
      {displayItems.length ? (
        <div className="text-result-list" role={fullscreen && resolvedMode === 'table' ? 'table' : undefined} aria-rowcount={fullscreen && resolvedMode === 'table' ? items.length + 1 : undefined}
          style={fullscreen && !virtualEnabled && resolvedMode === 'card' ? { gridTemplateColumns: `repeat(${virtualColumns}, minmax(0, 1fr))` } : undefined}>
          {fullscreen && resolvedMode === 'table' ? <ResultTableHeader config={displayConfig} /> : null}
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
        <NativeEmptyState className="text-result-empty" title="准备好，开始生成" description={emptyText} action={emptyAction} />
      )}
      {footer}
    </div>
  )
}


function useDisplayItems(inputs: DisplayInput[]) {
  const [displayCache] = useState(() => new Map<string, DisplayItem>())
  const inputKey = useMemo(() => displayInputsRuntimeKey(inputs), [inputs])
  const workerEnabled = shouldUseDisplayWorker(inputs)
  const [workerItems, setWorkerItems] = useState<{ inputKey: string; items: DisplayItem[] } | null>(null)
  const [workerFailureKey, setWorkerFailureKey] = useState('')
  const initialWorkerItems = useMemo(() => {
    if (!workerEnabled) return null
    return initialDisplayWorkerItems(displayCache, inputs, DISPLAY_WORKER_FIRST_BATCH)
  }, [displayCache, inputs, workerEnabled])

  useEffect(() => {
    if (!workerEnabled) {
      const resetTimer = window.setTimeout(() => setWorkerItems(null), 0)
      return () => window.clearTimeout(resetTimer)
    }

    let cancelled = false
    let workerTimeoutId: number | null = null
    let jobId = 0

    const clearWorkerTimeout = () => {
      if (workerTimeoutId === null) return
      window.clearTimeout(workerTimeoutId)
      workerTimeoutId = null
    }

    workerTimeoutId = window.setTimeout(() => {
      if (cancelled) return
      cancelled = true
      subscription.cancel()
      setWorkerItems(null)
      setWorkerFailureKey(inputKey)
    }, Math.max(DISPLAY_WORKER_TIMEOUT_MS, displayWorkerTimeoutMs(inputs)))

    const subscription = subscribeDisplayWorker(inputKey, inputs, DISPLAY_WORKER_BATCH_SIZE, {
      onMessage: (workerMessage) => {
      if (cancelled) return
      const message = normalizeDisplayWorkerResponse(workerMessage, jobId, inputs.length)
      if (!message) {
        clearWorkerTimeout()
        subscription.cancel()
        setWorkerItems(null)
        setWorkerFailureKey(inputKey)
        return
      }
      if (message.error) {
        clearWorkerTimeout()
        subscription.cancel()
        setWorkerItems(null)
        setWorkerFailureKey(inputKey)
        return
      }
      setWorkerItems((current) => {
        const next =
          current?.inputKey === inputKey && current.items.length === inputs.length
            ? [...current.items]
            : [...(initialWorkerItems ?? [])]
        message.items.forEach((item, offset) => {
          const sourceInput = inputs[message.start + offset]
          const sourceText = typeof sourceInput?.text === 'string' ? sourceInput.text : ''
          const hydratedItem = { ...item, body: sourceText, rawText: sourceText }
          next[message.start + offset] = hydratedItem
          if (sourceInput) setDisplayCacheEntry(displayCache, displayRuntimeCacheKey(sourceInput), hydratedItem)
        })
        trimDisplayCache(displayCache)
        return { inputKey, items: next }
      })
      if (message.done) {
        clearWorkerTimeout()
        subscription.cancel()
      }
      },
      onError: () => {
        clearWorkerTimeout()
        if (!cancelled) {
          setWorkerItems(null)
          setWorkerFailureKey(inputKey)
        }
      },
    })
    jobId = subscription.jobId

    return () => {
      cancelled = true
      clearWorkerTimeout()
      subscription.cancel()
    }
  }, [displayCache, initialWorkerItems, inputKey, inputs, workerEnabled])

  useEffect(() => () => {
    // 持有组件卸载时清空展示缓存，避免长文本条目在视图切换后继续占用内存
    clearDisplayCache(displayCache)
  }, [displayCache])

  return useMemo(() => {
    if (workerEnabled && workerItems?.inputKey === inputKey && workerItems.items.length === inputs.length) {
      return workerItems.items
    }
    if (workerEnabled && workerFailureKey !== inputKey) return initialWorkerItems ?? []
    return inputs.map((input) => boundedSynchronousDisplayItem(displayCache, input))
  }, [displayCache, initialWorkerItems, inputKey, inputs, workerEnabled, workerFailureKey, workerItems])
}

function shouldUseDisplayWorker(inputs: DisplayInput[]) {
  if (!displayInputsExceedSyncBudget(inputs, DISPLAY_WORKER_THRESHOLD)) return false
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
  const offsetsRef = useRef(offsets)
  const scheduleSyncRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    offsetsRef.current = offsets
    scheduleSyncRef.current?.()
  }, [offsets])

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
      const activeOffsets = offsetsRef.current
      const containerTop = container.getBoundingClientRect().top
      const scrollerRect = scroller.getBoundingClientRect()
      const scrollTop = Math.max(0, scrollerRect.top - containerTop)
      const viewportHeight = scroller.clientHeight || window.innerHeight
      const firstVisible = findVirtualIndex(activeOffsets, scrollTop)
      const lastVisible = findVirtualIndex(activeOffsets, scrollTop + viewportHeight)
      const start = Math.max(0, firstVisible - VIRTUAL_OVERSCAN)
      const end = Math.min(total, lastVisible + VIRTUAL_OVERSCAN + 1)
      const nextRange = {
        key: resetKey,
        start,
        end,
        before: activeOffsets[start] ?? 0,
        after: Math.max(0, (activeOffsets[total] ?? 0) - (activeOffsets[end] ?? 0)),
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
    scheduleSyncRef.current = scheduleUpdate

    scheduleUpdate()
    scroller.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      if (scheduleSyncRef.current === scheduleUpdate) scheduleSyncRef.current = null
      if (frame) window.cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      if (scrollStateRef.current.element === scroller) {
        scrollStateRef.current = { element: null, firstVisible: 0 }
      }
    }
  }, [containerElement, enabled, resetKey, total])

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

const ResultDisplayCard = memo(function ResultDisplayCard({
  cardKey,
  display,
  mode,
  isExpanded,
  readerConfig,
  markdownConfig,
  forceMarkdown = false,
  fullscreen = false,
  renderMarker,
  plainPresentation = false,
  showFullSource = false,
  sourceLabel,
  sourceType,
  showMediaDetails = false,
  allowComplexMarkdown = false,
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
  cardKey?: string
  display: DisplayItem
  mode: ResultItemDisplayMode
  isExpanded: boolean
  readerConfig?: DisplayReaderConfig
  markdownConfig?: DisplayMarkdownConfig
  forceMarkdown?: boolean
  fullscreen?: boolean
  renderMarker?: (index: number) => ReactNode
  plainPresentation?: boolean
  showFullSource?: boolean // 全屏各密度均直接展示原文，不提供展开/收起操作。
  sourceLabel?: string
  sourceType?: 'text' | 'image' | 'gallery' | 'mixed'
  showMediaDetails?: boolean
  allowComplexMarkdown?: boolean
  safeRenderer?: boolean
  showDiagnostics?: boolean
  assetSlots?: Array<MaterialAsset | null>
  imageIndexes?: number[]
  resultImages?: PreviewImage[]
  onFeedback?: (display: DisplayItem) => void
  onCopyDisplay?: (display: DisplayItem) => void
  onToggleExpanded?: (key: string, display?: DisplayItem) => void
  onOpenImage?: (images: PreviewImage[], index: number) => void
  measureRef?: (element: HTMLElement | null) => void
}) {
  const [actionsOpen, setActionsOpen] = useState(false)
  const [forcedMarkdownText, setForcedMarkdownText] = useState('')
  const [mediaDimensions, setMediaDimensions] = useState<Record<number, string>>({})
  const handleCopyDisplay = useCallback(() => {
    onCopyDisplay?.(display)
  }, [display, onCopyDisplay])
  const handleFeedback = useCallback(() => {
    onFeedback?.(display)
  }, [display, onFeedback])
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
  const showRaw = showFullSource || mode === 'raw' || (isExpanded && Boolean(rawText))
  const showFields = !showFullSource && mode !== 'raw' && mode !== 'reader' && mode !== 'list' && visibleFields.length > 0
  const showFieldTable = showFields && (mode === 'table' || display.kind === 'table')
  const initialBodyText = forceMarkdown
    ? rawText
    : showRaw
      ? rawText
      : mode === 'reader'
        ? display.body || display.summary || rawText
        : (mode === 'list' && !fullscreen) || showFields
          ? ''
          : display.body
  const bodyDocument = fullscreen && !showRaw ? splitResultDocument(initialBodyText, display.title, true) : undefined
  const bodyWithoutTitle = bodyDocument?.heading === display.title ? bodyDocument.body : initialBodyText
  // 只去重完整标题行，且必须留下有效正文，避免单行素材的正文和标题同时隐藏。
  const bodyText = /\S/.test(bodyWithoutTitle) ? bodyWithoutTitle : initialBodyText
  const titleRepeatedByBody = display.kind === 'code'
    || equivalentDisplayText(display.title, bodyText)
    || equivalentDisplayText(display.title, rawText)
  /* eslint-disable react-hooks/preserve-manual-memoization -- bodyText 是本次渲染的字符串标量；保留 memo 避免工具栏状态变化时重复扫描超长正文。 */
  const markdownDecision = useMemo(
    () => markdownRenderDecision(bodyText, display.kind, markdownConfig, {
      allowComplex: allowComplexMarkdown || forceMarkdown || forcedMarkdownText === bodyText,
      force: forceMarkdown || forcedMarkdownText === bodyText,
    }),
    [allowComplexMarkdown, bodyText, display.kind, forceMarkdown, forcedMarkdownText, markdownConfig],
  )
  /* eslint-enable react-hooks/preserve-manual-memoization */
  const showMarkdown = !showRaw && markdownDecision.render
  const fallbackNotice = !showRaw ? markdownFallbackNotice(markdownDecision) : null
  const rawTextAlreadyVisible = equivalentDisplayText(rawText, display.title) ||
    equivalentDisplayText(rawText, bodyText) ||
    (mode === 'list' && equivalentDisplayText(rawText, listSummary))
  const canExpand =
    !showFullSource && mode !== 'raw' &&
    Boolean(rawText) &&
    (fullscreen || !rawTextAlreadyVisible) &&
    (fullscreen || display.duplicateBody ||
      display.fields.length > 0 ||
      rawText.length > 180 ||
      display.diagnostics.metrics.lineCount > 5)
  const compactContent = !hasMedia && display.kind === 'plain' && rawText.length <= 180 && display.diagnostics.metrics.lineCount <= 3 && !showFields && !showMarkdown
  const cardClass = [
    'media-result-card',
    plainPresentation && display.kind === 'plain' && !hasMedia && !visibleFields.length ? 'automatic-plain-result' : '',
    `kind-${display.kind}`,
    `mode-${mode}`,
    `layout-${display.layoutHint}`,
    hasMedia ? 'has-media' : 'text-only',
    isExpanded && !showFullSource ? 'expanded' : '',
    display.quality.score < 75 ? 'low-quality' : '',
    ...readerTypographyClassNames(readerConfig),
    compactContent ? 'compact-content' : '',
  ].filter(Boolean).join(' ')

  if (mode === 'document' || (fullscreen && mode === 'raw')) {
    const document = fullscreen ? splitResultDocument(rawText, display.title, mode === 'raw') : { heading: undefined, body: rawText }
    return (
      <ResultDocumentItem
        display={display}
        rawText={document.body}
        heading={document.heading}
        plain={mode === 'raw'}
        readerClassName={readerTypographyClassNames(readerConfig).join(' ')}
        markdownConfig={markdownConfig}
        allowComplexMarkdown={allowComplexMarkdown}
        safeRenderer={safeRenderer}
        actionsOpen={actionsOpen}
        onActionsOpenChange={setActionsOpen}
        onCopyDisplay={onCopyDisplay ? handleCopyDisplay : undefined}
        onFeedback={onFeedback ? handleFeedback : undefined}
        measureRef={measureRef}
      >
        {showDiagnostics ? <DisplayDiagnosticsPanel display={display} /> : null}
        {hasMedia ? (
          <ResultImages
            assetSlots={assetSlots}
            imageIndexes={imageIndexes}
            resultImages={resultImages}
            onOpenImage={onOpenImage}
          />
        ) : null}
      </ResultDocumentItem>
    )
  }

  const card = (
    <article
      className={cardClass}
      data-result-mark-index={renderMarker ? display.index : undefined}
      ref={measureRef}
      onLoadCapture={fullscreen ? (event) => {
        const image = event.target
        if (!(image instanceof HTMLImageElement) || !image.naturalWidth) return
        const id = Number(image.closest<HTMLElement>('[data-result-asset]')?.dataset.resultAsset)
        if (!Number.isFinite(id)) return
        const size = `${image.naturalWidth} × ${image.naturalHeight}`
        setMediaDimensions((current) => current[id] === size ? current : { ...current, [id]: size })
      } : undefined}
      onContextMenu={(event) => {
        if (!onCopyDisplay && !onFeedback) return
        event.preventDefault()
        setActionsOpen(true)
      }}
    >
        {renderMarker?.(display.index)}
        <div className="media-result-content">
          <div className="media-result-card-head">
            <div>
              <span className="media-result-card-meta">
                <span>{display.index + 1}</span>
                <span>{fullscreen ? `· ${{ text: '文本', image: '图片', gallery: '图集', mixed: '图文' }[sourceType ?? 'text']}` : displayKindLabel(display.kind)}</span>
                {fullscreen && sourceLabel ? <em>· {sourceLabel}</em> : subtitle && !fullscreen ? <em>{subtitle}</em> : null}
              </span>
              {fullscreen && hasMedia ? <ResultImages assetSlots={assetSlots} imageIndexes={imageIndexes} resultImages={resultImages} onOpenImage={onOpenImage} /> : null}
              {!showFullSource && !titleRepeatedByBody ? <strong title={display.title}>{display.title}</strong> : null}
              {!showFullSource && display.quality.score < 75 ? (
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
                    {onCopyDisplay ? <NativeButton type="button" onClick={() => { setActionsOpen(false); onCopyDisplay(display) }}>复制</NativeButton> : null}
                    {/* 复制排版取这张卡渲染后的 DOM，粘到文档里保留标题、列表与表格。 */}
                    <NativeButton type="button" onClick={(event) => {
                      const card = event.currentTarget.closest(DISPLAY_CARD_SELECTOR)
                      setActionsOpen(false)
                      runUiAction(() => copyRenderedElement(card, rawText))
                    }}>复制排版</NativeButton>
                    {onFeedback ? <NativeButton type="button" onClick={() => { setActionsOpen(false); onFeedback(display) }}>展示反馈</NativeButton> : null}
                  </div>
                </NativePopover>
              </span>
            ) : null}
          </div>

          {mode === 'list' && !fullscreen && !showRaw && listSummary ? (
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

          {fallbackNotice ? (
            <div className="display-markdown-fallback" role="status">
              <span>{fallbackNotice.message}</span>
              {fallbackNotice.canForce ? (
                <NativeButton className="native-action-button compact" type="button" onClick={() => setForcedMarkdownText(bodyText)}>
                  尝试排版
                </NativeButton>
              ) : null}
            </div>
          ) : null}

          {bodyText ? (
            <div className="display-body-clamp-measure">
              {showMarkdown ? (
                <Suspense fallback={<pre className="display-raw-text" aria-label="正在加载排版">{bodyText}</pre>}>
                  <LazyMarkdownDisplay source={bodyText} config={markdownConfig} />
                </Suspense>
              ) : (
                <Suspense fallback={<pre className={showRaw || fallbackNotice ? 'display-raw-text' : ''}>{bodyText}</pre>}>
                  <LazyDisplayPlainBody
                    className={showRaw || fallbackNotice ? 'display-raw-text' : ''}
                    enabled={readerConfig?.linkify !== false && display.kind !== 'code'}
                    highlightKeywords={showRaw || fallbackNotice ? undefined : readerConfig?.highlightKeywords}
                    text={bodyText}
                  />
                </Suspense>
              )}
            </div>
          ) : null}

          {fullscreen && hasMedia && showMediaDetails ? <small className="result-media-info">{assetSlots.filter((asset): asset is MaterialAsset => Boolean(asset)).map((asset) => `${asset.fileName}${mediaDimensions[asset.id] ? ` · ${mediaDimensions[asset.id]}` : ''} · ${formatFileSize(asset.fileSize)}`).join(' · ')}</small> : null}

          {canExpand ? (
            <NativeButton
              className="result-expand-button"
              type="button"
              aria-expanded={isExpanded}
              onClick={() => onToggleExpanded?.(cardKey ?? `${display.index}`, display)}
            >
              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span>{isExpanded ? '收起原文' : '查看原文'}</span>
            </NativeButton>
          ) : null}

          {showDiagnostics ? <DisplayDiagnosticsPanel display={display} /> : null}

          {hasMedia && !fullscreen ? (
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

  const rendererResetKey = [
    mode,
    forceMarkdown ? 'forced' : 'auto',
    markdownConfig?.enabled,
    markdownConfig?.autoDetect,
    markdownConfig?.renderMermaid,
    markdownConfig?.maxRenderChars,
    markdownConfig?.highlightCode,
    markdownConfig?.showLineNumbers,
    markdownConfig?.showCodeHeader,
    markdownConfig?.maxHighlightChars,
    markdownConfig?.linkify,
  ].join(':')
  return safeRenderer ? <DisplayCardBoundary display={display} resetKey={rendererResetKey} onCopy={onCopyDisplay ? handleCopyDisplay : undefined}>{card}</DisplayCardBoundary> : card
})

function normalizeDisplayFragment(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

function equivalentDisplayText(first: string, second: string) {
  if (first.length > DISPLAY_SYNC_TEXT_BUDGET || second.length > DISPLAY_SYNC_TEXT_BUDGET) {
    // 展示正文只会由原文裁剪而来；超出同步预算时以长度判定，避免相等字符串比较扫描整篇正文。
    return first.length === second.length
  }
  if (first === second) return true
  return normalizeDisplayFragment(first) === normalizeDisplayFragment(second)
}

export class DisplayCardBoundary extends Component<
  { display: DisplayItem; resetKey: string; children: ReactNode; onCopy?: () => void },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidUpdate(previous: Readonly<{ display: DisplayItem; resetKey: string; children: ReactNode; onCopy?: () => void }>) {
    const contentChanged = previous.display.id !== this.props.display.id ||
      visibleRawText(previous.display) !== visibleRawText(this.props.display) ||
      previous.resetKey !== this.props.resetKey
    if (this.state.failed && contentChanged) this.setState({ failed: false })
  }

  render() {
    if (this.state.failed) {
      return <DisplayCardErrorFallback display={this.props.display} onCopy={this.props.onCopy} />
    }
    return this.props.children
  }
}

export function DisplayCardErrorFallback({ display, onCopy }: { display: DisplayItem; onCopy?: () => void }) {
  return (
    <article className="media-result-card mode-raw layout-raw display-card-error">
      <span className="media-result-index">{display.index + 1}</span>
      <div className="media-result-content">
        <div className="media-result-card-head">
          <div>
            <strong>展示失败，已切换原文</strong>
            <em>{display.subtitle}</em>
          </div>
          {onCopy ? (
            <NativeButton className="native-action-button" type="button" onClick={onCopy}>复制原文</NativeButton>
          ) : null}
        </div>
        <pre className="display-raw-text">{visibleRawText(display)}</pre>
      </div>
    </article>
  )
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
  const fullSrc = materialAssetImageSrc(asset, 'full')
  const imageRef = useRef<HTMLImageElement>(null)
  const [requestedFullSrc, setRequestedFullSrc] = useState('')
  const [failedSrc, setFailedSrc] = useState(() => (failedImageSrcCache.has(src) ? src : ''))
  const [retryKey, setRetryKey] = useState(0)
  const thumbnailFailed = failedSrc === src || failedImageSrcCache.has(src)
  const fullFailed = failedSrc === fullSrc || failedImageSrcCache.has(fullSrc)
  const displaySrc = fullSrc && !fullFailed && (requestedFullSrc === fullSrc || thumbnailFailed) ? fullSrc : src

  useImageResolutionUpgrade({ imageRef, src, fullSrc, enabled: displaySrc === src && !fullFailed, onUpgrade: setRequestedFullSrc })

  useEffect(() => {
    const timer = window.setTimeout(() => setFailedSrc(failedImageSrcCache.has(src) ? src : ''), 0)
    return () => window.clearTimeout(timer)
  }, [src])

  if (thumbnailFailed && displaySrc === src) {
    return (
      <div className="material-image-missing" title={asset.fileName}>
        <span>图片文件缺失</span>
        <NativeButton
          className="native-action-button compact"
          type="button"
          onClick={() => {
            failedImageSrcCache.delete(src)
            if (fullSrc) failedImageSrcCache.delete(fullSrc)
            setFailedSrc('')
            setRequestedFullSrc('')
            setRetryKey((key) => key + 1)
          }}
        >
          重试
        </NativeButton>
      </div>
    )
  }

  return (
    <div
      className="media-result-image-frame"
      data-result-asset={asset.id}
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
          key={retryKey}
          ref={imageRef}
          src={displaySrc}
          alt={asset.fileName}
          loading="lazy"
          decoding="async"
          onError={
            () => {
            // 原图失效时仍保留可用缩略图，不把整个图片误报成缺失。
            rememberFailedImageSrc(displaySrc)
            setFailedSrc(displaySrc)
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