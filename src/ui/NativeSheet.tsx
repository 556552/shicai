import { X } from 'lucide-react'
import { type HTMLAttributes, type ReactNode, useEffect, useId, useRef } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'

export type NativeSheetProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  description?: ReactNode
  footer?: ReactNode
  label: string
  onClose?: () => void
  overlayClassName?: string
  title?: ReactNode
}

/** Focus-trap utility: cycles Tab/Shift-Tab within the container and handles Escape to close. */
function useFocusTrap(onClose: (() => void) | undefined) {
  const containerRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null

    const container = containerRef.current
    if (!container) return
    const firstFocusable = container.querySelector<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    firstFocusable?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose?.()
        return
      }
      if (event.key !== 'Tab' || !container) return
      const focusableElements = container.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusableElements.length) return
      const first = focusableElements[0]
      const last = focusableElements[focusableElements.length - 1]
      if (event.shiftKey) {
        if (document.activeElement === first) {
          event.preventDefault()
          last.focus()
        }
      } else {
        if (document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      previousFocusRef.current?.focus()
    }
  }, [onClose])

  return containerRef
}

export function NativeSheet({
  children,
  className,
  description,
  footer,
  label,
  onClose,
  overlayClassName,
  title,
  ...props
}: NativeSheetProps) {
  const titleId = useId()
  const descId = useId()
  const containerRef = useFocusTrap(onClose)
  const hasTitle = !!title
  const hasDescription = !!description

  return (
    <section className={nativeClassNames('native-sheet-overlay', overlayClassName)} data-dialog-root onClick={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div
        className={nativeClassNames('native-sheet', 'native-sheet-overlay', className)}
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={!hasTitle ? label : undefined}
        aria-labelledby={hasTitle ? titleId : undefined}
        aria-describedby={hasDescription ? descId : undefined}
        {...props}
      >
        {title || description || onClose ? (
          <header className="native-sheet-header">
            <div>
              {title ? <h2 id={titleId} className="native-sheet-title">{title}</h2> : null}
              {description ? <p id={descId}>{description}</p> : null}
            </div>
            {onClose ? <NativeIconButton icon={<X size={18} />} label="Close" onClick={onClose} /> : null}
          </header>
        ) : null}
        <div className="native-sheet-body">{children}</div>
        {footer ? <footer className="native-sheet-footer">{footer}</footer> : null}
      </div>
    </section>
  )
}
