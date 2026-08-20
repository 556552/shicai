import type { CSSProperties } from 'react'
import { normalizeShotGrammar } from '../../shared/shotGrammar.mjs'

export type CinematicShotGrammar = ReturnType<typeof normalizeShotGrammar>

type CinematicShotStageProps = {
  grammar: CinematicShotGrammar
  /** 缩略图用更小的 viewBox 密度，避免细线在 42px 宽里糊成一团。 */
  compact?: boolean
  className?: string
}

function subjectScale(scale: string) {
  if (scale === 'ecu') return 1.42
  if (scale === 'cu') return 1.18
  if (scale === 'mcu') return 0.96
  if (scale === 'ms') return 0.78
  if (scale === 'mls') return 0.62
  if (scale === 'ls') return 0.44
  return 0.28
}

function figureCount(framing: string) {
  if (framing === 'group') return 4
  if (framing === 'two' || framing === 'ots' || framing === 'silhouette') return 2
  return 1
}

/**
 * 语法舞台。没有主题矢量、也没有用户素材时，仍能靠尺度/机位/布光读出这一拍。
 * 不画任何电影角色，只画可复用的几何句式。
 */
export function CinematicShotStage({ grammar, compact = false, className }: CinematicShotStageProps) {
  const shot = normalizeShotGrammar(grammar)
  const scale = subjectScale(shot.scale)
  const figures = figureCount(shot.framing)
  const originX = 600 + (shot.focus.x - 50) * 8
  const originY = 360 + (shot.focus.y - 50) * 5.2
  const dutch = shot.angle === 'dutch' ? 11 : shot.angle === 'profile' ? 0 : 0
  const lift = shot.angle === 'low' || shot.angle === 'worms-eye' ? 36 : shot.angle === 'high' || shot.angle === 'birds-eye' ? -28 : 0
  const style = {
    '--cine-origin-x': `${shot.focus.x}%`,
    '--cine-origin-y': `${shot.focus.y}%`,
    '--spider-origin-x': `${shot.focus.x}%`,
    '--spider-origin-y': `${shot.focus.y}%`,
  } as CSSProperties

  return (
    <svg
      className={[compact ? 'cinematic-shot-stage is-compact' : 'cinematic-shot-stage', className].filter(Boolean).join(' ')}
      data-shot-scale={shot.scale}
      data-shot-angle={shot.angle}
      data-shot-framing={shot.framing}
      data-shot-composition={shot.composition}
      data-shot-movement={shot.movement}
      data-shot-lighting={shot.lighting}
      viewBox="0 0 1200 720"
      focusable="false"
      aria-hidden="true"
      style={style}
    >
      <g className="cinematic-shot-world" transform={`rotate(${dutch} 600 360) translate(0 ${lift})`}>
        {shot.composition === 'frame-in-frame' ? (
          <g className="cinematic-shot-alley">
            <path d="M0 0h168l-36 720H0Z" />
            <path d="M1200 0h-168l36 720H1200Z" />
          </g>
        ) : null}
        {shot.composition === 'thirds' || shot.composition === 'horizontal' ? (
          <path className="cinematic-shot-guides" d="M400 48v624M800 48v624M72 240h1056M72 480h1056" />
        ) : null}
        <path className="cinematic-shot-horizon" d="M80 520h1040" />
        <path className="cinematic-shot-city" d="M96 520V410h38v-46h28v78h22V348h46v86h30v-40h36v126M1104 520V396h-40v-52h-30v88h-24V332h-50v94h-28v-36h-40v130" />
        {shot.lighting === 'low-key' ? (
          <g className="cinematic-shot-slats">
            <path d="M220 40h760M200 88h800M180 136h840M160 184h880M140 232h920" />
          </g>
        ) : null}
        {shot.lighting === 'rim' || shot.scale === 'els' ? <circle className="cinematic-shot-moon" cx="160" cy="120" r="42" /> : null}
        {shot.lighting === 'rim' || shot.composition === 'frame-in-frame' ? (
          <path className="cinematic-shot-rain" d="m240 80-18 46m70-60-18 46m90-54-18 46m110-50-18 46m140-44-18 46m120-58-18 46m130-48-18 46" />
        ) : null}
        <g className="cinematic-shot-subjects" transform={`translate(${originX} ${originY}) scale(${scale})`}>
          {Array.from({ length: figures }, (_, index) => {
            const spread = figures === 1 ? 0 : (index - (figures - 1) / 2) * 118
            const ots = shot.framing === 'ots' && index === 0
            return (
              <g key={index} className={ots ? 'cinematic-shot-figure is-ots' : 'cinematic-shot-figure'} transform={`translate(${spread} 0)`}>
                <ellipse className="cinematic-shot-head" cx="0" cy="-78" rx="28" ry="32" />
                <path className="cinematic-shot-body" d="M-40 -40c18-22 62-22 80 0l18 118H-58Z" />
              </g>
            )
          })}
        </g>
        <ellipse className="cinematic-shot-ground" cx="600" cy="560" rx="320" ry="22" />
      </g>
      <circle className="cinematic-shot-focus" cx={originX} cy={originY} r={compact ? 10 : 16} />
    </svg>
  )
}

export function cinematicShotCssVars(grammar: CinematicShotGrammar) {
  const shot = normalizeShotGrammar(grammar)
  return {
    '--cine-origin-x': `${shot.focus.x}%`,
    '--cine-origin-y': `${shot.focus.y}%`,
    '--spider-origin-x': `${shot.focus.x}%`,
    '--spider-origin-y': `${shot.focus.y}%`,
  } as CSSProperties
}
