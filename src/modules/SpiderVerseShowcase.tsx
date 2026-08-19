import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CirclePause,
  CirclePlay,
  CircleUserRound,
  Heart,
  Moon,
  MoveUpRight,
  RotateCcw,
  Shield,
  Swords,
  Users,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DialogPortal } from '../ui/native'
import { NativeButton } from '../ui/NativeButton'
import { useDialogA11y } from './dialogA11y'
import {
  SpiderBoss3FightScene,
  SpiderGirlfriendScene,
  SpiderHeroFullBody,
  SpiderSenseMask,
  SpiderUpsideDownKissScene,
  SpiderVenomFightScene,
  SpiderWebRestScene,
} from './SpiderVerseEffect'
import { SpiderVerseCinematicLayer } from './SpiderVerseCinematicLayer'
import { createSpiderVerseGeometry } from './spiderVerseGeometry'
import {
  resolveSpiderVerseRenderConfig,
  type SpiderVerseRenderConfigInput,
} from './spiderVerseRenderConfig'

export type SpiderVerseShowcaseProps = {
  onClose: () => void
  open: boolean
  /** 与点击特效共用一份渲染配置，展台与实际特效的观感保持一致。 */
  renderConfig?: SpiderVerseRenderConfigInput
}

type ShowcaseScene = 'portrait' | 'swing' | 'clash' | 'threat' | 'kiss' | 'boss' | 'rest' | 'breakthrough' | 'girlfriend'

type ShowcaseSceneSpec = {
  icon: LucideIcon
  id: ShowcaseScene
  shot: number
  camera: string
  label: string
  kicker: string
  signal: string
  title: string
  detail: string
  energy: number
}

const SHOWCASE_SCENES: ShowcaseSceneSpec[] = [
  {
    shot: 1,
    id: 'portrait',
    camera: 'CLOSE / LOCK',
    label: '头像',
    kicker: 'SENSE',
    signal: 'MASK / LOCK',
    title: '蜘蛛感应头像',
    detail: '面罩扫描 · 立体蛛感',
    energy: 82,
    icon: CircleUserRound,
  },
  {
    shot: 2,
    id: 'swing',
    camera: 'WIDE / LAUNCH',
    label: '全身喷网',
    kicker: 'WEB / MOTION',
    signal: 'WEB / CAST',
    title: '全身喷网腾跃',
    detail: '三路蛛丝 · 残影加速',
    energy: 94,
    icon: MoveUpRight,
  },
  {
    shot: 3,
    id: 'clash',
    camera: 'DUAL / IMPACT',
    label: '毒液搏斗',
    kicker: 'VENOM / CLASH',
    signal: 'VENOM / IMPACT',
    title: '蜘蛛侠 × 毒液',
    detail: '蛛网对冲 · 共生体爆发',
    energy: 100,
    icon: Swords,
  },
  {
    shot: 4,
    id: 'threat',
    camera: 'MACRO / TRACE',
    label: '毒液警报',
    kicker: 'THREAT',
    signal: 'SYMBIOTE / TRACE',
    title: '共生体逼近',
    detail: '蛛感过载 · 毒液追踪',
    energy: 89,
    icon: CircleAlert,
  },
  {
    shot: 5,
    id: 'kiss',
    camera: 'INVERT / HEART',
    label: '倒悬之吻',
    kicker: 'KISS',
    signal: 'HEART / THREAD',
    title: '雨夜倒悬之吻',
    detail: '蛛丝悬停 · 心跳共振',
    energy: 76,
    icon: Heart,
  },
  {
    shot: 6,
    id: 'boss',
    camera: 'WIDE / SURGE',
    label: '终极对冲',
    kicker: 'BOSS',
    signal: 'BOSS / SURGE',
    title: '毒液终极对冲',
    detail: '蛛网护盾 · 冲击波',
    energy: 100,
    icon: Shield,
  },
  {
    shot: 7,
    id: 'rest',
    camera: 'TOP / REST',
    label: '蛛网停泊',
    kicker: 'REST',
    signal: 'NIGHT / REST',
    title: '城市上空停泊',
    detail: '月光蛛网 · 并肩静止',
    energy: 62,
    icon: Moon,
  },
  {
    shot: 8,
    id: 'breakthrough',
    camera: 'LOW / BREAK',
    label: '三代破局',
    kicker: 'SPIDER / 03',
    signal: 'SUIT / BREAK',
    title: '第三套战衣破局',
    detail: '双重残影 · 正面碰撞',
    energy: 100,
    icon: Zap,
  },
  {
    shot: 9,
    id: 'girlfriend',
    camera: 'WIDE / CODA',
    label: '并肩尾声',
    kicker: 'CODA',
    signal: 'PARTNER / CODA',
    title: '蛛网天台尾声',
    detail: '伙伴同框 · 心形星轨',
    energy: 70,
    icon: Users,
  },
]

const SHOWCASE_LOOP_MS = 3_200

function nextScene(scene: ShowcaseScene) {
  const index = SHOWCASE_SCENES.findIndex((item) => item.id === scene)
  return SHOWCASE_SCENES[(index + 1) % SHOWCASE_SCENES.length].id
}

function shotNumber(shot: number) {
  return String(shot).padStart(2, '0')
}

/**
 * Each frame gets a tiny visual signature in the rail. The thumbnails stay
 * intentionally simple so the nine-shot overview remains legible at mobile
 * widths while the main stage carries the full animation.
 */
function ShowcaseShotThumbnail({ scene }: { scene: ShowcaseScene }) {
  return (
    <svg className={`spider-verse-showcase-shot-thumb spider-verse-showcase-shot-thumb-${scene}`} viewBox="0 0 72 44" focusable="false" aria-hidden="true">
      <rect className="spider-verse-showcase-shot-thumb-bg" x="1" y="1" width="70" height="42" rx="3" />
      <path className="spider-verse-showcase-shot-thumb-grid" d="M4 35h64M7 7h58" />
      {scene === 'portrait' ? (
        <>
          <circle className="spider-verse-showcase-shot-thumb-ring" cx="36" cy="20" r="14" />
          <path className="spider-verse-showcase-shot-thumb-mask" d="M36 7c10 0 18 7 20 13-2 7-10 14-20 14S18 27 16 20C18 14 26 7 36 7Z" />
          <path className="spider-verse-showcase-shot-thumb-eye" d="m20 16 9-3-3 8-7 3Zm32 0-9-3 3 8 7 3Z" />
        </>
      ) : null}
      {scene === 'swing' ? (
        <>
          <path className="spider-verse-showcase-shot-thumb-web" d="M38 21C48 13 57 11 67 14M38 22c12 2 21 7 28 15M38 23c4 8 5 13 4 18" />
          <path className="spider-verse-showcase-shot-thumb-hero" d="m34 11 5 6-3 9 8 12-6 3-7-11-6 10-6-3 8-13-3-8Z" />
          <circle className="spider-verse-showcase-shot-thumb-eye" cx="35" cy="10" r="3" />
        </>
      ) : null}
      {scene === 'clash' ? (
        <>
          <path className="spider-verse-showcase-shot-thumb-hero" d="m24 10 5 7-3 9 7 11-6 3-7-11-6 8-5-4 9-12-2-7Z" />
          <path className="spider-verse-showcase-shot-thumb-venom" d="M52 8c-9 1-13 7-12 15l-4 10 8 8 9 1 9-5 4-10-4-8c0-7-3-11-10-11Z" />
          <path className="spider-verse-showcase-shot-thumb-impact" d="m36 18 3 4 5-2-3 5 4 3-5 1-1 5-3-4-5 2 3-5-4-3 5-1Z" />
        </>
      ) : null}
      {scene === 'threat' ? (
        <>
          <path className="spider-verse-showcase-shot-thumb-venom" d="M36 8c11 0 18 6 20 13-2 7-9 13-20 13S18 28 16 21c2-7 9-13 20-13Z" />
          <path className="spider-verse-showcase-shot-thumb-eye" d="m21 16 11-3-4 8-8 2Zm30 0-11-3 4 8 8 2Z" />
          <path className="spider-verse-showcase-shot-thumb-tendril" d="M18 28 7 36m47-8 11 8M24 31 16 41m24-10 8 10" />
        </>
      ) : null}
      {scene === 'kiss' ? (
        <>
          <path className="spider-verse-showcase-shot-thumb-web" d="M16 6v32M8 12l56 20M8 32l56-20" />
          <path className="spider-verse-showcase-shot-thumb-hero" d="m31 12 5 5-4 7 5 10-6 3-5-10-7 7-4-5 9-9-2-6Z" />
          <path className="spider-verse-showcase-shot-thumb-partner" d="M45 27c5-7 13-6 15-1-2 6-6 9-12 13-6-4-10-7-12-13 2-5 9-6 9 1Z" />
        </>
      ) : null}
      {scene === 'boss' ? (
        <>
          <ellipse className="spider-verse-showcase-shot-thumb-shield" cx="36" cy="22" rx="22" ry="15" />
          <path className="spider-verse-showcase-shot-thumb-web" d="M14 22h44M36 7v30M21 11l30 22M51 11 21 33" />
          <path className="spider-verse-showcase-shot-thumb-impact" d="m36 14 3 6 7-1-5 5 4 6-7-3-4 6-1-7-7-2 6-3Z" />
        </>
      ) : null}
      {scene === 'rest' ? (
        <>
          <circle className="spider-verse-showcase-shot-thumb-moon" cx="54" cy="13" r="7" />
          <path className="spider-verse-showcase-shot-thumb-web" d="M12 37c8-15 19-22 32-22s24 7 32 22M18 33h52M25 27h38M36 15v22" />
          <path className="spider-verse-showcase-shot-thumb-hero" d="m26 22 4 5-3 5 5 4-5 2-5-5 2-6Z" />
        </>
      ) : null}
      {scene === 'breakthrough' ? (
        <>
          <circle className="spider-verse-showcase-shot-thumb-portal" cx="36" cy="22" r="14" />
          <path className="spider-verse-showcase-shot-thumb-echo" d="m29 11 5 6-3 8 7 10-5 3-7-10-5 8-5-4 8-11-2-6Z" />
          <path className="spider-verse-showcase-shot-thumb-hero" d="m43 11 5 6-3 8 7 10-5 3-7-10-5 8-5-4 8-11-2-6Z" />
        </>
      ) : null}
      {scene === 'girlfriend' ? (
        <>
          <path className="spider-verse-showcase-shot-thumb-heart" d="M36 14c-5-8-14-3-11 4 2 4 7 7 11 10 4-3 9-6 11-10 3-7-6-12-11-4Z" />
          <path className="spider-verse-showcase-shot-thumb-hero" d="m28 27 4 4-2 7-4 1-2-7Z" />
          <path className="spider-verse-showcase-shot-thumb-partner" d="m44 27 4 4 2 7-4 1-5-7Z" />
        </>
      ) : null}
    </svg>
  )
}

function createShowcaseGeometry() {
  return createSpiderVerseGeometry(316, 360, 1200, 720, 404, {
    height: 72,
    left: 262,
    top: 318,
    width: 108,
  })
}

function ShowcaseWebField() {
  const geometry = useMemo(() => createShowcaseGeometry(), [])
  return (
    <svg className="spider-verse-showcase-web-field" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-web-grid">
        <path d={geometry.primaryPath} pathLength="1" />
        <path d={geometry.echoPath} pathLength="1" />
        <path d={geometry.crossPath} pathLength="1" />
        <path d="M316 360 0 0M316 360 1200 0M316 360 1200 720M316 360 0 720" pathLength="1" />
      </g>
      <g className="spider-verse-showcase-web-knot">
        <circle cx="316" cy="360" r="18" />
        <circle cx="316" cy="360" r="34" />
        <path d="M316 318v84M274 360h84" />
      </g>
    </svg>
  )
}

function ShowcasePortraitSignal() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-portrait" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g>
        <circle cx="600" cy="296" r="178" />
        <circle cx="600" cy="296" r="206" />
        <path d="M600 46v82M600 464v82M350 296h82M768 296h82" />
        <path d="M470 170 514 214M730 170 686 214M470 422l44-44M730 422l-44-44" />
        <path className="spider-verse-showcase-portrait-sweep" d="M376 296h448" pathLength="1" />
      </g>
    </svg>
  )
}

function ShowcaseWebSpray() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-spray" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-spray-lines">
        <path d="M618 342C742 262 856 212 1056 224" pathLength="1" />
        <path d="M618 348C784 344 948 402 1114 514" pathLength="1" />
        <path d="M605 342C480 278 344 235 154 266" pathLength="1" />
        <path d="M610 350C488 397 372 455 226 566" pathLength="1" />
      </g>
      <g className="spider-verse-showcase-spray-beads">
        <circle cx="0" cy="0" r="5"><animateMotion begin="120ms" dur="1.3s" repeatCount="indefinite" path="M618 342C742 262 856 212 1056 224" /></circle>
        <circle cx="0" cy="0" r="4"><animateMotion begin="360ms" dur="1.18s" repeatCount="indefinite" path="M618 348C784 344 948 402 1114 514" /></circle>
        <circle cx="0" cy="0" r="4"><animateMotion begin="220ms" dur="1.24s" repeatCount="indefinite" path="M605 342C480 278 344 235 154 266" /></circle>
      </g>
      <g className="spider-verse-showcase-spray-burst" aria-hidden="true">
        <circle cx="614" cy="346" r="12" />
        <circle cx="614" cy="346" r="27" />
        <path d="M614 319v-17M614 373v17M587 346h-17M641 346h17" />
      </g>
    </svg>
  )
}

function ShowcaseClashSignal() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-clash" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-clash-rings">
        <circle cx="600" cy="360" r="72" />
        <circle cx="600" cy="360" r="126" />
        <circle cx="600" cy="360" r="190" />
      </g>
      <path className="spider-verse-showcase-clash-bolt" d="M594 150 628 316l-54 22 37 220-80-166 54-24Z" />
      <path className="spider-verse-showcase-clash-tendril" d="M728 278c126-80 228-49 338 18M726 434c128 62 224 36 328-45" pathLength="1" />
      <g className="spider-verse-showcase-clash-shards" aria-hidden="true">
        <path d="m556 324-54-26 35 39-49 17 53 4-16 42 36-34" />
        <path d="m644 322 51-29-36 41 47 19-51 1 14 43-34-35" />
      </g>
      <circle className="spider-verse-showcase-clash-core" cx="600" cy="360" r="16" />
    </svg>
  )
}

function ShowcaseThreatSignal() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-threat" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-threat-rings">
        <circle cx="600" cy="300" r="198" />
        <circle cx="600" cy="300" r="238" />
      </g>
      <g className="spider-verse-showcase-threat-tendrils">
        <path d="M70 102c154 1 216 79 314 156" pathLength="1" />
        <path d="M1130 84c-161 19-213 94-308 176" pathLength="1" />
        <path d="M92 598c156-10 222-86 316-164" pathLength="1" />
        <path d="M1110 618c-154-15-216-95-306-181" pathLength="1" />
      </g>
    </svg>
  )
}

function ShowcaseShotRail({ itemsRef, scene, onSelect }: { itemsRef: RefObject<HTMLDivElement | null>; onSelect: (next: ShowcaseScene) => void; scene: ShowcaseScene }) {
  return (
    <nav className="spider-verse-showcase-shot-rail" aria-label="九拍分镜总览">
      <span className="spider-verse-showcase-shot-rail-label">09 SHOTS</span>
      <div className="spider-verse-showcase-shot-rail-items" ref={itemsRef} role="list">
        {SHOWCASE_SCENES.map((item) => (
          <NativeButton
            aria-current={item.id === scene ? 'step' : undefined}
            aria-label={`第 ${item.shot} 拍：${item.title}`}
            className={item.id === scene ? 'spider-verse-showcase-shot active' : 'spider-verse-showcase-shot'}
            key={item.id}
            onClick={() => onSelect(item.id)}
            role="listitem"
            data-shot-id={item.id}
            title={`第 ${item.shot} 拍 · ${item.title}`}
          >
            <ShowcaseShotThumbnail scene={item.id} />
            <span className="spider-verse-showcase-shot-number">{shotNumber(item.shot)}</span>
            <i aria-hidden="true" />
            <span className="spider-verse-showcase-shot-label">{item.label}</span>
          </NativeButton>
        ))}
      </div>
    </nav>
  )
}

function ShowcaseArt({ scene, cycle }: { cycle: number; scene: ShowcaseScene }) {
  return (
    <div className="spider-verse-showcase-art" data-cycle={cycle} data-scene={scene} key={`${scene}-${cycle}`}>
      {scene === 'portrait' ? <><ShowcasePortraitSignal /><SpiderSenseMask /></> : null}
      {scene === 'swing' ? <><ShowcaseWebSpray /><SpiderHeroFullBody /></> : null}
      {scene === 'clash' ? <><ShowcaseClashSignal /><SpiderVenomFightScene /></> : null}
      {scene === 'threat' ? <><ShowcaseThreatSignal /><SpiderSenseMask /></> : null}
      {scene === 'kiss' ? <SpiderUpsideDownKissScene /> : null}
      {scene === 'boss' ? <SpiderVenomFightScene climax /> : null}
      {scene === 'rest' ? <SpiderWebRestScene /> : null}
      {scene === 'breakthrough' ? <SpiderBoss3FightScene /> : null}
      {scene === 'girlfriend' ? <SpiderGirlfriendScene /> : null}
    </div>
  )
}

export function SpiderVerseShowcase({ onClose, open, renderConfig }: SpiderVerseShowcaseProps) {
  const config = useMemo(() => resolveSpiderVerseRenderConfig(renderConfig), [renderConfig])
  const [scene, setScene] = useState<ShowcaseScene>('portrait')
  const [playing, setPlaying] = useState(true)
  const [cycle, setCycle] = useState(0)
  const [stageEngaged, setStageEngaged] = useState(false)
  const [documentVisible, setDocumentVisible] = useState(true)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const shotRailItemsRef = useRef<HTMLDivElement | null>(null)
  const swipeStartRef = useRef<number | null>(null)

  const moveScene = useCallback((direction: 1 | -1) => {
    setScene((current) => {
      const index = SHOWCASE_SCENES.findIndex((item) => item.id === current)
      return SHOWCASE_SCENES[(index + SHOWCASE_SCENES.length + direction) % SHOWCASE_SCENES.length].id
    })
    setCycle((value) => value + 1)
  }, [])

  const selectScene = useCallback((next: ShowcaseScene) => {
    setScene(next)
    setCycle((value) => value + 1)
  }, [])

  const handleStagePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = ((event.clientX - rect.left) / rect.width - 0.5) * 18
    const y = ((event.clientY - rect.top) / rect.height - 0.5) * 14
    event.currentTarget.style.setProperty('--showcase-parallax-x', `${x.toFixed(1)}px`)
    event.currentTarget.style.setProperty('--showcase-parallax-y', `${y.toFixed(1)}px`)
  }, [])

  const resetStageParallax = useCallback(() => {
    stageRef.current?.style.setProperty('--showcase-parallax-x', '0px')
    stageRef.current?.style.setProperty('--showcase-parallax-y', '0px')
    setStageEngaged(false)
  }, [])

  const handleStagePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    swipeStartRef.current = event.clientX
    setStageEngaged(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }, [])

  const handleStagePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current
    swipeStartRef.current = null
    if (start !== null) {
      const delta = event.clientX - start
      if (Math.abs(delta) >= 54) moveScene(delta < 0 ? 1 : -1)
    }
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }, [moveScene])

  useDialogA11y({
    active: open,
    activeKey: 'spider-verse-showcase',
    onEscape: onClose,
  })

  useEffect(() => {
    if (!open || !playing || stageEngaged || !documentVisible) return
    const timer = window.setInterval(() => {
      setScene((current) => nextScene(current))
      setCycle((value) => value + 1)
    }, SHOWCASE_LOOP_MS)
    return () => window.clearInterval(timer)
  }, [documentVisible, open, playing, stageEngaged])

  useEffect(() => {
    const activeShot = shotRailItemsRef.current?.querySelector<HTMLElement>(`[data-shot-id="${scene}"]`)
    activeShot?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [scene])

  useEffect(() => {
    if (!open) return
    const syncVisibility = () => setDocumentVisible(document.visibilityState === 'visible')
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => document.removeEventListener('visibilitychange', syncVisibility)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('button, a[href], input, textarea, select, summary, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"]')) return
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        moveScene(1)
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        moveScene(-1)
      }
      if (event.key === 'Home') {
        event.preventDefault()
        selectScene(SHOWCASE_SCENES[0].id)
      }
      if (event.key === 'End') {
        event.preventDefault()
        selectScene(SHOWCASE_SCENES.at(-1)?.id ?? 'girlfriend')
      }
      if (event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault()
        setPlaying((value) => !value)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [moveScene, onClose, open, selectScene])

  if (!open) return null

  const activeIndex = SHOWCASE_SCENES.findIndex((item) => item.id === scene)
  const activeScene = SHOWCASE_SCENES[activeIndex]

  return (
    <DialogPortal>
      <div className="spider-verse-showcase-overlay" data-dialog-root role="dialog" aria-modal="true" aria-label="Spider-Verse 展台" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
        <section className="spider-verse-showcase" data-playing={playing} data-stage-engaged={stageEngaged}>
          <header className="spider-verse-showcase-header">
            <div className="spider-verse-showcase-title">
              <span className="spider-verse-showcase-eyebrow">SPIDER-VERSE / 09</span>
              <strong>{activeScene.label}</strong>
              <small>{activeScene.kicker}</small>
            </div>
            <NativeButton className="native-icon-action spider-verse-showcase-close" title="关闭展台" aria-label="关闭展台" onClick={onClose}>
              <X size={18} />
            </NativeButton>
          </header>
          <p className="visually-hidden" aria-live="polite" key={`${scene}-${cycle}`}>
            第 {activeScene.shot} 拍：{activeScene.title}。{playing ? '自动播放中' : '已暂停'}。
          </p>
          <div
            className="spider-verse-showcase-stage"
            data-scene={scene}
            onPointerDown={handleStagePointerDown}
            onPointerEnter={() => setStageEngaged(true)}
            onPointerLeave={resetStageParallax}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={resetStageParallax}
            ref={stageRef}
          >
            <span className="spider-verse-showcase-stage-glow" />
            <span className="spider-verse-showcase-stage-grid" />
            <ShowcaseWebField />
            <ShowcaseArt cycle={cycle} scene={scene} />
            {config.mode === 'vector' ? null : <SpiderVerseCinematicLayer grade={config.grade} key={`${scene}-${cycle}`} seed={cycle} sustained />}
            <div className="spider-verse-showcase-shot-meta" aria-hidden="true">
              <span>SHOT {shotNumber(activeScene.shot)}</span>
              <i />
              <span>{activeScene.camera}</span>
            </div>
            <div className="spider-verse-showcase-hud" aria-hidden="true">
              <div className="spider-verse-showcase-hud-copy">
                <span>{activeScene.signal}</span>
                <strong>{activeScene.title}</strong>
                <small>{activeScene.detail}</small>
              </div>
              <div className="spider-verse-showcase-hud-meter">
                <span>ENERGY</span>
                <i><b style={{ transform: `scaleX(${activeScene.energy / 100})` }} /></i>
                <strong>{activeScene.energy}%</strong>
              </div>
            </div>
            <div className="spider-verse-showcase-index" aria-hidden="true">
              <span>0{activeIndex + 1}</span>
              <i />
              <span>0{SHOWCASE_SCENES.length}</span>
            </div>
            <span className="spider-verse-showcase-corner spider-verse-showcase-corner-a" />
            <span className="spider-verse-showcase-corner spider-verse-showcase-corner-b" />
            <span className="spider-verse-showcase-corner spider-verse-showcase-corner-c" />
            <span className="spider-verse-showcase-corner spider-verse-showcase-corner-d" />
          </div>
          <footer className="spider-verse-showcase-controls">
            <ShowcaseShotRail itemsRef={shotRailItemsRef} onSelect={selectScene} scene={scene} />
            <div className="spider-verse-showcase-progress" role="progressbar" aria-label="Spider-Verse 自动分镜进度" aria-valuemin={1} aria-valuemax={SHOWCASE_SCENES.length} aria-valuenow={activeIndex + 1}>
              <span>REEL / 09</span>
              <i key={`${scene}-${cycle}`} className={playing ? 'is-playing' : 'is-paused'} style={{ '--showcase-loop-duration': `${SHOWCASE_LOOP_MS}ms` } as CSSProperties} />
              <strong>{playing ? 'LIVE' : 'HOLD'}</strong>
            </div>
            <div className="spider-verse-showcase-control-row">
              <NativeButton className="native-icon-action spider-verse-showcase-step" title="上一幕" aria-label="上一幕" onClick={() => moveScene(-1)}>
                <ChevronLeft size={17} />
              </NativeButton>
              <div className="spider-verse-showcase-tabs" role="tablist" aria-label="分镜选择">
                {SHOWCASE_SCENES.map((item, index) => {
                  const Icon = item.icon
                  return (
                    <NativeButton
                      className={item.id === scene ? 'spider-verse-showcase-tab active' : 'spider-verse-showcase-tab'}
                      key={item.id}
                      role="tab"
                      aria-selected={item.id === scene}
                      aria-label={`第 ${index + 1} 幕：${item.title}`}
                      onClick={() => selectScene(item.id)}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>{item.label}</span>
                      <small>0{index + 1}</small>
                    </NativeButton>
                  )
                })}
              </div>
              <NativeButton className="native-icon-action spider-verse-showcase-step" title="下一幕" aria-label="下一幕" onClick={() => moveScene(1)}>
                <ChevronRight size={17} />
              </NativeButton>
              <div className="spider-verse-showcase-actions">
                <NativeButton
                  className="native-icon-action"
                  title={playing ? '暂停自动播放' : '开始自动播放'}
                  aria-label={playing ? '暂停自动播放' : '开始自动播放'}
                  aria-pressed={playing}
                  onClick={() => setPlaying((value) => !value)}
                >
                  {playing ? <CirclePause size={17} /> : <CirclePlay size={17} />}
                </NativeButton>
                <NativeButton
                  className="native-icon-action"
                  title="重新播放当前分镜"
                  aria-label="重新播放当前分镜"
                  onClick={() => setCycle((value) => value + 1)}
                >
                  <RotateCcw size={16} />
                </NativeButton>
              </div>
            </div>
          </footer>
        </section>
      </div>
    </DialogPortal>
  )
}
