import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeEmptyStateProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  action?: ReactNode
  description?: ReactNode
  icon?: ReactNode
  title: ReactNode
}

export function NativeEmptyState({
  action,
  className,
  description,
  icon,
  title,
  ...props
}: NativeEmptyStateProps) {
  return (
    <div className={nativeClassNames('native-empty-state', className)} {...props}>
      {icon ? <div className="native-empty-state-icon">{icon}</div> : null}
      <strong>{title}</strong>
      {description ? <p>{description}</p> : null}
      {action ? <div className="native-empty-state-action">{action}</div> : null}
    </div>
  )
}