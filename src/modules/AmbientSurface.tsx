import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'
import type { AmbientIntensity, AmbientVisual } from './visualIdentity'
import { ambientVisualStyle } from './visualIdentity'

type AmbientElement = 'div' | 'section' | 'main'

type AmbientSurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: AmbientElement
  visual: AmbientVisual
  intensity?: AmbientIntensity
  children: ReactNode
}

export function AmbientSurface({
  as: Element = 'div',
  visual,
  intensity = visual.intensity,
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
      <div className="ambient-content">
        {children}
      </div>
    </Element>
  )
}

export function AmbientArtwork({ visual }: { visual: AmbientVisual }) {
  return (
    <figure className={visual.artworkUrl ? 'ambient-artwork has-image' : 'ambient-artwork'}>
      <div className="ambient-artwork-media" aria-hidden="true">
        {visual.artworkUrl ? (
          <img src={visual.artworkUrl} alt="" decoding="async" />
        ) : null}
      </div>
      <figcaption>
        <span>{visual.sourceType === 'result' ? '当前结果' : '当前素材库'}</span>
        <strong>{visual.title}</strong>
        {visual.subtitle ? <em>{visual.subtitle}</em> : null}
      </figcaption>
    </figure>
  )
}
