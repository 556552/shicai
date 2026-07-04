import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'
import type { AmbientIntensity, AmbientVisual } from './visualIdentity'
import { ambientVisualStyle } from './visualIdentity'

type AmbientElement = 'div' | 'section' | 'main'

type AmbientSurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: AmbientElement
  visual: AmbientVisual
  intensity?: AmbientIntensity
  background?: ReactNode
  children: ReactNode
}

// 中文注释：是什么：AmbientSurface 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function AmbientSurface({
  as: Element = 'div',
  visual,
  intensity = visual.intensity,
  background,
  className,
  style,
  children,
  ...props
}: AmbientSurfaceProps) {
  const mergedStyle = {
    ...ambientVisualStyle(visual),
    ...style,
  } as CSSProperties
  const classes = ['ambient-surface', `ambient-${intensity}`, className].filter(Boolean).join(' ')

  return (
    <Element
      className={classes}
      data-ambient-source={visual.sourceType}
      style={mergedStyle}
      {...props}
    >
      <span className="ambient-field" aria-hidden="true" />
      {background}
      <div className="ambient-content">
        {children}
      </div>
    </Element>
  )
}
