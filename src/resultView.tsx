import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  DISPLAY_ALGORITHM_VERSION,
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
import { materialAssetImageSrc } from './modules/appSupport'
import type {
  MaterialAsset,
  MediaHistoryPayload,
  PreviewImage,
  ImageViewerState,
  ResultDensity,
} from './resultTypes'
import {
  NativeButton,
  NativeEmptyState,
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
const failedImageSrcCache = new Set<string>()
// 中文注释：是什么：lazy 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 lazy 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
const LazyMarkdownDisplay = lazy(() =>
  // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  import('./MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)

// 中文注释：是什么：ResultDensityToggle 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
      options={[
        { value: 'comfortable', label: '舒适' },
        { value: 'standard', label: '标准' },
        { value: 'compact', label: '紧凑' },
        { value: 'presentation', label: '演示' },
      ]}
      value={density}
    />
  )
}

// 中文注释：是什么：ResultDisplayModeToggle 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (value) => ({
        value,
        label: displayModeLabel(value),
      }))}
      title="结果展示方式"
      value={mode}
    />
  )
}

// 中文注释：是什么：LoadMoreButton 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (hiddenCount <= 0) {
      lastAutoLoadKeyRef.current = ''
      return
    }

    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    const autoLoadKey = `${hiddenCount}:${nextCount}`
    // 中文注释：是什么：loadNextPage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadNextPage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const loadNextPage = () => {
      if (lastAutoLoadKeyRef.current === autoLoadKey) return
      lastAutoLoadKeyRef.current = autoLoadKey
      onLoad()
    }
    const observer = new IntersectionObserver(
      // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
      (entries) => {
        // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        if (entries.some((entry) => entry.isIntersecting)) loadNextPage()
      },
      { root: null, rootMargin: '360px 0px', threshold: 0 },
    )

    observer.observe(node)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => observer.disconnect()
  }, [hiddenCount, nextCount, onLoad])

  if (hiddenCount <= 0) return null

  return (
    <div ref={sentinelRef} className="load-more-button load-more-sentinel" role="status" aria-live="polite">
      自动加载 {nextCount} 条
    </div>
  )
}

// 中文注释：是什么：MediaResultGrid 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  showDiagnostics?: boolean
  onFeedback?: (display: DisplayItem) => void
  onCopyDisplay?: (display: DisplayItem) => void
  onToggleExpanded?: (key: string, display?: DisplayItem) => void
  onOpenImage?: (images: PreviewImage[], index: number) => void
}) {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const entrySources = useMemo(() => {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
    const assetsByItemId = new Map<number, MaterialAsset[]>()
    // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    assets.forEach((asset) => {
      const current = assetsByItemId.get(asset.itemId) ?? []
      current.push(asset)
      assetsByItemId.set(asset.itemId, current)
    })

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const payloadAssetSlots = item.assetIds.map((assetId) => assetMap.get(assetId) ?? null)
      const fallbackAssetSlots = assetsByItemId.get(itemId) ?? []
      const assetSlots =
        // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        payloadAssetSlots.length && payloadAssetSlots.some((asset) => materialAssetImageSrc(asset))
          ? payloadAssetSlots
          : fallbackAssetSlots
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const itemAssets = assetSlots.filter((asset): asset is MaterialAsset => Boolean(asset))
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const availableImageCount = assetSlots.filter((asset) => materialAssetImageSrc(asset)).length

      return {
        itemId,
        index,
        item,
        displayInput: {
          id: `media-${index}-${itemId}`,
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
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const displayInputs = useMemo(() => entrySources.map((source) => source.displayInput), [entrySources])
  const displayItems = useDisplayItems(displayInputs)
  const resultImages: PreviewImage[] = []
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const entryModels = entrySources.map((source, sourceIndex) => {
    const display = displayItems[sourceIndex] ?? buildPendingDisplayItem(source.displayInput)
    let itemImageIndex = 0
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    entryModels.map((model) => model.display),
    payload.sequence.length,
  )
  const [
    setVirtualContainer,
    virtualStart,
    virtualEnd,
    virtualBefore,
    virtualAfter,
    virtualEnabled,
    measureVirtualItem,
  ] = useVirtualResultWindow(
    entryModels.length,
    virtualRowHeight(resolvedMode, density),
    !fullscreen && entryModels.length > VIRTUAL_RESULT_THRESHOLD,
  )
  const visibleModels = entryModels.slice(virtualStart, virtualEnd)

  return (
    <div
      className={`media-result-grid ${fullscreen ? 'fullscreen' : ''} ${density} mode-${resolvedMode} ${virtualEnabled ? 'virtualized' : ''}`}
      ref={setVirtualContainer}
    >
      {virtualBefore ? <div className="result-virtual-spacer" style={{ height: virtualBefore }} /> : null}
      {visibleModels.map(
        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (model) => {
        const cardKey = `media-${model.index}`
        const isExpanded = expandedKeys.has(cardKey)
        const itemMode = resolveItemDisplayMode(displayMode, resolvedMode, model.display)

        return (
          <ResultDisplayCard
            key={`${model.index}-${model.itemId}-${model.assetSlots.map(
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (asset) => asset?.id ?? 'missing').join('-')}`}
            display={model.display}
            mode={itemMode}
            isExpanded={isExpanded}
            readerConfig={displayConfig?.reader}
            markdownConfig={normalizeDisplayConfig(model.displayInput.config).markdown}
            safeRenderer={displayConfig?.featureFlags?.safeRenderer !== false}
            showDiagnostics={showDiagnostics}
            onFeedback={
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onFeedback?.(model.display)}
            onCopyDisplay={
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onCopyDisplay?.(model.display)}
            assetSlots={model.assetSlots}
            imageIndexes={model.imageIndexes}
            resultImages={resultImages}
            onToggleExpanded={
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onToggleExpanded?.(cardKey, model.display)}
            onOpenImage={onOpenImage}
            measureRef={virtualEnabled ?
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (element) => measureVirtualItem(model.index, element) : undefined}
          />
        )
      })}
      {virtualAfter ? <div className="result-virtual-spacer" style={{ height: virtualAfter }} /> : null}
    </div>
  )
}

// 中文注释：是什么：TextResultPreview 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const visibleRawItems = useMemo(() => items.slice(0, visibleLimit ?? items.length), [items, visibleLimit])
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const displayInputs = useMemo(() => visibleRawItems.map((item, index) => ({
      id: `text-${index}`,
      index,
      text: item,
      itemType: 'text' as const,
      config: displayConfig,
    }),
  ), [displayConfig, visibleRawItems])
  const displayItems = useDisplayItems(displayInputs)
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const markdownConfig = useMemo(() => normalizeDisplayConfig(displayConfig).markdown, [displayConfig])
  const resolvedMode = resolveResultDisplayMode(displayMode, displayItems, items.length)
  const [
    setVirtualContainer,
    virtualStart,
    virtualEnd,
    virtualBefore,
    virtualAfter,
    virtualEnabled,
    measureVirtualItem,
  ] = useVirtualResultWindow(
    displayItems.length,
    virtualRowHeight(resolvedMode, density),
    !fullscreen && displayItems.length > VIRTUAL_RESULT_THRESHOLD,
  )
  const visibleDisplayItems = displayItems.slice(virtualStart, virtualEnd)

  return (
    <div
      className={`text-result-preview ${fullscreen ? 'fullscreen' : ''} ${density} mode-${resolvedMode} ${virtualEnabled ? 'virtualized' : ''}`}
      ref={setVirtualContainer}
    >
      {displayItems.length ? (
        <div className="text-result-list">
          {virtualBefore ? <div className="result-virtual-spacer" style={{ height: virtualBefore }} /> : null}
          {visibleDisplayItems.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (display) => {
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
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onFeedback?.(display)}
                onCopyDisplay={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onCopyDisplay?.(display)}
                key={`${display.index}-${display.rawText}`}
                onToggleExpanded={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onToggleExpanded?.(cardKey, display)}
                measureRef={virtualEnabled ?
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (element) => measureVirtualItem(display.index, element) : undefined}
              />
            )
          })}
          {virtualAfter ? <div className="result-virtual-spacer" style={{ height: virtualAfter }} /> : null}
        </div>
      ) : (
        <NativeEmptyState className="text-result-empty" title="还没有结果" description={emptyText} action={emptyAction} />
      )}
    </div>
  )
}

type DisplayWorkerResponse = {
  jobId: number
  start: number
  items: DisplayItem[]
  done: boolean
  error?: string
}

// 中文注释：是什么：useDisplayItems 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useDisplayItems 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
function useDisplayItems(inputs: DisplayInput[]) {
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [displayCache] = useState(() => new Map<string, DisplayItem>())
  const inputKey = displayInputsKey(inputs)
  const workerEnabled = shouldUseDisplayWorker(inputs)
  const [workerItems, setWorkerItems] = useState<{ inputKey: string; items: DisplayItem[] } | null>(null)
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const initialWorkerItems = useMemo(() => {
    if (!workerEnabled) return null
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return inputs.map((input, index) =>
      index < DISPLAY_WORKER_FIRST_BATCH ? cachedDisplayItem(displayCache, input) : buildPendingDisplayItem(input),
    )
  }, [displayCache, inputs, workerEnabled])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!workerEnabled) {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      window.setTimeout(() => setWorkerItems(null), 0)
      return
    }

    // 中文注释：是什么：clearWorkerTimeout 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearWorkerTimeout 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const clearWorkerTimeout = () => {
      if (workerTimeoutId === null) return
      window.clearTimeout(workerTimeoutId)
      workerTimeoutId = null
    }

    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    workerTimeoutId = window.setTimeout(() => {
      if (cancelled) return
      cancelled = true
      worker.terminate()
      setWorkerItems(null)
    }, DISPLAY_WORKER_TIMEOUT_MS)

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    worker.onmessage = (event: MessageEvent<DisplayWorkerResponse>) => {
      const message = event.data
      if (cancelled || message.jobId !== jobId) return
      if (message.error) {
        clearWorkerTimeout()
        setWorkerItems(null)
        return
      }
      // 中文注释：是什么：setWorkerItems 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setWorkerItems 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setWorkerItems((current) => {
        const next =
          current?.inputKey === inputKey && current.items.length === inputs.length
            ? [...current.items]
            : [...(initialWorkerItems ?? [])]
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        message.items.forEach((item, offset) => {
          next[message.start + offset] = item
          const sourceInput = inputs[message.start + offset]
          if (sourceInput) displayCache.set(displayCacheKey(sourceInput), item)
        })
        trimDisplayCache(displayCache)
        return { inputKey, items: next }
      })
      if (message.done) clearWorkerTimeout()
    }
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    worker.onerror = () => {
      clearWorkerTimeout()
      if (!cancelled) setWorkerItems(null)
    }
    worker.postMessage({ jobId, inputs, batchSize: DISPLAY_WORKER_BATCH_SIZE })

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      cancelled = true
      clearWorkerTimeout()
      worker.terminate()
    }
  }, [displayCache, initialWorkerItems, inputKey, inputs, workerEnabled])

  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useMemo(() => {
    if (workerEnabled && workerItems?.inputKey === inputKey && workerItems.items.length === inputs.length) {
      return workerItems.items
    }
    if (workerEnabled) return initialWorkerItems ?? []
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return inputs.map((input) => cachedDisplayItem(displayCache, input))
  }, [displayCache, initialWorkerItems, inputKey, inputs, workerEnabled, workerItems])
}

// 中文注释：是什么：shouldUseDisplayWorker 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shouldUseDisplayWorker 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function shouldUseDisplayWorker(inputs: DisplayInput[]) {
  if (inputs.length <= DISPLAY_WORKER_THRESHOLD) return false
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return inputs.some((input) => normalizeDisplayConfig(input.config).featureFlags.worker)
}

// 中文注释：是什么：displayInputsKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayInputsKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayInputsKey(inputs: DisplayInput[]) {
  return inputs.map(displayCacheKey).join('\n')
}

// 中文注释：是什么：useVirtualResultWindow 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useVirtualResultWindow 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
function useVirtualResultWindow(total: number, estimatedRowHeight: number, enabled: boolean) {
  const [containerElement, setContainerElement] = useState<HTMLDivElement | null>(null)
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [measuredHeights, setMeasuredHeights] = useState(() => new Map<number, number>())
  const measuredHeightsRef = useRef(measuredHeights)
  const observers = useRef(new Map<number, ResizeObserver>())
  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const setVirtualContainer = useCallback((element: HTMLDivElement | null) => {
    setContainerElement(element)
  }, [])
  const [range, setRange] = useState({
    start: 0,
    end: total,
    before: 0,
    after: 0,
  })
  const offsets = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => buildVirtualOffsets(total, estimatedRowHeight, measuredHeights),
    [estimatedRowHeight, measuredHeights, total],
  )

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    measuredHeightsRef.current = measuredHeights
  }, [measuredHeights])

  // 中文注释：是什么：useCallback 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useCallback 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const measureVirtualItem = useCallback((index: number, element: HTMLElement | null) => {
    const existingObserver = observers.current.get(index)
    if (existingObserver) {
      existingObserver.disconnect()
      observers.current.delete(index)
    }
    if (!element || !enabled) return

    // 中文注释：是什么：updateHeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateHeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const updateHeight = () => {
      const nextHeight = Math.ceil(element.getBoundingClientRect().height)
      const currentHeight = measuredHeightsRef.current.get(index)
      if (nextHeight > 0 && Math.abs((currentHeight ?? 0) - nextHeight) > 1) {
        const nextMeasurements = new Map(measuredHeightsRef.current)
        nextMeasurements.set(index, nextHeight)
        measuredHeightsRef.current = nextMeasurements
        setMeasuredHeights(nextMeasurements)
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
  }, [enabled])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => () => {
    // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    observers.current.forEach((observer) => observer.disconnect())
    observers.current.clear()
  }, [])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    const container = containerElement
    if (!container || !enabled) return

    const scroller = nearestScrollableParent(container)
    let frame = 0
    // 中文注释：是什么：update 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        start,
        end,
        before: offsets[start] ?? 0,
        after: Math.max(0, (offsets[total] ?? 0) - (offsets[end] ?? 0)),
      }
      // 中文注释：是什么：setRange 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setRange 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setRange((current) => {
        if (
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
    // 中文注释：是什么：scheduleUpdate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scheduleUpdate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }

    scheduleUpdate()
    scroller.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [containerElement, enabled, offsets, total])

  const effectiveRange = enabled && containerElement
    ? range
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

// 中文注释：是什么：buildVirtualOffsets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildVirtualOffsets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function buildVirtualOffsets(total: number, estimatedRowHeight: number, measuredHeights: Map<number, number>) {
  const offsets = new Array<number>(total + 1)
  offsets[0] = 0
  for (let index = 0; index < total; index += 1) {
    offsets[index + 1] = offsets[index] + (measuredHeights.get(index) ?? estimatedRowHeight)
  }
  return offsets
}

// 中文注释：是什么：findVirtualIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 findVirtualIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function findVirtualIndex(offsets: number[], position: number) {
  let low = 0
  let high = Math.max(0, offsets.length - 1)
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (offsets[mid] <= position) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return Math.max(0, low - 1)
}

// 中文注释：是什么：nearestScrollableParent 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nearestScrollableParent 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function nearestScrollableParent(element: HTMLElement) {
  let current: HTMLElement | null = element.parentElement
  while (current) {
    const style = window.getComputedStyle(current)
    if (/(auto|scroll)/.test(`${style.overflow}${style.overflowY}${style.overflowX}`)) return current
    current = current.parentElement
  }
  return document.documentElement
}

// 中文注释：是什么：virtualRowHeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 virtualRowHeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function virtualRowHeight(mode: Exclude<ResultDisplayMode, 'auto'>, density: ResultDensity) {
  const densityOffset = density === 'compact' ? -18 : density === 'presentation' ? 48 : density === 'comfortable' ? 18 : 0
  const base = mode === 'raw' ? 190 : mode === 'table' ? 150 : 104
  return Math.max(72, base + densityOffset)
}

// 中文注释：是什么：cachedDisplayItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cachedDisplayItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function cachedDisplayItem(cache: Map<string, DisplayItem>, input: DisplayInput) {
  const key = displayCacheKey(input)
  const cached = cache.get(key)
  if (cached) return cached
  const item = buildDisplayItem(input)
  cache.set(key, item)
  trimDisplayCache(cache)
  return item
}

// 中文注释：是什么：trimDisplayCache 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 trimDisplayCache 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function trimDisplayCache(cache: Map<string, DisplayItem>) {
  while (cache.size > DISPLAY_CACHE_LIMIT) {
    const firstKey = cache.keys().next().value
    if (!firstKey) return
    cache.delete(firstKey)
  }
}

// 中文注释：是什么：displayCacheKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayCacheKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayCacheKey(input: DisplayInput) {
  return JSON.stringify({
    algorithmVersion: DISPLAY_ALGORITHM_VERSION,
    id: input.id,
    index: input.index,
    title: input.title ?? '',
    text: input.text ?? '',
    itemType: input.itemType ?? '',
    assetCount: input.assetCount ?? 0,
    missing: Boolean(input.missing),
    config: input.config ?? null,
  })
}

// 中文注释：是什么：resolveItemDisplayMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveItemDisplayMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：ResultDisplayCard 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  const hasMedia = Boolean(assetSlots.length || display.kind === 'media' || display.kind === 'mixed')
  const rawText = visibleRawText(display)
  const showRaw = mode === 'raw' || (isExpanded && Boolean(rawText))
  const showReader = mode === 'reader'
  const showFields = mode !== 'raw' && mode !== 'reader' && display.fields.length > 0
  const showFieldTable = showFields && (mode === 'table' || display.kind === 'table')
  const bodyText = showRaw ? rawText : showReader ? display.body || display.summary || rawText : display.body
  const showMarkdown = !showRaw && shouldRenderMarkdownDisplay(bodyText, display.kind, markdownConfig)
  const canExpand =
    mode !== 'raw' &&
    Boolean(rawText) &&
    (display.duplicateBody ||
      display.fields.length > 0 ||
      rawText.length > 180 ||
      rawText.split(/\r\n|\r|\n/).length > 5)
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
  ].filter(Boolean).join(' ')

  const card = (
    <article className={cardClass} ref={measureRef}>
        <span className="media-result-index">{display.index + 1}</span>
        <div className="media-result-content">
          <div className="media-result-card-head">
            <div>
              <strong>{display.title}</strong>
              <em>{display.subtitle}</em>
              {display.quality.score < 75 ? (
                <small className="display-quality-note" title={display.riskFlags.join(', ')}>
                  展示评分 {display.quality.score}，建议查看原文
                </small>
              ) : null}
            </div>
            <div className="display-card-tools">
              {onCopyDisplay ? (
                <NativeButton type="button" onClick={onCopyDisplay}>
                  复制
                </NativeButton>
              ) : null}
              {onFeedback ? (
                <NativeButton type="button" onClick={onFeedback}>
                  展示不好
                </NativeButton>
              ) : null}
            </div>
          </div>

          {mode === 'list' && !showRaw ? (
            <p className="display-summary">{display.summary || display.title}</p>
          ) : null}

          {showFieldTable ? (
            <div className="display-field-table">
              {display.fields.map(
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (field, index) => (
                <div key={`${field.label}-${index}`}>
                  <span>{field.label}</span>
                  <strong>{field.value}</strong>
                </div>
              ))}
            </div>
          ) : showFields ? (
            <div className="display-field-list">
              {display.fields.map(
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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

// 中文注释：是什么：highlightReaderText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 highlightReaderText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function highlightReaderText(text: string, readerConfig?: DisplayReaderConfig) {
  const keywords = readerConfig?.highlightKeywords?.filter(Boolean).slice(0, 8) ?? []
  if (!keywords.length) return text
  const pattern = new RegExp(`(${keywords.map(escapeRegExp).join('|')})`, 'gi')
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return text.split(pattern).map((part, index) =>
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    keywords.some((keyword) => part.toLowerCase() === keyword.toLowerCase())
      ? <mark key={`${part}-${index}`}>{part}</mark>
      : part,
  )
}

// 中文注释：是什么：escapeRegExp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 escapeRegExp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 中文注释：是什么：DisplayDiagnosticsPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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

  // 中文注释：是什么：getDerivedStateFromError 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 getDerivedStateFromError 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  static getDerivedStateFromError() {
    return { failed: true }
  }

  // 中文注释：是什么：render 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 render 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：ResultImageThumb 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [failedSrc, setFailedSrc] = useState(() => (failedImageSrcCache.has(src) ? src : ''))

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setFailedSrc(failedImageSrcCache.has(src) ? src : ''), 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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
        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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

// 中文注释：是什么：rememberFailedImageSrc 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rememberFailedImageSrc 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function rememberFailedImageSrc(src: string) {
  failedImageSrcCache.add(src)
  while (failedImageSrcCache.size > FAILED_IMAGE_SRC_CACHE_LIMIT) {
    const first = failedImageSrcCache.values().next().value
    if (!first) return
    failedImageSrcCache.delete(first)
  }
}

// 中文注释：是什么：ResultImages 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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

// 中文注释：是什么：LocalImagePreview 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function LocalImagePreview({ file, onOpen }: { file: File; onOpen?: (source: string) => void }) {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const source = useMemo(() => URL.createObjectURL(file), [file])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => URL.revokeObjectURL(source)
  }, [source])

  return (
    <img
      src={source}
      alt={file.name}
      loading="lazy"
      decoding="async"
      onClick={
        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        () => onOpen?.(source)}
    />
  )
}

// 中文注释：是什么：ImagePreviewViewer 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  const dragStartRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null)
  const movedRef = useRef(false)
  const previousResultImageIndex = imageResultJumpIndex(viewer.images, viewer.index, -1)
  const nextResultImageIndex = imageResultJumpIndex(viewer.images, viewer.index, 1)
  const thumbIndexes = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => previewThumbIndexes(viewer.images.length, viewer.index),
    [viewer.images.length, viewer.index],
  )

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：requestAnimationFrame 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 requestAnimationFrame 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const frame = window.requestAnimationFrame(() => {
      setScale(1)
      setOffset({ x: 0, y: 0 })
    })
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.cancelAnimationFrame(frame)
  }, [image?.src])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：handleKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowLeft' && viewer.index > 0) onMove(viewer.index - 1)
      if (event.key === 'ArrowRight' && viewer.index < viewer.images.length - 1) onMove(viewer.index + 1)
      if (event.key === '[' && previousResultImageIndex >= 0) onMove(previousResultImageIndex)
      if (event.key === ']' && nextResultImageIndex >= 0) onMove(nextResultImageIndex)
      if (event.key === '0') {
        setScale(1)
        setOffset({ x: 0, y: 0 })
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [
    nextResultImageIndex,
    onClose,
    onMove,
    previousResultImageIndex,
    viewer.images.length,
    viewer.index,
  ])

  if (!image) return null

  // 中文注释：是什么：moveTo 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moveTo 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const moveTo = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= viewer.images.length) return
    onMove(nextIndex)
  }

  // 中文注释：是什么：updateScale 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateScale 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const updateScale = (nextScale: number) => {
    const clamped = Math.min(5, Math.max(1, nextScale))
    setScale(clamped)
    if (clamped === 1) setOffset({ x: 0, y: 0 })
  }

  // 中文注释：是什么：handleWheel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleWheel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handleWheel = (event: ReactWheelEvent) => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) return
    event.preventDefault()
    updateScale(scale + (event.deltaY > 0 ? -0.2 : 0.2))
  }

  // 中文注释：是什么：handlePointerDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handlePointerDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handlePointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (scale <= 1) return
    movedRef.current = false
    dragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  // 中文注释：是什么：handlePointerMove 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handlePointerMove 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handlePointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) + Math.abs(dy) > 4) movedRef.current = true
    setOffset({ x: start.offsetX + dx, y: start.offsetY + dy })
  }

  // 中文注释：是什么：handlePointerUp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handlePointerUp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handlePointerUp = () => {
    dragStartRef.current = null
  }

  return (
    <section
      className="image-viewer-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      onClick={
        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="image-viewer-toolbar">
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
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => moveTo(nextResultImageIndex)}
            disabled={nextResultImageIndex < 0}
          >
            <span>下一条素材</span>
            <ChevronRight size={16} />
          </NativeButton>
          <NativeButton className="native-icon-action" title="缩小" onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => updateScale(scale - 0.25)}>
            -
          </NativeButton>
          <NativeButton className="native-icon-action" title="重置" onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => updateScale(1)}>
            {Math.round(scale * 100)}%
          </NativeButton>
          <NativeButton className="native-icon-action" title="放大" onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => updateScale(scale + 0.25)}>
            +
          </NativeButton>
          <NativeButton className="native-icon-action" title="关闭" onClick={onClose}>
            <X size={20} />
          </NativeButton>
        </div>
      </div>
      <NativeButton
        className="image-viewer-nav previous"
        onClick={
          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          () => moveTo(viewer.index - 1)}
        disabled={viewer.index === 0}
      >
        ‹
      </NativeButton>
      <div
        className="image-viewer-stage"
        onClick={
          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          (event) => {
          if (event.target === event.currentTarget) onClose()
        }}
        onWheel={handleWheel}
      >
        <img
          src={image.src}
          alt={image.fileName}
          decoding="async"
          draggable={false}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            cursor: scale > 1 ? 'grab' : 'zoom-in',
          }}
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => {
            event.stopPropagation()
          }}
          onDoubleClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => {
            event.stopPropagation()
            updateScale(scale > 1 ? 1 : 2)
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      </div>
      {viewer.images.length > 1 ? (
        <div className="image-viewer-strip">
          {thumbIndexes.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (thumbIndex, itemIndex) =>
            thumbIndex < 0 ? (
              <span className="image-viewer-thumb-gap" key={`gap-${itemIndex}`}>...</span>
            ) : (
              <NativeButton
                className={thumbIndex === viewer.index ? 'image-viewer-thumb active' : 'image-viewer-thumb'}
                type="button"
                title={viewer.images[thumbIndex].caption || viewer.images[thumbIndex].fileName}
                onClick={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
        onClick={
          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          () => moveTo(viewer.index + 1)}
        disabled={viewer.index >= viewer.images.length - 1}
      >
        ›
      </NativeButton>
    </section>
  )
}

// 中文注释：是什么：previewThumbIndexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 previewThumbIndexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function previewThumbIndexes(total: number, current: number) {
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (total <= 18) return Array.from({ length: total }, (_, index) => index)

  const indexes = new Set([0, total - 1])
  for (let index = current - 6; index <= current + 6; index += 1) {
    if (index >= 0 && index < total) indexes.add(index)
  }

  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：imageResultJumpIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageResultJumpIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
  // 中文注释：是什么：findIndex 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 findIndex 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return images.findIndex((image) => image.resultIndex === targetResultIndex)
}

// 中文注释：是什么：formatFileSize 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatFileSize 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
