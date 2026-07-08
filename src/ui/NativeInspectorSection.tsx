import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeInspectorSectionProps = HTMLAttributes<HTMLElement> & {
  actions?: ReactNode
  children: ReactNode
  eyebrow?: ReactNode
  title: ReactNode
}

export function NativeInspectorSection({
  actions,
  children,
  className,
  eyebrow,
  title,
  ...props
}: NativeInspectorSectionProps) {
  return (
    <section className={nativeClassNames('native-inspector-section', className)} {...props}>
      <header className="native-inspector-section-header">
        <div>
          {eyebrow ? <span>{eyebrow}</span> : null}
          <strong>{title}</strong>
        </div>
        {actions ? <div className="native-inspector-section-actions">{actions}</div> : null}
      </header>
      <div className="native-inspector-section-body">{children}</div>
    </section>
  )
}
