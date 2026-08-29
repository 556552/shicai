import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DialogPortal } from './DialogPortal'
import { overlayExitDurationMs } from './useDismissTransition'

export type NativeContextMenuProps = {
  children: ReactNode
  label: string
  onClose: () => void
  open: boolean
  x: number
  y: number
}

const MENU_MARGIN = 8

export function NativeContextMenu({ children, label, onClose, open, x, y }: NativeContextMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const [position, setPosition] = useState({ x, y })
  const [rendered, setRendered] = useState(open)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (open) {
      setRendered(true)
      setClosing(false)
      return
    }
    if (!rendered) return
    const duration = overlayExitDurationMs()
    if (!duration) {
      setRendered(false)
      setClosing(false)
      return
    }
    setClosing(true)
    const timer = window.setTimeout(() => {
      setRendered(false)
      setClosing(false)
    }, duration)
    return () => window.clearTimeout(timer)
  }, [open, rendered])

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return
    const rect = rootRef.current.getBoundingClientRect()
    setPosition({
      x: Math.max(MENU_MARGIN, Math.min(x, window.innerWidth - rect.width - MENU_MARGIN)),
      y: Math.max(MENU_MARGIN, Math.min(y, window.innerHeight - rect.height - MENU_MARGIN)),
    })
  }, [open, rendered, x, y])

  useLayoutEffect(() => {
    if (!open) return
    if (!rootRef.current?.contains(document.activeElement)) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    }
    // 中文注释：open 首次翻转时 rendered 仍为 false，Portal 要到下一次渲染才存在；依赖 rendered 才不会漏掉首项聚焦。
    const frame = window.requestAnimationFrame(() => menuItems(rootRef.current)[0]?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(frame)
  }, [open, rendered, position.x, position.y])

  useEffect(() => {
    if (!open) return
    const close = () => onCloseRef.current()
    const closeAndRestoreFocus = () => {
      const restoreFocus = restoreFocusRef.current
      close()
      window.requestAnimationFrame(() => {
        if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true })
      })
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const items = menuItems(rootRef.current)
      const current = items.indexOf(document.activeElement as HTMLButtonElement)
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        closeAndRestoreFocus()
      } else if (event.key === 'Tab') {
        event.preventDefault()
        event.stopImmediatePropagation()
        closeAndRestoreFocus()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopImmediatePropagation()
        const offset = event.key === 'ArrowDown' ? 1 : -1
        items[(current + offset + items.length) % items.length]?.focus()
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault()
        event.stopImmediatePropagation()
        items[event.key === 'Home' ? 0 : items.length - 1]?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [open])

  if (!rendered) return null
  const style = { '--native-context-x': `${position.x}px`, '--native-context-y': `${position.y}px` } as CSSProperties
  return (
    <DialogPortal>
      <div
        className={`native-context-menu${closing ? ' closing' : ''}`}
        ref={rootRef}
        role="menu"
        aria-label={label}
        aria-hidden={closing ? true : undefined}
        inert={closing ? true : undefined}
        style={style}
      >
        {children}
      </div>
    </DialogPortal>
  )
}

function menuItems(root: HTMLElement | null) {
  return root
    ? [...root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
    : []
}
