import {
  Fragment,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { createSpiderVerseGeometry, type SpiderVerseGeometry } from './spiderVerseGeometry'
import {
  resolveSpiderVerseRenderConfig,
  type SpiderVerseRenderConfigInput,
} from './spiderVerseRenderConfig'
import { spiderVerseSequenceStep } from './spiderVerseSequence'

// The full SVG reel is deliberately kept out of the authenticated shell until an action is used.
// eslint-disable-next-line react-refresh/only-export-components -- This lazy boundary keeps the cinematic chunk out of the authenticated shell.
const SpiderVerseEffect = lazy(() => import('./SpiderVerseEffect').then(({ SpiderVerseEffect: Effect }) => ({ default: Effect })))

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
  sequenceStep: number
  exitX: number
  exitY: number
  tilt: number
  top: number
  variant: ActionBurstVariant
  word: string
  webGeometry: SpiderVerseGeometry
}

export type ActionBurstVariant = 'echo' | 'punch' | 'slash' | 'stamp'
export type ActionWordLengthClass = 'long' | 'medium' | 'short'

const ACTION_EFFECT_RAYS = Array.from({ length: 8 }, (_, index) => index)
const ACTION_EFFECT_PARTICLES = Array.from({ length: 7 }, (_, index) => index)
export const ACTION_EFFECT_MAX_COMBO = 7
export const ACTION_EFFECT_CLEANUP_MS = 2_850
export const ACTION_EFFECT_COMBO_WINDOW_MS = 900
const ACTION_EFFECT_COMBO_DISTANCE_PX = 120

function finiteOr(value: number, fallback: number) {
  return Number.isFinite(value) ? value : fallback
}

function normalizedId(value: number) {
  return Number.isFinite(value)
    ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(value)))
    : 0
}

function clamp(value: number, minimum: number, maximum: number) {
  const lower = Math.min(minimum, maximum)
  const upper = Math.max(minimum, maximum)
  return Math.min(upper, Math.max(lower, value))
}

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
  const length = Array.from(`${word ?? ''}`.trim()).length
  if (length <= 2) return 'short'
  if (length <= 6) return 'medium'
  return 'long'
}

export function selectActionBurstVariant(id: number, word: string, combo: number): ActionBurstVariant {
  const safeId = normalizedId(id)
  const safeCombo = Math.max(1, normalizedId(combo))
  if (safeCombo >= 3) return 'echo'
  const variants: ActionBurstVariant[] = ['punch', 'slash', 'stamp', 'echo']
  return variants[(safeId + Array.from(`${word ?? ''}`).length + safeCombo) % variants.length]
}

export function latestCinematicBurstId(bursts: readonly { id: number }[]) {
  return bursts.at(-1)?.id ?? null
}

export function shouldRemoveCompletedActionBurst(burstId: number, cinematicBurstId: number | null) {
  return burstId !== cinematicBurstId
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
  const width = Math.max(1, finiteOr(viewportWidth, 1))
  const height = Math.max(1, finiteOr(viewportHeight, 1))
  const safePointerLeft = finiteOr(pointerLeft, width / 2)
  const safePointerTop = finiteOr(pointerTop, height / 2)
  const safeId = normalizedId(id)
  const stageRadius = width <= 480 ? 120 : 150
  const safeXRadius = Math.min(lengthClass === 'long' ? 180 : stageRadius, width / 2)
  const safeYRadius = Math.min(stageRadius, height / 2)
  const left = clamp(safePointerLeft, safeXRadius, width - safeXRadius)
  const top = clamp(safePointerTop, safeYRadius, height - safeYRadius)
  const directionX = safePointerLeft <= width / 2 ? 1 : -1
  const directionY = safePointerTop <= height / 2 ? 1 : -1
  const variation = ((safeId * 37) % 9) - 4
  const originX = safePointerLeft - left
  const originY = safePointerTop - top
  const originDistance = Math.hypot(originX, originY)
  return {
    left,
    top,
    midX: directionX * (10 + Math.abs(variation)),
    midY: directionY * 12,
    exitX: directionX * (32 + Math.abs(variation) * 2),
    exitY: directionY * (58 + (safeId % 3) * 5),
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
  spiderVerse?: SpiderVerseRenderConfigInput,
) {
  const renderConfig = useMemo(() => resolveSpiderVerseRenderConfig(spiderVerse), [spiderVerse])
  const [bursts, setBursts] = useState<ActionBurst[]>([])
  const [spiderVerseStylesReady, setSpiderVerseStylesReady] = useState(false)
  const sequenceRef = useRef(0)
  const lastWordRef = useRef('')
  const comboRef = useRef({ count: 0, left: 0, top: 0, triggeredAt: 0 })
  const cleanupTimerRef = useRef(0)
  const spiderVerseStylesRequestedRef = useRef(false)
  const mountedRef = useRef(true)

  const removeBurst = useCallback((id: number) => {
    setBursts((current) => current.filter((burst) => burst.id !== id))
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      window.clearTimeout(cleanupTimerRef.current)
    }
  }, [])

  const loadSpiderVerseStyles = useCallback(() => {
    if (spiderVerseStylesRequestedRef.current) return
    spiderVerseStylesRequestedRef.current = true
    // Keep the initial workspace CSS lean; the cinematic layer is only needed after the first action.
    void import('./spiderVerseStyleLoader')
      .then(({ spiderVerseStylesLoaded }) => {
        if (spiderVerseStylesLoaded() && mountedRef.current) setSpiderVerseStylesReady(true)
      })
      .catch(() => {
        // A transient chunk failure should not disable the effect for the rest of this session.
        spiderVerseStylesRequestedRef.current = false
      })
  }, [])

  useEffect(() => {
    if (!enabled || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    // Prewarm the split CSS chunk so the first interaction starts with a complete cinematic frame.
    loadSpiderVerseStyles()
  }, [enabled, loadSpiderVerseStyles])

  const triggerActionEffect = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (!enabled || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    loadSpiderVerseStyles()
    // Keyboard activation reports a zero-coordinate click with detail=0; a real corner click still has detail>0.
    const pointerOrigin = event.clientX !== 0 || event.clientY !== 0 || event.detail > 0
    const targetRect = event.currentTarget.getBoundingClientRect()
    const pointerLeft = pointerOrigin ? event.clientX : targetRect.left + targetRect.width / 2
    const pointerTop = pointerOrigin ? event.clientY : targetRect.top + targetRect.height / 2
    const id = ++sequenceRef.current
    const word = selectActionWord(words, lastWordRef.current)
    const now = window.performance.now()
    const previousCombo = comboRef.current
    const continuesCombo = now - previousCombo.triggeredAt <= ACTION_EFFECT_COMBO_WINDOW_MS
      && Math.hypot(pointerLeft - previousCombo.left, pointerTop - previousCombo.top) <= ACTION_EFFECT_COMBO_DISTANCE_PX
    const combo = continuesCombo ? Math.min(ACTION_EFFECT_MAX_COMBO, previousCombo.count + 1) : 1
    comboRef.current = { count: combo, left: pointerLeft, top: pointerTop, triggeredAt: now }
    const lengthClass = actionWordLengthClass(word)
    const motion = createActionBurstMotion(pointerLeft, pointerTop, window.innerWidth, window.innerHeight, id, lengthClass)
    lastWordRef.current = word
    const nextBurst: ActionBurst = {
      combo,
      id,
      lengthClass,
      sequenceStep: spiderVerseSequenceStep(id, renderConfig.sequence),
      variant: selectActionBurstVariant(id, word, combo),
      webGeometry: createSpiderVerseGeometry(pointerLeft, pointerTop, window.innerWidth, window.innerHeight, id, {
        height: targetRect.height,
        left: targetRect.left,
        top: targetRect.top,
        width: targetRect.width,
      }),
      word,
      ...motion,
    }
    // 同一连击更新当前镜头，停顿后的点击才增加新的景深层。
    setBursts((current) => combo > 1 && current.length
      ? [...current.slice(0, -1), nextBurst]
      : [...current.slice(-2), nextBurst])
    window.clearTimeout(cleanupTimerRef.current)
    cleanupTimerRef.current = window.setTimeout(() => setBursts([]), ACTION_EFFECT_CLEANUP_MS)
  }, [enabled, loadSpiderVerseStyles, renderConfig, words])

  const cinematicBurstId = latestCinematicBurstId(bursts)
  const actionEffectLayer = bursts.length > 0 && typeof document !== 'undefined' ? createPortal(
    <span className="action-click-effect-layer" aria-hidden="true">
      {bursts.map((burst) => (
        <Fragment key={burst.id}>
          {spiderVerseStylesReady && burst.id === cinematicBurstId
            ? (
              <Suspense fallback={null}>
                <SpiderVerseEffect combo={burst.combo} geometry={burst.webGeometry} id={burst.id} renderConfig={renderConfig} sequence={burst.sequenceStep} variant={burst.variant} />
              </Suspense>
            )
            : null}
          <span
            className={`action-click-burst action-click-variant-${burst.variant} action-click-length-${burst.lengthClass} action-click-combo-${burst.combo}${burst.combo >= 3 ? ' action-click-combo-high' : ''}`}
            onAnimationEnd={(event) => {
              if (event.currentTarget === event.target
                && shouldRemoveCompletedActionBurst(burst.id, cinematicBurstId)) removeBurst(burst.id)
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
        </Fragment>
      ))}
    </span>,
    document.body,
  ) : null

  return { actionEffectLayer, triggerActionEffect }
}
