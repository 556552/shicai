import { type HTMLAttributes, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'

type KeyedRow = { key: string }
type Chunk = { key: string; start: number; keys: string[] }
type Viewport = { visible: ReadonlySet<string>; heights: ReadonlyMap<string, number>; estimate: number }

type Props<Item extends KeyedRow> = {
  items: readonly Item[]
  renderRow: (item: Item, index: number) => ReactNode
  className: string
  containerProps?: Omit<HTMLAttributes<HTMLDivElement>, 'className'>
  // 按焦点优先排列，数据重排时保留首个仍存在的活动行所在块。
  activeKeys?: readonly (string | null | undefined)[]
  layoutKey?: string
  threshold?: number
  chunkSize?: number
  estimatedRowHeight?: number
}

function chunksFor(items: readonly KeyedRow[], size: number, nextId = 0) {
  const chunks: Chunk[] = []
  for (let start = 0; start < items.length; start += size) {
    chunks.push({ key: String(nextId++), start, keys: items.slice(start, start + size).map(item => item.key) })
  }
  return { chunks, nextId }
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
  const [structure, setStructure] = useState(() => ({ ...chunksFor(items, size), size, layoutKey }))
  const [viewport, setViewport] = useState<Viewport>(() => ({ visible: new Set(), heights: new Map(), estimate: estimatedRowHeight }))
  const [focusedChunk, setFocusedChunk] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const elements = useRef(new Map<string, HTMLDivElement>())
  const { chunks } = structure
  const changed = structure.size !== size || structure.layoutKey !== layoutKey
    || chunks.reduce((count, chunk) => count + chunk.keys.length, 0) !== items.length
    || chunks.some(chunk => chunk.keys.some((key, offset) => items[chunk.start + offset]?.key !== key))
  if (changed) {
    const next = chunksFor(items, size, structure.nextId)
    const previousByRow = new Map<string, number>()
    chunks.forEach((chunk, index) => { for (const key of chunk.keys) previousByRow.set(key, index) })
    const nextByRow = new Map(items.map((item, index) => [item.key, Math.floor(index / size)]))
    const active = activeKeys.find(key => key != null && previousByRow.has(key) && nextByRow.has(key))
    const before = active == null ? -1 : previousByRow.get(active)!
    const after = active == null ? -1 : nextByRow.get(active)!
    const reused = new Set<string>()
    if (before >= 0) {
      next.chunks[after].key = chunks[before].key
      reused.add(chunks[before].key)
    }
    next.chunks.forEach((chunk, index) => {
      if (index === after) return
      const oldIndex = previousByRow.get(chunk.keys[0])
      if (oldIndex === undefined) return
      const old = chunks[oldIndex]
      // 活动块之前不能复用排在它后面的旧块，避免 React 移动活动父节点而丢失焦点/光标。
      if (!reused.has(old.key) && (after < 0 || index > after || oldIndex < before)) {
        chunk.key = old.key
        reused.add(old.key)
      }
    })
    const previous = new Map(chunks.map(chunk => [chunk.key, chunk]))
    const retained = new Set(next.chunks.filter(chunk => {
      const old = previous.get(chunk.key)
      return structure.layoutKey === layoutKey && old?.keys.length === chunk.keys.length
        && old.keys.every((key, index) => key === chunk.keys[index])
    }).map(chunk => chunk.key))
    setStructure({ ...next, size, layoutKey })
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
    let resize: ResizeObserver | null = null
    let parent: HTMLElement | null = null
    let parentHeight = 0
    const observeViewport = () => {
      frame = 0
      observer?.disconnect()
      const nextParent = scrollRoot(root)
      if (nextParent !== parent) {
        if (parent) resize?.unobserve(parent)
        parent = nextParent
        if (parent) resize?.observe(parent)
      }
      parentHeight = parent?.clientHeight ?? window.innerHeight
      const margin = Math.max(1, parentHeight)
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
    resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      if (disposed) return
      const rootEntry = entries.find(entry => entry.target === root)
      // 目录自身高度可能不变；滚动祖先扩高或交出滚动权时也要更新预取边界。
      const parentResized = parent && entries.some(entry => entry.target === parent) && parent.clientHeight !== parentHeight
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
      if ((resized || parentResized) && !frame) frame = requestAnimationFrame(observeViewport)
    })
    resize?.observe(root)
    for (const element of elements.current.values()) resize?.observe(element)
    observeViewport()
    const schedule = () => { if (!frame) frame = requestAnimationFrame(observeViewport) }
    const fontsChanged = () => {
      setViewport(current => ({ ...current, heights: new Map() }))
      schedule()
    }
    const ancestorScroll = (event: Event) => {
      // 正常滚动无需重新读取样式；只在别的祖先开始滚动时确认容器是否已换人。
      if (event.target === parent || (!parent && event.target === document)) return
      if ((event.target === document || (event.target instanceof Element && event.target.contains(root)))
        && scrollRoot(root) !== parent) schedule()
    }
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', ancestorScroll, { capture: true, passive: true })
    document.fonts?.addEventListener('loadingdone', fontsChanged)
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      resize?.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', ancestorScroll, true)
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