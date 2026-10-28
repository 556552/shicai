import { NativeCloseIcon } from './NativeAssetIcon'
import { type HTMLAttributes, type ReactNode, useId, useRef } from 'react'
import { useDialogA11y } from '../modules/dialogA11y'
import { useOverlayPresence } from '../modules/overlayPresence'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'
import { useDismissTransition } from './useDismissTransition'

export type NativeSheetPlacement = 'end' | 'center'

export type NativeSheetProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  /** 保留后台工具状态时可常驻内容；未激活的 Sheet 不占用焦点、滚动或弹层栈。 */
  active?: boolean
  closeIcon?: ReactNode
  description?: ReactNode
  footer?: ReactNode
  /** 中文注释：主操作与关闭按钮共享页头，避免业务 Sheet 再占一行工具栏。 */
  headerActions?: ReactNode
  label: string
  onClose?: () => void
  overlayClassName?: string
  /** 默认贴底；目录、反馈中心这类桌面大面板传 center，避免上边距明显大于下边距。 */
  placement?: NativeSheetPlacement
  resolveRestoreFocusTarget?: () => HTMLElement | null
  title?: ReactNode
  titleId?: string
}

export function NativeSheet({
  active = true,
  children,
  className,
  closeIcon,
  description,
  footer,
  headerActions,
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
  const { closing, requestClose } = useDismissTransition(onClose, active)
  const headingId = titleId ?? generatedTitleId
  const hasDescription = Boolean(description)
  const hasVisibleTitle = Boolean(title)
  useOverlayPresence(`sheet:${headingId}`, active)
  useDialogA11y({
    active,
    activeKey: `sheet:${headingId}`,
    constrainToRef: overlayRef,
    resolveRestoreFocusTarget,
    onEscape: onClose ? requestClose : undefined,
  })

  return (
    <section
      className={nativeClassNames(
        'native-sheet-overlay',
        overlayClassName,
        placement === 'center' && 'native-sheet-overlay-center',
        closing && 'closing',
      )}
      hidden={!active}
      aria-hidden={!active || undefined}
      inert={!active}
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
        {title || description || headerActions || onClose ? (
          <header className="native-sheet-header">
            <div>
              {title ? <h2 className="native-sheet-title" id={headingId}>{title}</h2> : null}
              {description ? <p id={descriptionId}>{description}</p> : null}
            </div>
            {headerActions ? (
              <div className="button-row">
                {headerActions}
                {onClose ? <NativeIconButton icon={closeIcon ?? <NativeCloseIcon />} label="关闭" onClick={requestClose} /> : null}
              </div>
            ) : onClose ? <NativeIconButton icon={closeIcon ?? <NativeCloseIcon />} label="关闭" onClick={requestClose} /> : null}
          </header>
        ) : null}
        <div className="native-sheet-body">{children}</div>
        {footer ? <footer className="native-sheet-footer">{footer}</footer> : null}
      </div>
    </section>
  )
}