import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DialogPortal } from './DialogPortal'
import { useOverlayPresence } from './useOverlayPresence'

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
  const { closing, rendered } = useOverlayPresence(open)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return
    const root = rootRef.current
    const sync = () => {
      const viewport = window.visualViewport
      const left = (viewport?.offsetLeft ?? 0) + MENU_MARGIN
      const top = (viewport?.offsetTop ?? 0) + MENU_MARGIN
      const width = (viewport?.width ?? window.innerWidth) - MENU_MARGIN * 2
      const height = (viewport?.height ?? window.innerHeight) - MENU_MARGIN * 2
      // 软键盘和横屏都会缩小可用高度，长菜单保留内部滚动，末尾操作仍可到达。
      root.style.maxHeight = `${Math.max(1, height)}px`
      root.style.maxWidth = `${Math.max(1, Math.min(320, width))}px`
      root.style.minWidth = `${Math.max(1, Math.min(180, width))}px`
      const rect = root.getBoundingClientRect()
      setPosition({
        x: Math.max(left, Math.min(x, left + width - rect.width)),
        y: Math.max(top, Math.min(y, top + height - rect.height)),
      })
    }
    sync()
    window.visualViewport?.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('scroll', sync)
    return () => {
      window.visualViewport?.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('scroll', sync)
    }
  }, [open, x, y])

  useLayoutEffect(() => {
    if (!open) return
    if (!rootRef.current?.contains(document.activeElement)) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      menuItems(rootRef.current)[0]?.focus({ preventScroll: true })
    }
  }, [open, position.x, position.y])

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
      <div className={`native-context-menu${closing ? ' closing' : ''}`} ref={rootRef} role="menu" aria-label={label} aria-hidden={closing || undefined} inert={closing || undefined} style={style}>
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
