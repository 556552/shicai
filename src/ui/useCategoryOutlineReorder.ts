import { type DragEvent, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { CategoryOutlineNode } from './categoryOutlineModel'

export type CategoryOutlineReorder = (sourceKey: string, targetKey: string, position: 'before' | 'after') => void

type DropTarget = { key: string; position: 'before' | 'after' }
type PointerDrag = { pointerId: number; handle: HTMLButtonElement; x: number; y: number; frame: number; scrollParent: HTMLElement | null }
const INTERACTIVE_ELEMENTS = 'button, input, textarea, select, a, [contenteditable="true"]'
const SCROLL_EDGE = 32

export function useCategoryOutlineReorder(
  nodes: readonly CategoryOutlineNode[],
  onReorder?: CategoryOutlineReorder,
  canReorder?: (sourceKey: string, targetKey: string) => boolean,
  disabled = false,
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
    if (targetRef.current?.key === target?.key && targetRef.current?.position === target?.position) return
    targetRef.current = target
    setDropTarget(target)
  }

  function reset() {
    const pointer = pointerRef.current
    pointerRef.current = null
    if (pointer) {
      window.cancelAnimationFrame(pointer.frame)
      if (pointer.handle.hasPointerCapture(pointer.pointerId)) pointer.handle.releasePointerCapture(pointer.pointerId)
    }
    sourceRef.current = null
    setDraggingKey(null)
    targetRef.current = null
    setDropTarget(null)
  }

  useEffect(() => {
    if (!available) return
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && sourceRef.current) {
        event.preventDefault()
        reset()
      }
    }
    const onBlur = () => reset()
    window.addEventListener('keydown', cancel)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', cancel)
      window.removeEventListener('blur', onBlur)
      const pointer = pointerRef.current
      if (pointer) window.cancelAnimationFrame(pointer.frame)
    }
  }, [available])

  function accepts(sourceKey: string | null, targetKey: string) {
    if (!enabled || !sourceKey || sourceKey === targetKey) return false
    const source = nodeByKey.get(sourceKey)
    const target = nodeByKey.get(targetKey)
    return Boolean(source && target && source.draggable !== false && target.draggable !== false
      && source.parentKey === target.parentKey && (canReorder?.(sourceKey, targetKey) ?? true))
  }

  function targetAt(row: HTMLElement, y: number): DropTarget | null {
    const key = row.dataset.categoryKey
    if (!key || !accepts(sourceRef.current, key)) return null
    const bounds = row.getBoundingClientRect()
    return { key, position: y < bounds.top + bounds.height / 2 ? 'before' : 'after' }
  }

  function finish() {
    const source = sourceRef.current
    const target = targetRef.current
    reset()
    if (source && target && accepts(source, target.key)) onReorder?.(source, target.key, target.position)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>, node: CategoryOutlineNode) {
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

  function rowProps(node: CategoryOutlineNode) {
    return {
      'data-category-key': node.key,
      'data-dragging': draggingKey === node.key || undefined,
      'data-drop-position': dropTarget?.key === node.key ? dropTarget.position : undefined,
      draggable: enabled && node.draggable !== false,
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        interactiveStart.current = Boolean((event.target as HTMLElement).closest(INTERACTIVE_ELEMENTS))
      },
      onDragStart: (event: DragEvent<HTMLDivElement>) => {
        if (!enabled || node.draggable === false || interactiveStart.current) {
          event.preventDefault()
          return
        }
        sourceRef.current = node.key
        setDraggingKey(node.key)
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-category-outline', node.key)
      },
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        const target = targetAt(event.currentTarget, event.clientY)
        setTarget(target)
        if (!target) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      },
      onDrop: (event: DragEvent<HTMLDivElement>) => {
        if (!sourceRef.current) return
        event.preventDefault()
        setTarget(targetAt(event.currentTarget, event.clientY))
        finish()
      },
      onDragEnd: reset,
    }
  }

  function beginPointerDrag(event: PointerEvent<HTMLButtonElement>, node: CategoryOutlineNode) {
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
    const pointer: PointerDrag = { pointerId: event.pointerId, handle, x: event.clientX, y: event.clientY, frame: 0, scrollParent }
    pointerRef.current = pointer
    const tick = () => {
      if (pointerRef.current !== pointer) return
      const row = document.elementFromPoint(pointer.x, pointer.y)?.closest<HTMLElement>('[data-category-key]')
      const inside = row && rootRef.current?.contains(row)
      setTarget(inside ? targetAt(row, pointer.y) : null)
      if (inside && pointer.scrollParent) {
        const bounds = pointer.scrollParent.getBoundingClientRect()
        const top = Math.max(0, bounds.top)
        const bottom = Math.min(window.innerHeight, bounds.bottom)
        const delta = pointer.y < top + SCROLL_EDGE ? -8 : pointer.y > bottom - SCROLL_EDGE ? 8 : 0
        if (delta) pointer.scrollParent.scrollTop += delta
      }
      pointer.frame = window.requestAnimationFrame(tick)
    }
    pointer.frame = window.requestAnimationFrame(tick)
  }

  function handleProps(node: CategoryOutlineNode) {
    return {
      draggable: false,
      disabled: !enabled || node.draggable === false,
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => beginPointerDrag(event, node),
      onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
        const pointer = pointerRef.current
        if (pointer?.pointerId !== event.pointerId) return
        pointer.x = event.clientX
        pointer.y = event.clientY
      },
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
        if (pointerRef.current?.pointerId !== event.pointerId) return
        const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-category-key]')
        setTarget(row && rootRef.current?.contains(row) ? targetAt(row, event.clientY) : null)
        finish()
      },
      onPointerCancel: reset,
      onLostPointerCapture: () => { if (pointerRef.current) reset() },
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => handleKeyDown(event, node),
    }
  }

  return { rootRef, rowProps, handleProps, handleKeyDown, clearTarget: () => setTarget(null) }
}