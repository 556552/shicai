import type { SpiderVerseGrade } from './spiderVerseRenderConfig'

type SpiderVerseCinematicLayerProps = {
  grade: SpiderVerseGrade
  /** 用于生成稳定且互不冲突的滤镜 id，同屏多层特效不会互相覆盖。 */
  seed: number
  /** 展台等长时间停留的场合改为稳定叠加，避免后期层一闪而过。 */
  sustained?: boolean
}

const GOD_RAYS = [0, 1, 2]
const BOKEH_ORBS = [0, 1, 2, 3, 4, 5]
const FLARE_GHOSTS = [0, 1, 2, 3]

function filterSeed(seed: number) {
  return Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) % 4_096 : 0
}

/**
 * 电影级后期层。矢量分镜之所以显得"手绘"，是因为缺少实拍画面必然带有的
 * 光学痕迹；这一层把景深、体积光、镜头光晕、色差、胶片颗粒与曝光过冲叠回去，
 * 让同一套图形获得接近实拍的质感，且不依赖任何外部素材。
 */
export function SpiderVerseCinematicLayer({ grade, seed, sustained = false }: SpiderVerseCinematicLayerProps) {
  const grainId = `spider-verse-grain-${filterSeed(seed)}`
  const sustain = sustained ? ' spider-verse-cinematic-sustained' : ''
  return (
    <span className={`spider-verse-cinematic spider-verse-cinematic-${grade}${sustain}`} aria-hidden="true">
      <span className="spider-verse-cinematic-dof" />
      <span className="spider-verse-cinematic-godrays">
        {GOD_RAYS.map((ray) => <i key={ray} />)}
      </span>
      <span className="spider-verse-cinematic-bloom" />
      <span className="spider-verse-cinematic-bokeh">
        {BOKEH_ORBS.map((orb) => <i key={orb} />)}
      </span>
      <span className="spider-verse-cinematic-flare">
        <b />
        {FLARE_GHOSTS.map((ghost) => <i key={ghost} />)}
      </span>
      <span className="spider-verse-cinematic-aberration"><i /><i /></span>
      <svg className="spider-verse-cinematic-grain" focusable="false" aria-hidden="true" preserveAspectRatio="none">
        <filter id={grainId} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.86" numOctaves="3" stitchTiles="stitch" result="noise" />
          <feColorMatrix in="noise" type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#${grainId})`} />
      </svg>
      <span className="spider-verse-cinematic-exposure" />
      <span className="spider-verse-cinematic-letterbox"><i /><i /></span>
    </span>
  )
}
