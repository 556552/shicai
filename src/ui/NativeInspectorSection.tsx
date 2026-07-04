import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeInspectorSectionProps = HTMLAttributes<HTMLElement> & {
  actions?: ReactNode
  children: ReactNode
  eyebrow?: ReactNode
  title: ReactNode
}

// 中文注释：是什么：NativeInspectorSection 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
