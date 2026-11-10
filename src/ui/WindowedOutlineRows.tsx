import { type HTMLAttributes, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'

type KeyedRow = { key: string }
type Chunk = { key: string; start: number; keys: string[] }
type Viewport = { visible: ReadonlySet<string>; heights: ReadonlyMap<string, number>; estimate: number }

type Props<Item extends KeyedRow> = {
  items: readonly Item[]
  renderRow: (item: Item, index: number) => ReactNode
  className: string
  containerProps?: Omit<HTMLAttributes<HTMLDivElement>, 'className'>
  activeKeys?: readonly (string | null | undefined)[]
  layoutKey?: string
  threshold?: number
  chunkSize?: number
  estimatedRowHeight?: number
}

function chunksFor(items: readonly KeyedRow[], size: number): Chunk[] {
  const chunks: Chunk[] = []
  for (let start = 0; start < items.length; start += size) {
    chunks.push({ key: items[start].key, start, keys: items.slice(start, start + size).map(item => item.key) })
  }
  return chunks
}

function scrollRoot(element: HTMLElement) {
  let parent = element.parentElement
  // 初始占位还未撑出滚动条，也应选择同一个滚动祖先。
  while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement
  return parent === document.body || parent === document.documentElement ? null : parent
}

/** 变高目录按块挂载；离屏块保留实测高度，完整数据与键盘导航仍由调用方管理。 */
export function WindowedOutlineRows<Item extends KeyedRow>({
  items, renderRow, className, containerProps, activeKeys = [], layoutKey = '',
  threshold = 200, chunkSize = 40, estimatedRowHeight = 44,
}: Props<Item>) {
  const size = Math.max(1, Math.floor(chunkSize))
  const enabled = items.length > threshold && (typeof window === 'undefined' || typeof IntersectionObserver !== 'undefined')
  const [structure, setStructure] = useState(() => ({ chunks: chunksFor(items, size), size, layoutKey }))
  const [viewport, setViewport] = useState<Viewport>(() => ({ visible: new Set(), heights: new Map(), estimate: estimatedRowHeight }))
  const [focusedChunk, setFocusedChunk] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const elements = useRef(new Map<string, HTMLDivElement>())
  const { chunks } = structure
  const changed = structure.size !== size || structure.layoutKey !== layoutKey
    || chunks.reduce((count, chunk) => count + chunk.keys.length, 0) !== items.length
    || chunks.some(chunk => chunk.keys.some((key, offset) => items[chunk.start + offset]?.key !== key))
  if (changed) {
    const next = chunksFor(items, size)
    const previous = new Map(chunks.map(chunk => [chunk.key, chunk]))
    const retained = new Set(next.filter(chunk => {
      const old = previous.get(chunk.key)
      return structure.layoutKey === layoutKey && old?.keys.length === chunk.keys.length
        && old.keys.every((key, index) => key === chunk.keys[index])
    }).map(chunk => chunk.key))
    setStructure({ chunks: next, size, layoutKey })
    setViewport(current => ({
      visible: new Set([...current.visible].filter(key => retained.has(key))),
      heights: new Map([...current.heights].filter(([key]) => retained.has(key))),
      estimate: structure.layoutKey === layoutKey ? current.estimate : estimatedRowHeight,
    }))
  }
  // 块成员不变时引用稳定；选择、焦点和滚动不会反复重建 Observer。
  const chunkRefs = useMemo(() => chunks.map(chunk => (element: HTMLDivElement | null) => {
    if (element) elements.current.set(chunk.key, element)
    else elements.current.delete(chunk.key)
  }), [chunks])
  const chunkByKey = useMemo(() => {
    const byKey = new Map<string, string>()
    for (const chunk of chunks) for (const key of chunk.keys) byKey.set(key, chunk.key)
    return byKey
  }, [chunks])
  const retainedChunks = new Set(activeKeys.map(key => key ? chunkByKey.get(key) : undefined))

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root || !enabled) return
    let disposed = false
    let frame = 0
    let width = root.clientWidth
    const typography = () => {
      const style = getComputedStyle(root)
      return [style.font, style.lineHeight, style.getPropertyValue('--apple-control-height'), style.getPropertyValue('--apple-type-subheadline')].join('|')
    }
    let font = typography()
    let observer: IntersectionObserver | undefined
    const observeViewport = () => {
      frame = 0
      observer?.disconnect()
      const parent = scrollRoot(root)
      const margin = Math.max(1, parent?.clientHeight ?? window.innerHeight)
      observer = new IntersectionObserver(entries => {
        if (disposed) return
        setViewport(current => {
          const visible = new Set(current.visible)
          const heights = new Map(current.heights)
          let changed = false
          let estimate = current.estimate
          for (const entry of entries) {
            const element = entry.target as HTMLElement
            const key = element.dataset.outlineChunk!
            if (entry.isIntersecting !== visible.has(key)) {
              if (entry.isIntersecting) visible.add(key)
              else visible.delete(key)
              changed = true
            }
            // 使用 Observer 已提供的几何值，在卸载前保存高度，不逐行强制布局。
            if (element.dataset.outlineMounted === 'true' && entry.boundingClientRect.height > 0
              && heights.get(key) !== entry.boundingClientRect.height) {
              if (key === chunks[0]?.key && !heights.has(key)) estimate = entry.boundingClientRect.height / chunks[0].keys.length
              heights.set(key, entry.boundingClientRect.height)
              changed = true
            }
          }
          return changed ? { ...current, visible, heights, estimate } : current
        })
      }, { root: parent, rootMargin: `${margin}px 0px` })
      for (const element of elements.current.values()) observer.observe(element)
    }
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      if (disposed) return
      const rootEntry = entries.find(entry => entry.target === root)
      const nextFont = typography()
      // 同宽字号/密度变化也使离屏测量失效；单个编辑行变高不影响其他块。
      const resized = nextFont !== font || Boolean(rootEntry && Math.abs(rootEntry.contentRect.width - width) > 0.5)
      font = nextFont
      if (rootEntry) width = rootEntry.contentRect.width
      setViewport(current => {
        const heights = resized ? new Map<string, number>() : new Map(current.heights)
        let changed = Boolean(resized)
        let estimate = current.estimate
        for (const entry of entries) {
          const element = entry.target as HTMLElement
          const key = element.dataset.outlineChunk
          if (!key || element.dataset.outlineMounted !== 'true' || entry.contentRect.height <= 0) continue
          if (key === chunks[0]?.key && !heights.has(key)) estimate = entry.contentRect.height / chunks[0].keys.length
          if (heights.get(key) !== entry.contentRect.height) {
            heights.set(key, entry.contentRect.height)
            changed = true
          }
        }
        return changed ? { ...current, heights, estimate } : current
      })
      if (resized && !frame) frame = requestAnimationFrame(observeViewport)
    })
    resize?.observe(root)
    for (const element of elements.current.values()) resize?.observe(element)
    observeViewport()
    const schedule = () => { if (!frame) frame = requestAnimationFrame(observeViewport) }
    const fontsChanged = () => {
      setViewport(current => ({ ...current, heights: new Map() }))
      schedule()
    }
    window.addEventListener('resize', schedule)
    document.fonts?.addEventListener('loadingdone', fontsChanged)
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      resize?.disconnect()
      window.removeEventListener('resize', schedule)
      document.fonts?.removeEventListener('loadingdone', fontsChanged)
    }
  }, [chunks, enabled])

  return <div {...containerProps} className={className} ref={rootRef}
    onFocusCapture={event => {
      containerProps?.onFocusCapture?.(event)
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-outline-chunk]') : null
      setFocusedChunk(target?.dataset.outlineChunk ?? null)
    }}
    onBlurCapture={event => {
      containerProps?.onBlurCapture?.(event)
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFocusedChunk(null)
    }}
  >
    {!enabled ? items.map(renderRow) : chunks.map((chunk, index) => {
      const mounted = index === 0 || viewport.visible.has(chunk.key) || focusedChunk === chunk.key || retainedChunks.has(chunk.key)
      return <div key={chunk.key} ref={chunkRefs[index]} role="presentation" data-outline-chunk={chunk.key} data-outline-mounted={mounted}
        style={mounted ? { display: 'grid', gap: 'inherit', alignContent: 'start', minWidth: 0 }
          : { height: viewport.heights.get(chunk.key) ?? viewport.estimate * chunk.keys.length }}>
        {mounted ? items.slice(chunk.start, chunk.start + chunk.keys.length).map((item, offset) => renderRow(item, chunk.start + offset)) : null}
      </div>
    })}
  </div>
}