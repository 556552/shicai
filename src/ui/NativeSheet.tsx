import { X } from 'lucide-react'
import { type HTMLAttributes, type ReactNode, useId, useRef } from 'react'
import { useDialogA11y } from '../modules/dialogA11y'
import { useOverlayPresence } from '../modules/overlayPresence'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'
import { useDismissTransition } from './useDismissTransition'

export type NativeSheetPlacement = 'end' | 'center'

export type NativeSheetProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  description?: ReactNode
  footer?: ReactNode
  label: string
  onClose?: () => void
  overlayClassName?: string
  /** 默认贴底；目录、反馈中心这类桌面大面板传 center，避免上边距明显大于下边距。 */
  placement?: NativeSheetPlacement
  /** 触控打开不会可靠聚焦触发按钮；调用方可显式提供关闭后的焦点回落目标。 */
  resolveRestoreFocusTarget?: () => HTMLElement | null | undefined
  title?: ReactNode
  titleId?: string
}

export function NativeSheet({
  children,
  className,
  description,
  footer,
  label,
  onClose,
  overlayClassName,
  placement = 'end',
  resolveRestoreFocusTarget,
  title,
  titleId,
  ...props
}: NativeSheetProps) {
  const generatedTitleId = useId()
  const descriptionId = useId()
  const overlayRef = useRef<HTMLElement>(null)
  const { closing, requestClose } = useDismissTransition(onClose)
  const headingId = titleId ?? generatedTitleId
  const hasDescription = Boolean(description)
  const hasVisibleTitle = Boolean(title)
  useOverlayPresence(`sheet:${headingId}`, true)
  useDialogA11y({
    active: true,
    activeKey: `sheet:${headingId}:${closing ? 'closing' : 'open'}`,
    constrainToRef: overlayRef,
    onEscape: onClose ? requestClose : undefined,
    resolveRestoreFocusTarget,
  })

  return (
    <section
      className={nativeClassNames(
        'native-sheet-overlay',
        overlayClassName,
        placement === 'center' && 'native-sheet-overlay-center',
        closing && 'closing',
      )}
      data-dialog-root
      data-managed-native="true"
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={hasVisibleTitle ? headingId : undefined}
      aria-label={hasVisibleTitle ? undefined : label}
      aria-describedby={hasDescription ? descriptionId : undefined}
      onClick={(e) => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        className={nativeClassNames('native-sheet', className, closing && 'closing')}
        {...props}
      >
        {title || description || onClose ? (
          <header className="native-sheet-header">
            <div>
              {title ? <h2 className="native-sheet-title" id={headingId}>{title}</h2> : null}
              {description ? <p id={descriptionId}>{description}</p> : null}
            </div>
            {onClose ? <NativeIconButton icon={<X size={18} />} label="关闭" onClick={requestClose} /> : null}
          </header>
        ) : null}
        <div className="native-sheet-body">{children}</div>
        {footer ? <footer className="native-sheet-footer">{footer}</footer> : null}
      </div>
    </section>
  )
}
