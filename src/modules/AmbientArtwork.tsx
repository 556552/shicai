import { useEffect, useRef, type MutableRefObject } from 'react'
import { ambientVisualStyle, type AmbientVisual } from './visualIdentity'

export type AmbientArtworkVariant = 'poster' | 'tile' | 'strip'

export type AmbientArtworkProps = {
  visual: AmbientVisual
  variant?: AmbientArtworkVariant
  className?: string
  showMeta?: boolean
  active?: boolean
  label?: string
  renderCanvas?: boolean
}

export function AmbientArtwork({
  visual,
  variant = 'poster',
  className,
  showMeta = true,
  active = false,
  label,
  renderCanvas,
}: AmbientArtworkProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const shouldRenderCanvas = renderCanvas ?? variant === 'poster'

  useAmbientArtworkCanvas(canvasRef, visual, active, variant, shouldRenderCanvas)

  const classes = [
    'ambient-artwork',
    `ambient-artwork-${variant}`,
    shouldRenderCanvas ? 'with-canvas' : 'static-artwork',
    visual.artworkUrl ? 'has-image' : '',
    active ? 'active' : '',
    className,
  ].filter(Boolean).join(' ')

  return (
    <figure className={classes} style={ambientVisualStyle(visual)}>
      <div className="ambient-artwork-media" aria-hidden="true">
        {shouldRenderCanvas ? <canvas ref={canvasRef} /> : null}
        {visual.artworkUrl ? (
          <img src={visual.artworkUrl} alt="" decoding="async" loading={variant === 'poster' ? 'eager' : 'lazy'} />
        ) : null}
      </div>
      {showMeta ? (
        <figcaption>
          <span>{label ?? ambientArtworkLabel(visual)}</span>
          <strong>{visual.title}</strong>
          {visual.subtitle ? <em>{visual.subtitle}</em> : null}
        </figcaption>
      ) : null}
    </figure>
  )
}

function useAmbientArtworkCanvas(
  canvasRef: MutableRefObject<HTMLCanvasElement | null>,
  visual: AmbientVisual,
  active: boolean,
  variant: AmbientArtworkVariant,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    let frame = 0
    let disposed = false
    const seed = hashString(visual.key)
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const shouldAnimate = variant !== 'tile' && !reduceMotion
    const colors = [
      canvasColor(visual.palette.primary, '#ff375f'),
      canvasColor(visual.palette.secondary, '#0a84ff'),
      canvasColor(visual.palette.accent, '#ffd60a'),
    ]

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const scale = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.round(rect.width * scale))
      const height = Math.max(1, Math.round(rect.height * scale))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      context.setTransform(scale, 0, 0, scale, 0, 0)
    }

    const draw = (time: number) => {
      if (disposed) return
      resize()
      const width = canvas.clientWidth || 1
      const height = canvas.clientHeight || 1
      const t = shouldAnimate ? time / 1000 : 0
      const pulse = active ? 1.18 : 1

      const base = context.createLinearGradient(0, 0, width, height)
      base.addColorStop(0, colors[0])
      base.addColorStop(0.55, colors[1])
      base.addColorStop(1, colors[2])
      context.globalAlpha = 1
      context.fillStyle = base
      context.fillRect(0, 0, width, height)

      // Canvas gives the abstract covers their own motion without tying the effect to business data.
      for (let index = 0; index < 5; index += 1) {
        const phase = (seed % (97 + index * 31)) / 97 + index
        const radius = Math.max(width, height) * (0.3 + index * 0.055) * pulse
        const x = width * (0.18 + index * 0.17 + Math.sin(t * (0.11 + index * 0.018) + phase) * 0.14)
        const y = height * (0.18 + ((seed >>> (index * 3)) % 62) / 100 + Math.cos(t * (0.1 + index * 0.02) + phase) * 0.13)
        const blob = context.createRadialGradient(x, y, 0, x, y, radius)
        blob.addColorStop(0, alphaColor(colors[index % colors.length], active ? 0.74 : 0.58))
        blob.addColorStop(0.62, alphaColor(colors[(index + 1) % colors.length], active ? 0.22 : 0.16))
        blob.addColorStop(1, 'rgba(255,255,255,0)')
        context.globalCompositeOperation = index % 2 ? 'screen' : 'source-over'
        context.fillStyle = blob
        context.fillRect(0, 0, width, height)
      }

      const sheen = context.createLinearGradient(width * -0.2, 0, width * 1.2, height)
      const offset = reduceMotion ? 0.46 : (Math.sin(t * 0.24 + seed) + 1) / 2
      sheen.addColorStop(Math.max(0, offset - 0.2), 'rgba(255,255,255,0)')
      sheen.addColorStop(offset, active ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.13)')
      sheen.addColorStop(Math.min(1, offset + 0.22), 'rgba(255,255,255,0)')
      context.globalCompositeOperation = 'screen'
      context.fillStyle = sheen
      context.fillRect(0, 0, width, height)

      context.globalCompositeOperation = 'source-over'
      context.globalAlpha = 0.12
      context.fillStyle = '#000000'
      for (let y = 0; y < height; y += 3) {
        context.fillRect(0, y, width, 1)
      }
      context.globalAlpha = 1

      if (shouldAnimate) frame = window.requestAnimationFrame(draw)
    }

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (shouldAnimate) resize()
      else draw(0)
    })
    observer?.observe(canvas)
    draw(0)

    return () => {
      disposed = true
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [
    active,
    canvasRef,
    enabled,
    variant,
    visual.key,
    visual.palette.accent,
    visual.palette.primary,
    visual.palette.secondary,
  ])
}

function ambientArtworkLabel(visual: AmbientVisual) {
  if (visual.sourceType === 'result') return '当前结果'
  if (visual.sourceType === 'history') return '历史结果'
  if (visual.sourceType === 'group') return '素材库'
  return '视觉身份'
}

function hashString(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function canvasColor(value: string, fallback: string) {
  const hsl = value.match(/^hsl\(([-\d.]+)\s+([-\d.]+%)\s+([-\d.]+%)(?:\s*\/\s*([-\d.]+))?\)$/)
  if (hsl) {
    return hsl[4]
      ? `hsla(${hsl[1]}, ${hsl[2]}, ${hsl[3]}, ${hsl[4]})`
      : `hsl(${hsl[1]}, ${hsl[2]}, ${hsl[3]})`
  }
  const rgb = value.match(/^rgb\((\d+)\s+(\d+)\s+(\d+)\)$/)
  if (rgb) return `rgb(${rgb[1]}, ${rgb[2]}, ${rgb[3]})`
  return value || fallback
}

function alphaColor(value: string, alpha: number) {
  if (value.startsWith('rgb(')) return value.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`)
  if (value.startsWith('hsl(')) return value.replace('hsl(', 'hsla(').replace(')', `, ${alpha})`)
  return value
}
