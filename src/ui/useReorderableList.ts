import { type DragEvent, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import '../styles/apple-reorderable-list.css'

export type ReorderableNode = { key: string; parentKey?: string | null; draggable?: boolean }

export type ReorderList = (sourceKey: string, targetKey: string, position: 'before' | 'after') => void

type DropTarget = { key: string; position: 'before' | 'after'; axis: 'x' | 'y'; edge: 'top' | 'bottom' | 'left' | 'right' }
type PointerDrag = { pointerId: number; handle: HTMLButtonElement; x: number; y: number; frame: number; tick: () => void; scrollParent: HTMLElement | null }
const INTERACTIVE_ELEMENTS = 'button, input, textarea, select, a, [contenteditable="true"]'
const SCROLL_EDGE = 32

export function useReorderableList(
  nodes: readonly ReorderableNode[],
  onReorder?: ReorderList,
  canReorder?: (sourceKey: string, targetKey: string) => boolean,
  disabled = false,
  axis: 'vertical' | 'grid' = 'vertical',
) {
  const rootRef = useRef<HTMLDivElement>(null)
  const sourceRef = useRef<string | null>(null)
  const targetRef = useRef<DropTarget | null>(null)
  const pointerRef = useRef<PointerDrag | null>(null)
  const interactiveStart = useRef(false)
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const available = Boolean(onReorder)
  const enabled = available && !disabled
  const nodeByKey = useMemo(() => new Map(nodes.map((node) => [node.key, node])), [nodes])

  function setTarget(target: DropTarget | null) {
    if (targetRef.current?.key === target?.key && targetRef.current?.position === target?.position && targetRef.current?.edge === target?.edge) return
    targetRef.current = target
    setDropTarget(target)
  }

  function reset() {
    const pointer = pointerRef.current
    pointerRef.current = null
    if (pointer) {
      window.cancelAnimationFrame(pointer.frame)
      const { handle, pointerId } = pointer
      try {
        if (handle.isConnected && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
      } catch (error) {
        // 取消拖拽时浏览器可能已回收指针。
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
      }
    }
    sourceRef.current = null
    setDraggingKey(null)
    targetRef.current = null
    setDropTarget(null)
  }

  useEffect(() => {
    if (!available) return
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229 && sourceRef.current) {
        // 先取消拖动，避免弹层先处理 Escape 而关闭正在编辑的内容。
        event.preventDefault()
        event.stopPropagation()
        reset()
      }
    }
    const onBlur = () => reset()
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('blur', onBlur)
      const pointer = pointerRef.current
      if (pointer) window.cancelAnimationFrame(pointer.frame)
    }
  }, [available])

  useEffect(() => {
    if (!enabled) return
    return () => reset()
  }, [enabled])

  function accepts(sourceKey: string | null, targetKey: string) {
    if (!enabled || !sourceKey || sourceKey === targetKey) return false
    const source = nodeByKey.get(sourceKey)
    const target = nodeByKey.get(targetKey)
    return Boolean(source && target && source.draggable !== false && target.draggable !== false
      && (source.parentKey ?? null) === (target.parentKey ?? null) && (canReorder?.(sourceKey, targetKey) ?? true))
  }

  function targetAt(row: HTMLElement, x: number, y: number): DropTarget | null {
    const key = row.dataset.reorderKey
    if (!key || !accepts(sourceRef.current, key)) return null
    const bounds = row.getBoundingClientRect()
    // 多列卡片按行内方向插入；窄屏只剩一列时继续用上下位置。
    const layout = axis === 'grid' && row.parentElement ? window.getComputedStyle(row.parentElement) : null
    const horizontal = layout?.display === 'grid' && layout.gridTemplateColumns.split(' ').length > 1
    const before = horizontal
      ? (x < bounds.left + bounds.width / 2) !== (layout.direction === 'rtl')
      : y < bounds.top + bounds.height / 2
    // 指示线使用实际命中的物理边，兼容局部 RTL，无需全局方向样式覆盖。
    const edge = horizontal ? x < bounds.left + bounds.width / 2 ? 'left' : 'right' : before ? 'top' : 'bottom'
    return { key, position: before ? 'before' : 'after', axis: horizontal ? 'x' : 'y', edge }
  }

  function finish() {
    const source = sourceRef.current
    const target = targetRef.current
    reset()
    if (source && target && accepts(source, target.key)) onReorder?.(source, target.key, target.position)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>, node: ReorderableNode) {
    if (!enabled || node.draggable === false || !event.altKey || event.ctrlKey || event.metaKey
      || !['ArrowUp', 'ArrowDown'].includes(event.key)) return false
    event.preventDefault()
    event.stopPropagation()
    const siblings = nodes.filter((entry) => entry.key === node.key || accepts(node.key, entry.key))
    const index = siblings.findIndex((entry) => entry.key === node.key)
    const target = siblings[index + (event.key === 'ArrowUp' ? -1 : 1)]
    if (target) onReorder?.(node.key, target.key, event.key === 'ArrowUp' ? 'before' : 'after')
    return true
  }

  function rowProps(node: ReorderableNode) {
    return {
      'data-reorder-key': node.key,
      'data-drop-axis': dropTarget?.key === node.key ? dropTarget.axis : undefined,
      'data-reorder-edge': dropTarget?.key === node.key ? dropTarget.edge : undefined,
      'data-dragging': draggingKey === node.key || undefined,
      'data-drop-position': dropTarget?.key === node.key ? dropTarget.position : undefined,
      draggable: enabled && node.draggable !== false,
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const interactive = (event.target as HTMLElement).closest(INTERACTIVE_ELEMENTS)
        interactiveStart.current = Boolean(interactive && !interactive.hasAttribute('data-reorder-surface'))
      },
      onDragStart: (event: DragEvent<HTMLElement>) => {
        if (!enabled || node.draggable === false || interactiveStart.current) {
          event.preventDefault()
          return
        }
        sourceRef.current = node.key
        setDraggingKey(node.key)
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-reorderable-list', node.key)
      },
      onDragOver: (event: DragEvent<HTMLElement>) => {
        const target = targetAt(event.currentTarget, event.clientX, event.clientY)
        setTarget(target)
        if (!target) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!sourceRef.current) return
        event.preventDefault()
        setTarget(targetAt(event.currentTarget, event.clientX, event.clientY))
        finish()
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setTarget(null)
      },
      onDragEnd: reset,
    }
  }

  function beginPointerDrag(event: PointerEvent<HTMLButtonElement>, node: ReorderableNode) {
    if (!enabled || node.draggable === false || event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    event.stopPropagation()
    interactiveStart.current = true
    reset()
    sourceRef.current = node.key
    setDraggingKey(node.key)
    const handle = event.currentTarget
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(event.pointerId)
    // 手柄独占拖动；行本身仍可正常触摸滚动。祖先尺寸/样式只在起拖时连续读取一次，中途不写布局。
    let scrollParent: HTMLElement | null = handle.parentElement
    while (scrollParent && !(scrollParent.scrollHeight > scrollParent.clientHeight
      && /auto|scroll/.test(window.getComputedStyle(scrollParent).overflowY))) scrollParent = scrollParent.parentElement
    scrollParent ??= document.scrollingElement as HTMLElement | null
    const tick = () => {
      if (pointerRef.current !== pointer) return
      const root = rootRef.current
      // 列表刷新可能移除手柄，此时浏览器不会把捕获丢失事件交给原手柄。
      if (!root?.contains(handle)) {
        reset()
        return
      }
      const hit = document.elementFromPoint(pointer.x, pointer.y)
      const inside = hit && root.contains(hit)
      const row = inside ? hit.closest<HTMLElement>('[data-reorder-key]') : null
      setTarget(row && root.contains(row) ? targetAt(row, pointer.x, pointer.y) : null)
      // 网格空隙仍能触发边缘滚动，插入位置只取实际命中的同组项目。
      if (inside && pointer.scrollParent) {
        const bounds = pointer.scrollParent.getBoundingClientRect()
        const top = Math.max(0, bounds.top)
        const bottom = Math.min(window.innerHeight, bounds.bottom)
        const delta = pointer.y < top + SCROLL_EDGE ? -8 : pointer.y > bottom - SCROLL_EDGE ? 8 : 0
        if (delta) pointer.scrollParent.scrollTop += delta
      }
      pointer.frame = window.requestAnimationFrame(tick)
    }
    const pointer: PointerDrag = { pointerId: event.pointerId, handle, x: event.clientX, y: event.clientY, frame: 0, tick, scrollParent }
    pointerRef.current = pointer
  }

  function cancelPointerDrag(event: PointerEvent<HTMLButtonElement>) {
    const pointer = pointerRef.current
    // 触屏上的其他手指也可能获得并释放隐式捕获，不能取消正在拖动的指针。
    if (pointer?.pointerId === event.pointerId && pointer.handle === event.currentTarget) reset()
  }

  function handleProps(node: ReorderableNode) {
    return {
      draggable: false,
      disabled: !enabled || node.draggable === false,
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => beginPointerDrag(event, node),
      onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
        const pointer = pointerRef.current
        if (pointer?.pointerId !== event.pointerId) return
        // 真正移动后才启动边缘滚动，按住列表边缘的手柄时不会先改变落点。
        if (!pointer.frame && (pointer.x !== event.clientX || pointer.y !== event.clientY)) {
          pointer.frame = window.requestAnimationFrame(pointer.tick)
        }
        pointer.x = event.clientX
        pointer.y = event.clientY
      },
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
        if (pointerRef.current?.pointerId !== event.pointerId) return
        const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-reorder-key]')
        setTarget(row && rootRef.current?.contains(row) ? targetAt(row, event.clientX, event.clientY) : null)
        finish()
      },
      onPointerCancel: cancelPointerDrag,
      onLostPointerCapture: cancelPointerDrag,
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => handleKeyDown(event, node),
    }
  }

  return { rootRef, rowProps, handleProps, draggingKey, handleKeyDown, clearTarget: () => setTarget(null) }
}