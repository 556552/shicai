import type { CSSProperties } from 'react'
import type { SpiderVerseGeometry } from './spiderVerseGeometry'

type SpiderVerseEffectProps = {
  combo: number
  geometry: SpiderVerseGeometry
  id: number
  variant: 'echo' | 'punch' | 'slash' | 'stamp'
}

const SPEED_LINE_ANGLES = [-164, -139, -111, -79, -48, -21, 12, 39, 68, 101, 132, 158]

function rounded(value: number) {
  return Math.round(value * 10) / 10
}

function point(value: number) {
  return `${rounded(value)}`
}

function createSpeedLines(geometry: SpiderVerseGeometry, id: number) {
  const radius = Math.hypot(geometry.viewportWidth, geometry.viewportHeight)
  return SPEED_LINE_ANGLES.map((angle, index) => {
    const radians = (angle + (id % 3) * 3) * Math.PI / 180
    const inner = 72 + ((index + id) % 4) * 18
    const outer = radius * (0.72 + (index % 3) * 0.09)
    return `M ${point(geometry.pointerX + Math.cos(radians) * inner)} ${point(geometry.pointerY + Math.sin(radians) * inner)} L ${point(geometry.pointerX + Math.cos(radians) * outer)} ${point(geometry.pointerY + Math.sin(radians) * outer)}`
  })
}

function viewportWebSpokes(geometry: SpiderVerseGeometry) {
  const { pointerX: x, pointerY: y, viewportHeight: height, viewportWidth: width } = geometry
  return [
    `M ${point(x)} ${point(y)} L 0 0`,
    `M ${point(x)} ${point(y)} L ${point(width / 2)} 0`,
    `M ${point(x)} ${point(y)} L ${point(width)} 0`,
    `M ${point(x)} ${point(y)} L ${point(width)} ${point(height / 2)}`,
    `M ${point(x)} ${point(y)} L ${point(width)} ${point(height)}`,
    `M ${point(x)} ${point(y)} L ${point(width / 2)} ${point(height)}`,
    `M ${point(x)} ${point(y)} L 0 ${point(height)}`,
    `M ${point(x)} ${point(y)} L 0 ${point(height / 2)}`,
  ].join(' ')
}

function SpiderSenseMask() {
  return (
    <svg className="spider-verse-mask" viewBox="0 0 600 300" focusable="false">
      <path className="spider-verse-mask-chroma" d="M300 7C430 7 550 89 570 150c-20 61-140 143-270 143S50 211 30 150C50 89 170 7 300 7Z" />
      <path className="spider-verse-mask-shell" d="M300 7C430 7 550 89 570 150c-20 61-140 143-270 143S50 211 30 150C50 89 170 7 300 7Z" />
      <g className="spider-verse-mask-web">
        <path d="M300 11v278M82 76l436 148M82 224 518 76M30 150h540" />
        <path d="M300 54c91 0 173 39 216 96-43 57-125 96-216 96s-173-39-216-96c43-57 125-96 216-96Z" />
        <path d="M300 98c58 0 111 20 151 52-40 32-93 52-151 52s-111-20-151-52c40-32 93-52 151-52Z" />
      </g>
      <path className="spider-verse-eye spider-verse-eye-left" d="M88 119c57-31 116-39 174-24-23 70-69 113-144 130-20-31-30-66-30-106Z" />
      <path className="spider-verse-eye spider-verse-eye-right" d="M512 119c-57-31-116-39-174-24 23 70 69 113 144 130 20-31 30-66 30-106Z" />
      <g className="spider-verse-sigil">
        <ellipse cx="300" cy="147" rx="10" ry="18" />
        <ellipse cx="300" cy="177" rx="15" ry="23" />
        <path d="m291 145-33-25m33 39-43-5m44 17-37 23m54-49 33-25m-33 39 43-5m-44 17 37 23" />
      </g>
    </svg>
  )
}

export function SpiderVerseEffect({ combo, geometry, id, variant }: SpiderVerseEffectProps) {
  const speedLines = createSpeedLines(geometry, id)
  const ringBase = Math.max(36, Math.min(geometry.viewportWidth, geometry.viewportHeight) * 0.075)
  const style = {
    '--spider-origin-x': `${geometry.pointerX}px`,
    '--spider-origin-y': `${geometry.pointerY}px`,
    '--spider-scene-turn': `${(id % 2 ? 1 : -1) * (2 + combo)}deg`,
  } as CSSProperties

  return (
    <span className={`spider-verse-viewport spider-verse-variant-${variant} spider-verse-combo-${combo}`} style={style}>
      <span className="spider-verse-flash" />
      <span className="spider-verse-panel-field"><span /><span /><span /></span>
      <span className="spider-verse-halftone-field" />
      <svg
        className="spider-verse-web-field"
        viewBox={`0 0 ${geometry.viewportWidth} ${geometry.viewportHeight}`}
        preserveAspectRatio="none"
        focusable="false"
      >
        <g className="spider-verse-speed-lines">
          {speedLines.map((path, index) => <path d={path} key={index} pathLength="1" />)}
        </g>
        <g className="spider-verse-viewport-web">
          <path d={viewportWebSpokes(geometry)} pathLength="1" />
          <ellipse cx={geometry.pointerX} cy={geometry.pointerY} rx={ringBase * 1.35} ry={ringBase} pathLength="1" />
          <ellipse cx={geometry.pointerX} cy={geometry.pointerY} rx={ringBase * 2.65} ry={ringBase * 1.92} pathLength="1" />
          <ellipse cx={geometry.pointerX} cy={geometry.pointerY} rx={ringBase * 4.2} ry={ringBase * 3.05} pathLength="1" />
        </g>
        <g className="spider-verse-web-shot">
          <path className="spider-verse-web-shadow" d={geometry.primaryPath} pathLength="1" />
          <path className="spider-verse-web-chroma" d={geometry.echoPath} pathLength="1" />
          <path className="spider-verse-web-primary" d={geometry.primaryPath} pathLength="1" />
          <path className="spider-verse-web-filament" d={geometry.echoPath} pathLength="1" />
          {combo > 1 ? <path className="spider-verse-web-cross" d={geometry.crossPath} pathLength="1" /> : null}
        </g>
        <g className="spider-verse-anchor" transform={`translate(${geometry.anchorX} ${geometry.anchorY})`}>
          <circle r="8" />
          <circle r="19" />
          <path d="M-27 0H27M0-27V27M-19-19 19 19M19-19-19 19" />
        </g>
        {combo > 1 ? (
          <g className="spider-verse-anchor spider-verse-anchor-secondary" transform={`translate(${geometry.secondaryAnchorX} ${geometry.secondaryAnchorY})`}>
            <circle r="7" />
            <circle r="16" />
            <path d="M-23 0H23M0-23V23M-16-16 16 16M16-16-16 16" />
          </g>
        ) : null}
        <g className="spider-verse-sense-rings" transform={`translate(${geometry.pointerX} ${geometry.pointerY})`}>
          <path d="M-34-10C-18-35 18-35 34-10M-46 4C-24-49 24-49 46 4M-60 22C-30-62 30-62 60 22" />
        </g>
      </svg>
      {combo >= 3 ? <SpiderSenseMask /> : null}
      <span className="spider-verse-vignette" />
    </span>
  )
}
