import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeToolbarProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  after?: ReactNode
  before?: ReactNode
  subtitle?: ReactNode
  title?: ReactNode
}

export function NativeToolbar({
  after,
  before,
  children,
  className,
  role = 'toolbar',
  subtitle,
  title,
  ...props
}: NativeToolbarProps) {
  return (
    <div className={nativeClassNames('native-toolbar', className)} role={role} {...props}>
      {before ? <div className="native-toolbar-before">{before}</div> : null}
      {title || subtitle ? (
        <div className="native-toolbar-title">
          {title ? <strong>{title}</strong> : null}
          {subtitle ? <small>{subtitle}</small> : null}
        </div>
      ) : null}
      {children ? <div className="native-toolbar-content">{children}</div> : null}
      {after ? <div className="native-toolbar-after">{after}</div> : null}
    </div>
  )
}
