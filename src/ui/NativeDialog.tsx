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
    <section className={nativeClassNames('native-dialog-overlay', overlayClassName)} data-dialog-root role="dialog" aria-modal="true" aria-label={label}>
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
