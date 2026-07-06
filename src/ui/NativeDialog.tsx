import { X } from 'lucide-react'
import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'
import { NativeIconButton } from './NativeIconButton'

export type NativeDialogProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  description?: ReactNode
  eyebrow?: ReactNode
  footer?: ReactNode
  label: string
  onClose?: () => void
  overlayClassName?: string
  title?: ReactNode
}

// 中文注释：是什么：NativeDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  return (
    <section className={nativeClassNames('native-dialog-overlay', overlayClassName)} role="dialog" aria-modal="true" aria-label={label}>
      <div className={nativeClassNames('native-dialog', className)} {...props}>
        {title || eyebrow || description || onClose ? (
          <header className="native-dialog-header">
            <div>
              {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
              {title ? <strong>{title}</strong> : null}
              {description ? <p>{description}</p> : null}
            </div>
            {onClose ? <NativeIconButton icon={<X size={18} />} label="关闭" onClick={onClose} /> : null}
          </header>
        ) : null}
        <div className="native-dialog-body">{children}</div>
        {footer ? <footer className="native-dialog-footer">{footer}</footer> : null}
      </div>
    </section>
  )
}
