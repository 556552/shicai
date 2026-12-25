import { useCallback, useEffect, useRef } from 'react'
import { displayModeLabel, type ResultDisplayMode } from '../displayEngine'
import { RESULT_DENSITY_OPTIONS, type ResultDensity } from '../resultTypes'
import { NativeSegmentedControl, NativeSelectField } from '../ui/native'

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
      options={(['auto', 'document', 'card', 'list', 'table', 'raw'] as const).map((value) => ({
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

export function LocalImagePreview({ file, onOpen }: { file: File; onOpen?: (source: string) => void }) {
  // React 19 在 ref 解绑时清理这次挂载创建的 URL，丢弃的渲染不会分配资源。
  const attach = useCallback((image: HTMLImageElement | null) => {
    if (!image) return
    const source = URL.createObjectURL(file)
    image.src = source
    return () => URL.revokeObjectURL(source)
  }, [file])

  return (
    <img
      ref={attach}
      alt={file.name}
      loading="lazy"
      decoding="async"
      onClick={(event) => onOpen?.(event.currentTarget.src)}
    />
  )
}
