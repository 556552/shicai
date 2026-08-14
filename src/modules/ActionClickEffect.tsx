import {
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

export const DEFAULT_ACTION_WORDS = Object.freeze(['点击', '踩', '踩踏', '践踏'])

type ActionBurst = {
  combo: number
  id: number
  lengthClass: ActionWordLengthClass
  left: number
  midX: number
  midY: number
  originAngle: number
  originDistance: number
  originX: number
  originY: number
  exitX: number
  exitY: number
  tilt: number
  top: number
  variant: ActionBurstVariant
  word: string
}

export type ActionBurstVariant = 'echo' | 'punch' | 'slash' | 'stamp'
export type ActionWordLengthClass = 'long' | 'medium' | 'short'

const ACTION_EFFECT_RAYS = Array.from({ length: 8 }, (_, index) => index)
const ACTION_EFFECT_PARTICLES = Array.from({ length: 7 }, (_, index) => index)

export function normalizeActionWords(value: readonly string[] | string) {
  const source = typeof value === 'string' ? value.split(/[\n,，、;；]+/) : value
  return [...new Set(source.map((word) => `${word}`.trim()).filter(Boolean))]
}

export function selectActionWord(words: readonly string[], lastWord: string, random = Math.random) {
  const normalized = normalizeActionWords(words)
  if (!normalized.length) return DEFAULT_ACTION_WORDS[0]
  let index = Math.min(normalized.length - 1, Math.max(0, Math.floor(random() * normalized.length)))
  if (normalized.length > 1 && normalized[index] === lastWord) index = (index + 1) % normalized.length
  return normalized[index]
}

export function actionWordLengthClass(word: string): ActionWordLengthClass {
  const length = Array.from(word.trim()).length
  if (length <= 2) return 'short'
  if (length <= 6) return 'medium'
  return 'long'
}

export function selectActionBurstVariant(id: number, word: string, combo: number): ActionBurstVariant {
  if (combo >= 3) return 'echo'
  const variants: ActionBurstVariant[] = ['punch', 'slash', 'stamp', 'echo']
  return variants[(id + Array.from(word).length + combo) % variants.length]
}

/** 将点击坐标编排为朝视口内部运动的微型镜头，保证边缘点击仍能完整显示。 */
export function createActionBurstMotion(
  pointerLeft: number,
  pointerTop: number,
  viewportWidth: number,
  viewportHeight: number,
  id: number,
  lengthClass: ActionWordLengthClass = 'short',
) {
  const width = Math.max(1, viewportWidth)
  const height = Math.max(1, viewportHeight)
  const stageRadius = width <= 480 ? 120 : 150
  const safeXRadius = Math.min(lengthClass === 'long' ? 180 : stageRadius, width / 2)
  const safeYRadius = Math.min(stageRadius, height / 2)
  const left = Math.min(width - safeXRadius, Math.max(safeXRadius, pointerLeft))
  const top = Math.min(height - safeYRadius, Math.max(safeYRadius, pointerTop))
  const directionX = pointerLeft <= width / 2 ? 1 : -1
  const directionY = pointerTop <= height / 2 ? 1 : -1
  const variation = ((id * 37) % 9) - 4
  const originX = pointerLeft - left
  const originY = pointerTop - top
  const originDistance = Math.hypot(originX, originY)
  return {
    left,
    top,
    midX: directionX * (10 + Math.abs(variation)),
    midY: directionY * 12,
    exitX: directionX * (32 + Math.abs(variation) * 2),
    exitY: directionY * (58 + (id % 3) * 5),
    originAngle: originDistance > 0.5 ? Math.atan2(-originY, -originX) * 180 / Math.PI : 0,
    originDistance,
    originX,
    originY,
    tilt: directionX * (6 + Math.abs(variation)),
  }
}

export function useActionClickEffect(
  words: readonly string[] = DEFAULT_ACTION_WORDS,
  enabled = true,
) {
  const [bursts, setBursts] = useState<ActionBurst[]>([])
  const sequenceRef = useRef(0)
  const lastWordRef = useRef('')
  const comboRef = useRef({ count: 0, left: 0, top: 0, triggeredAt: 0 })
  const cleanupTimerRef = useRef(0)

  const removeBurst = useCallback((id: number) => {
    setBursts((current) => current.filter((burst) => burst.id !== id))
  }, [])

  useEffect(() => () => {
    window.clearTimeout(cleanupTimerRef.current)
  }, [])

  const triggerActionEffect = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (!enabled || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const targetRect = event.currentTarget.getBoundingClientRect()
    const pointerOrigin = event.clientX > 0 || event.clientY > 0
    const pointerLeft = pointerOrigin ? event.clientX : targetRect.left + targetRect.width / 2
    const pointerTop = pointerOrigin ? event.clientY : targetRect.top + targetRect.height / 2
    const id = ++sequenceRef.current
    const word = selectActionWord(words, lastWordRef.current)
    const now = window.performance.now()
    const previousCombo = comboRef.current
    const continuesCombo = now - previousCombo.triggeredAt <= 420
      && Math.hypot(pointerLeft - previousCombo.left, pointerTop - previousCombo.top) <= 90
    const combo = continuesCombo ? Math.min(3, previousCombo.count + 1) : 1
    comboRef.current = { count: combo, left: pointerLeft, top: pointerTop, triggeredAt: now }
    const lengthClass = actionWordLengthClass(word)
    const motion = createActionBurstMotion(pointerLeft, pointerTop, window.innerWidth, window.innerHeight, id, lengthClass)
    lastWordRef.current = word
    const nextBurst: ActionBurst = {
      combo,
      id,
      lengthClass,
      variant: selectActionBurstVariant(id, word, combo),
      word,
      ...motion,
    }
    // 同一连击更新当前镜头，停顿后的点击才增加新的景深层。
    setBursts((current) => combo > 1 && current.length
      ? [...current.slice(0, -1), nextBurst]
      : [...current.slice(-2), nextBurst])
    window.clearTimeout(cleanupTimerRef.current)
    cleanupTimerRef.current = window.setTimeout(() => setBursts([]), 1_250)
  }, [enabled, words])

  const actionEffectLayer = bursts.length > 0 && typeof document !== 'undefined' ? createPortal(
    <span className="action-click-effect-layer" aria-hidden="true">
      {bursts.map((burst) => (
        <span
          className={`action-click-burst action-click-variant-${burst.variant} action-click-length-${burst.lengthClass} action-click-combo-${burst.combo}`}
          key={burst.id}
          onAnimationEnd={(event) => {
            if (event.currentTarget === event.target) removeBurst(burst.id)
          }}
          style={{
            left: burst.left,
            top: burst.top,
            '--action-click-exit-x': `${burst.exitX}px`,
            '--action-click-exit-y': `${burst.exitY}px`,
            '--action-click-mid-x': `${burst.midX}px`,
            '--action-click-mid-y': `${burst.midY}px`,
            '--action-click-origin-angle': `${burst.originAngle}deg`,
            '--action-click-origin-distance': `${burst.originDistance}px`,
            '--action-click-origin-x': `${burst.originX}px`,
            '--action-click-origin-y': `${burst.originY}px`,
            '--action-click-tilt': `${burst.tilt}deg`,
          } as CSSProperties}
        >
          <span className="action-click-origin" />
          <span className="action-click-panels"><span /><span /><span /></span>
          <span className="action-click-impact" />
          <span className="action-click-halftone" />
          <svg className="action-click-lattice" viewBox="0 0 220 220" focusable="false">
            <g className="action-click-lattice-spokes">
              <path d="M110 110 110 12M110 110 179 41M110 110 208 110M110 110 179 179M110 110 110 208M110 110 41 179M110 110 12 110M110 110 41 41" />
            </g>
            <g className="action-click-lattice-rings">
              <path d="m110 36 52 22 22 52-22 52-52 22-52-22-22-52 22-52Z" />
              <path d="m110 62 34 14 14 34-14 34-34 14-34-14-14-34 14-34Z" />
              <path d="m110 86 17 7 7 17-7 17-17 7-17-7-7-17 7-17Z" />
            </g>
            <g className="action-click-lattice-slices">
              <path d="m16 73 61 18 33 19 42-25 54 13" />
              <path d="m25 160 58-34 27-16 38 31 48 20" />
            </g>
          </svg>
          <span className="action-click-rays">
            {ACTION_EFFECT_RAYS.map((ray) => <span className="action-click-ray" key={ray} />)}
          </span>
          <span className="action-click-particles">
            {ACTION_EFFECT_PARTICLES.map((particle) => <span className="action-click-particle" key={particle} />)}
          </span>
          <span className="action-click-core" />
          <span className="action-click-word" data-word={burst.word}>{burst.word}</span>
          {burst.combo > 1 ? <small className="action-click-combo">×{burst.combo}</small> : null}
          <span className="action-click-foreground"><span /><span /></span>
        </span>
      ))}
    </span>,
    document.body,
  ) : null

  return { actionEffectLayer, triggerActionEffect }
}
