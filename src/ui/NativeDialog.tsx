import { X } from 'lucide-react'
import { type HTMLAttributes, type ReactNode, useId, useRef } from 'react'
import { useDialogA11y } from '../modules/dialogA11y'
import { useOverlayPresence } from '../modules/overlayPresence'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'
import { useDismissTransition } from './useDismissTransition'

export type NativeDialogProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  description?: ReactNode
  eyebrow?: ReactNode
  footer?: ReactNode
  label: string
  /** 窄屏让出底栏时不要把 #root 标 inert，否则露出来的 Tab 点不中。 */
  leaveWorkspaceChrome?: boolean
  onClose?: () => void
  overlayClassName?: string
  /** 弹层内有 autoFocus 控件时，调用方可显式指定关闭后的焦点回落目标。 */
  resolveRestoreFocusTarget?: () => HTMLElement | null | undefined
  title?: ReactNode
  titleId?: string
}

export function NativeDialog({
  children,
  className,
  description,
  eyebrow,
  footer,
  label,
  leaveWorkspaceChrome = false,
  onClose,
  overlayClassName,
  resolveRestoreFocusTarget,
  title,
  titleId,
  ...props
}: NativeDialogProps) {
  const generatedTitleId = useId()
  const descriptionId = useId()
  const overlayRef = useRef<HTMLElement>(null)
  const { closing, requestClose } = useDismissTransition(onClose)
  const headingId = titleId ?? generatedTitleId
  const hasDescription = Boolean(description)
  const hasVisibleTitle = Boolean(title)
  useOverlayPresence(`dialog:${headingId}`, true)
  useDialogA11y({
    active: true,
    activeKey: `dialog:${headingId}:${closing ? 'closing' : 'open'}`,
    constrainToRef: overlayRef,
    onEscape: onClose ? requestClose : undefined,
    resolveRestoreFocusTarget,
  })

  return (
    <section
      className={nativeClassNames('native-dialog-overlay', overlayClassName, closing && 'closing')}
      data-dialog-root
      data-managed-native="true"
      {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
      onClick={(e) => { if (e.target === e.currentTarget) requestClose() }}
      ref={overlayRef}
    >
      <div
        className={nativeClassNames('native-dialog', className, closing && 'closing')}
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        aria-labelledby={hasVisibleTitle ? headingId : undefined}
        aria-label={hasVisibleTitle ? undefined : label}
        aria-describedby={hasDescription ? descriptionId : undefined}
        {...props}
      >
        {title || eyebrow || description || onClose ? (
          <header className="native-dialog-header">
            <div>
              {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
              {title ? <h2 className="native-dialog-title" id={headingId}>{title}</h2> : null}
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
