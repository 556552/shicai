import type { CSSProperties } from 'react'

export type CinematicShotGrammar = {
  scale: string
  angle: string
  framing: string
  composition: string
  movement: string
  lighting: string
  grade: string
  lensMm: number
  focus: { x: number; y: number }
}

type ShotHud = {
  camera: string
  lens: string
  label: string
  kicker: string
  signal: string
  title: string
  detail: string
  energy: number
}

type CinematicShotStageProps = {
  shotId?: string
  grammar: CinematicShotGrammar
  hud?: ShotHud
  compact?: boolean
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

export function CinematicShotStage({ shotId = '', grammar, hud, compact = false }: CinematicShotStageProps) {
  const energy = hud ? clamp01(hud.energy / 100) : 0.42
  const style = {
    '--cine-energy': energy,
    '--cine-focus-x': `${grammar.focus.x}%`,
    '--cine-focus-y': `${grammar.focus.y}%`,
    '--cine-lens': grammar.lensMm,
  } as CSSProperties

  return (
    <div
      className={[
        'cinematic-shot-stage',
        compact ? 'is-compact' : '',
        `cinematic-shot-scale-${grammar.scale}`,
        `cinematic-shot-angle-${grammar.angle}`,
        `cinematic-shot-frame-${grammar.framing}`,
        `cinematic-shot-comp-${grammar.composition}`,
        `cinematic-shot-move-${grammar.movement}`,
        `cinematic-shot-light-${grammar.lighting}`,
        `cinematic-shot-grade-${grammar.grade}`,
      ].filter(Boolean).join(' ')}
      data-shot={shotId}
      data-scale={grammar.scale}
      data-angle={grammar.angle}
      data-framing={grammar.framing}
      data-composition={grammar.composition}
      data-movement={grammar.movement}
      data-lighting={grammar.lighting}
      data-grade={grammar.grade}
      style={style}
    >
      <div className="cinematic-shot-ground" aria-hidden="true" />
      <div className="cinematic-shot-horizon" aria-hidden="true" />
      <div className="cinematic-shot-corridor" aria-hidden="true">
        <i /><i /><i />
      </div>
      <div className="cinematic-shot-tatami" aria-hidden="true">
        <i /><i /><i /><i />
      </div>
      <div className="cinematic-shot-window" aria-hidden="true">
        <i /><i /><i /><i />
      </div>
      <div className="cinematic-shot-alley" aria-hidden="true">
        <i /><i />
      </div>
      <div className="cinematic-shot-thirds" aria-hidden="true">
        <i /><i /><i /><i />
      </div>
      <div className="cinematic-shot-slats" aria-hidden="true">
        <i /><i /><i /><i /><i /><i />
      </div>
      <div className="cinematic-shot-rim" aria-hidden="true" />
      <div className="cinematic-shot-side-key" aria-hidden="true" />
      <div className="cinematic-shot-silhouette" aria-hidden="true" />
      <div className="cinematic-shot-insert" aria-hidden="true">
        <i />
      </div>
      <div className="cinematic-shot-pov" aria-hidden="true">
        <i /><i />
      </div>
      <div className="cinematic-shot-profile" aria-hidden="true">
        <i /><i />
      </div>
      <div className="cinematic-shot-ots" aria-hidden="true">
        <i /><i />
      </div>
      <div className="cinematic-shot-subject" aria-hidden="true">
        <i /><i />
      </div>
      <div className="cinematic-shot-rain" aria-hidden="true">
        <i /><i /><i /><i /><i /><i />
      </div>
      <div className="cinematic-shot-focus" aria-hidden="true" />
      {hud && !compact ? (
        <div className="cinematic-shot-caption">
          <strong>{hud.title}</strong>
          <span>{grammar.lensMm}mm · {hud.kicker}</span>
        </div>
      ) : null}
    </div>
  )
}
