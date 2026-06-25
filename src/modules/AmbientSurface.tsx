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
