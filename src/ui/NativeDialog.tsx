import { NativeCloseIcon } from './NativeAssetIcon'
import { type HTMLAttributes, type ReactNode, useId, useRef } from 'react'
import { useDialogA11y } from '../modules/dialogA11y'
import { useStableEvent } from '../modules/useAppEnvironment'
import { useOverlayPresence } from '../modules/overlayPresence'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'
import { useDismissTransition } from './useDismissTransition'

export type NativeDialogProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  closeIcon?: ReactNode
  'data-dialog-busy'?: boolean | 'true' | 'false'
  /** 紧凑弹窗由外层承担安全区，避免移动端全屏规则重复增加头尾留白。 */
  'data-dialog-layout'?: 'compact'
  description?: ReactNode
  eyebrow?: ReactNode
  /** 搜索等页头控件与关闭按钮同排。无标题时仍用 label 标识弹窗。 */
  headerContent?: ReactNode
  footer?: ReactNode | ((requestClose: () => void) => ReactNode)
  label: string
  /** 窄屏让出顶栏/底栏时保持非模态，触摸与键盘都可继续访问工作区导航。 */
  leaveWorkspaceChrome?: boolean
  /** 同一弹窗内返回上一页时保留遮罩和外壳。 */
  closeBehavior?: 'dismiss' | 'navigate'
  onClose?: () => void
  overlayClassName?: string
  title?: ReactNode
  titleId?: string
}

export function NativeDialog({
  children,
  className,
  closeIcon,
  'data-dialog-busy': busy,
  description,
  eyebrow,
  footer,
  headerContent,
  label,
  leaveWorkspaceChrome = false,
  closeBehavior = 'dismiss',
  onClose,
  overlayClassName,
  title,
  titleId,
  ...props
}: NativeDialogProps) {
  const generatedTitleId = useId()
  const descriptionId = useId()
  const overlayRef = useRef<HTMLElement>(null)
  // 保存锁与可取消的 aria-busy 加载态分开；统一保护 Escape、遮罩与关闭按钮。
  const locked = busy === true || busy === 'true'
  const { closing, requestClose: dismiss } = useDismissTransition(!locked && closeBehavior === 'dismiss' ? onClose : undefined)
  const requestClose = useStableEvent(() => {
    if (!onClose || locked || closing) return
    if (closeBehavior === 'navigate') onClose()
    else {
      // Escape 来自原生监听，立即屏蔽输入，覆盖 React 提交 closing 前紧接的 Enter。
      if (overlayRef.current) overlayRef.current.inert = true
      dismiss()
    }
  })
  const headingId = titleId ?? generatedTitleId
  const hasDescription = Boolean(description)
  const hasVisibleTitle = Boolean(title)
  useOverlayPresence(`dialog:${headingId}`, true)
  useDialogA11y({
    active: true,
    activeKey: `dialog:${headingId}:${leaveWorkspaceChrome}`,
    constrainToRef: overlayRef,
    onEscape: onClose ? requestClose : undefined,
  })

  return (
    <section
      className={nativeClassNames('native-dialog-overlay', overlayClassName, closing && 'closing')}
      // 退场时同时停用键盘与焦点，避免取消后回车提交并让 busy 锁住关闭回调。
      inert={closing || undefined}
      data-dialog-root
      data-managed-native="true"
      data-dialog-busy={locked ? 'true' : undefined}
      {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
      onClick={(e) => { if (!locked && e.target === e.currentTarget) requestClose() }}
      ref={overlayRef}
    >
      <div
        className={nativeClassNames('native-dialog', className, closing && 'closing')}
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        data-dialog-busy={locked ? 'true' : undefined}
        aria-labelledby={hasVisibleTitle ? headingId : undefined}
        aria-label={hasVisibleTitle ? undefined : label}
        aria-describedby={hasDescription ? descriptionId : undefined}
        {...props}
      >
        {title || eyebrow || description || headerContent || onClose ? (
          <header className="native-dialog-header">
            <div>
              {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
              {title ? <h2 className="native-dialog-title" id={headingId}>{title}</h2> : null}
              {description ? <p id={descriptionId}>{description}</p> : null}
              {headerContent}
            </div>
            {onClose ? <NativeIconButton icon={closeIcon ?? <NativeCloseIcon />} label="关闭" disabled={locked} onClick={requestClose} /> : null}
          </header>
        ) : null}
        <div className="native-dialog-body">{children}</div>
        {footer ? <footer className="native-dialog-footer">{typeof footer === 'function' ? footer(requestClose) : footer}</footer> : null}
      </div>
    </section>
  )
}