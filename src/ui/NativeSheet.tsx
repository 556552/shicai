import { X } from 'lucide-react'
import { type HTMLAttributes, type ReactNode } from 'react'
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
  return (
    <section className={nativeClassNames('native-sheet-overlay', overlayClassName)} data-dialog-root role="dialog" aria-modal="true" aria-label={label}>
      <div className={nativeClassNames('native-sheet', className)} {...props}>
        {title || description || onClose ? (
          <header className="native-sheet-header">
            <div>
              {title ? <strong>{title}</strong> : null}
              {description ? <p>{description}</p> : null}
            </div>
            {onClose ? <NativeIconButton icon={<X size={18} />} label="关闭" onClick={onClose} /> : null}
          </header>
        ) : null}
        <div className="native-sheet-body">{children}</div>
        {footer ? <footer className="native-sheet-footer">{footer}</footer> : null}
      </div>
    </section>
  )
}
