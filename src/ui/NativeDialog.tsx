import { X } from 'lucide-react'
import { type HTMLAttributes, type ReactNode, useEffect, useEffectEvent, useId, useRef } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'
import { useDismissTransition } from './useDismissTransition'

export type NativeDialogProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  description?: ReactNode
  eyebrow?: ReactNode
  footer?: ReactNode
  label: string
  onClose?: () => void
  overlayClassName?: string
  title?: ReactNode
}

function isTopModalElement(container: HTMLElement) {
  const modals = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]'))
    .filter((element) => element.getClientRects().length > 0)
  return modals.at(-1) === container
}

/** Focus-trap utility: cycles Tab/Shift-Tab within the container and handles Escape to close. */
function useFocusTrap(onClose: (() => void) | undefined) {
  const containerRef = useRef<HTMLDivElement>(null)
  // 中文注释：在 portal 提交和 autoFocus 之前捕获触发元素，避免记住弹窗内首个控件。
  const previousFocusRef = useRef<HTMLElement | null>(
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  )
  const close = useEffectEvent(() => onClose?.())

  useEffect(() => {
    // Move initial focus into the dialog.
    const container = containerRef.current
    if (!container) return
    const previousFocus = previousFocusRef.current
    const firstFocusable = container.querySelector<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    firstFocusable?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (!container) return
      if (!isTopModalElement(container)) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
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
      // Restore focus to the element that opened the dialog.
      previousFocus?.focus()
    }
  }, [])

  return containerRef
}

export function NativeDialog({
  children,
  className,
  description,
  eyebrow,
  footer,
  label,
  onClose,
  overlayClassName,
  title,
  ...props
}: NativeDialogProps) {
  const descriptionId = useId()
  const { closing, requestClose } = useDismissTransition(onClose)
  const containerRef = useFocusTrap(onClose ? requestClose : undefined)
  const hasDescription = Boolean(description)

  return (
    <section className={nativeClassNames('native-dialog-overlay', overlayClassName, closing && 'closing')} data-dialog-root onClick={(e) => { if (e.target === e.currentTarget) requestClose() }}>
      <div
        className={nativeClassNames('native-dialog', className, closing && 'closing')}
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-describedby={hasDescription ? descriptionId : undefined}
        {...props}
      >
        {title || eyebrow || description || onClose ? (
          <header className="native-dialog-header">
            <div>
              {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
              {title ? <h2 className="native-dialog-title">{title}</h2> : null}
              {description ? <p id={descriptionId}>{description}</p> : null}
            </div>
            {onClose ? <NativeIconButton icon={<X size={18} />} label="关闭" onClick={requestClose} /> : null}
          </header>
        ) : null}
        <div className="native-dialog-body">{children}</div>
        {footer ? <footer className="native-dialog-footer">{footer}</footer> : null}
      </div>
    </section>
  )
}
