import {
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

export const DEFAULT_ACTION_WORDS = Object.freeze(['点击', '踩', '踩踏', '践踏'])

type ActionBurst = {
  id: number
  left: number
  top: number
  word: string
}

const ACTION_EFFECT_RAYS = Array.from({ length: 8 }, (_, index) => index)
const ACTION_EFFECT_PARTICLES = Array.from({ length: 7 }, (_, index) => index)

export function normalizeActionWords(value: readonly string[] | string) {
  const source = typeof value === 'string' ? value.split(/[\n,，]+/) : value
  return [...new Set(source.map((word) => `${word}`.trim()).filter(Boolean))].slice(0, 20)
}

export function selectActionWord(words: readonly string[], lastWord: string, random = Math.random) {
  const normalized = normalizeActionWords(words)
  if (!normalized.length) return DEFAULT_ACTION_WORDS[0]
  let index = Math.min(normalized.length - 1, Math.max(0, Math.floor(random() * normalized.length)))
  if (normalized.length > 1 && normalized[index] === lastWord) index = (index + 1) % normalized.length
  return normalized[index]
}

export function useActionClickEffect(
  words: readonly string[] = DEFAULT_ACTION_WORDS,
  enabled = true,
) {
  const [bursts, setBursts] = useState<ActionBurst[]>([])
  const sequenceRef = useRef(0)
  const lastWordRef = useRef('')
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
    // 将冲击中心收进视口，避免顶栏和屏幕边缘裁掉电影感的外围层次。
    const safeXRadius = Math.min(110, window.innerWidth / 2)
    const safeYRadius = Math.min(110, window.innerHeight / 2)
    const left = Math.min(window.innerWidth - safeXRadius, Math.max(safeXRadius, pointerLeft))
    const top = Math.min(window.innerHeight - safeYRadius, Math.max(safeYRadius, pointerTop))
    const id = ++sequenceRef.current
    const word = selectActionWord(words, lastWordRef.current)
    lastWordRef.current = word
    setBursts((current) => [...current.slice(-3), { id, left, top, word }])
    window.clearTimeout(cleanupTimerRef.current)
    cleanupTimerRef.current = window.setTimeout(() => setBursts([]), 1_300)
  }, [enabled, words])

  const actionEffectLayer = bursts.length > 0 && typeof document !== 'undefined' ? createPortal(
    <span className="action-click-effect-layer" aria-hidden="true">
      {bursts.map((burst) => (
        <span
          className={`action-click-burst action-click-burst-${burst.id % 3} ${burst.id % 2 ? 'drift-left' : 'drift-right'}`}
          key={burst.id}
          onAnimationEnd={(event) => {
            if (event.currentTarget === event.target) removeBurst(burst.id)
          }}
          style={{ left: burst.left, top: burst.top }}
        >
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
          </svg>
          <span className="action-click-rays">
            {ACTION_EFFECT_RAYS.map((ray) => <span className="action-click-ray" key={ray} />)}
          </span>
          <span className="action-click-particles">
            {ACTION_EFFECT_PARTICLES.map((particle) => <span className="action-click-particle" key={particle} />)}
          </span>
          <span className="action-click-word" data-word={burst.word}>{burst.word}</span>
        </span>
      ))}
    </span>,
    document.body,
  ) : null

  return { actionEffectLayer, triggerActionEffect }
}
