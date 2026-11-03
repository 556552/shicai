import type { CSSProperties } from 'react'
import { resolveShotEntry, shotPackDefaultSequence } from '../../shared/shotArchetypeCatalog.mjs'
import { CinematicShotStage } from './CinematicShotStage'
import { SpiderVerseCinematicLayer } from './SpiderVerseCinematicLayer'
import { SpiderVerseMediaScene } from './SpiderVerseMediaScene'
import { SpiderVerseQuote } from './SpiderVerseQuote'
import { spiderVerseCinematicMedia } from './spiderVerseCinematicMedia'
import {
  createSpiderVerseVenomArcs,
  createSpiderVerseWebBloom,
  type SpiderVerseGeometry,
} from './spiderVerseGeometry'
import {
  DEFAULT_SPIDER_VERSE_RENDER_CONFIG,
  spiderVerseSceneQuote,
  type SpiderVerseRenderConfig,
} from './spiderVerseRenderConfig'
import { registerSpiderVerseScene, spiderVerseSceneDefinition } from './spiderVerseSceneRegistry'
import { spiderVerseScene, spiderVerseSequenceStep } from './spiderVerseSequence'

type SpiderVerseEffectProps = {
  combo: number
  geometry: SpiderVerseGeometry
  id: number
  renderConfig?: SpiderVerseRenderConfig
  sequence?: number
  variant: 'echo' | 'punch' | 'slash' | 'stamp'
}

const SPEED_LINE_ANGLES = [-164, -139, -111, -79, -48, -21, 12, 39, 68, 101, 132, 158]
const WEB_PULSE_DELAYS = [36, 148, 260]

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

export function SpiderSenseMask() {
  return (
    <svg className="spider-verse-mask" viewBox="0 0 600 380" focusable="false" aria-hidden="true">
      <g className="spider-verse-portrait-aura">
        <circle cx="300" cy="151" r="151" />
        <path d="M98 151c52-96 141-143 202-143s150 47 202 143c-52 96-141 143-202 143S150 247 98 151Z" />
        <path d="M126 151c44-68 105-103 174-103s130 35 174 103c-44 68-105 103-174 103s-130-35-174-103Z" />
      </g>
      <g className="spider-verse-portrait-bust">
        <path className="spider-verse-portrait-shoulders" d="M300 260c-57 0-105 21-149 71l-41 49h380l-41-49c-44-50-92-71-149-71Z" />
        <path className="spider-verse-portrait-collar" d="M218 278c23 31 51 48 82 53 31-5 59-22 82-53" />
        <path className="spider-verse-portrait-web" d="M300 266v113M181 319h238M214 288l86 91M386 288l-86 91M247 274l53 105M353 274l-53 105" />
      </g>
      <g className="spider-verse-portrait-scan" aria-hidden="true">
        <path d="M74 152h452" />
        <path d="M300 16v272" />
        <circle cx="300" cy="151" r="116" />
      </g>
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

function SpiderCrawler() {
  return (
    <g className="spider-verse-crawler-shape">
      <ellipse className="spider-verse-crawler-body" cx="0" cy="3" rx="8" ry="13" />
      <circle className="spider-verse-crawler-head" cx="0" cy="-10" r="5" />
      <path className="spider-verse-crawler-legs" d="M-4-4-20-13M4-4 20-13M-7 2-25-1M7 2 25-1M-6 8-21 17M6 8 21 17" />
      <path className="spider-verse-crawler-thread" d="M0 16v12" />
    </g>
  )
}

function WebPulse({ className, delay, path }: { className: string; delay: number; path: string }) {
  return (
    <circle className={className} cx="0" cy="0" r="4">
      <animateMotion begin={`${delay}ms`} dur="640ms" fill="freeze" path={path} />
    </circle>
  )
}

function WebRiderFigure() {
  return (
    <g className="spider-verse-rider-pose">
      <path className="spider-verse-rider-thread" d="M-5-4Q-28-27-51-12" />
      <path className="spider-verse-rider-body" d="M2-5C-5-3-8 4-4 11c4 6 12 5 16 0 4-6 1-13-4-16Z" />
      <circle className="spider-verse-rider-head" cx="8" cy="-11" r="6" />
      <path className="spider-verse-rider-eyes" d="m5-13 3 1m2 1 3 1" />
      <path className="spider-verse-rider-limbs" d="M1-1-12-11-24-6M10 0 22-10 31-7M-2 9-14 21-26 18M9 9l14 10 8-5" />
      <path className="spider-verse-rider-web" d="M-4 1 10 8M0-4 5 13M-4 7 13 2" />
    </g>
  )
}

function WebRider({ className, delay, path }: { className: string; delay: number; path: string }) {
  return (
    <g className={className}>
      <WebRiderFigure />
      <animateMotion
        begin={`${delay}ms`}
        calcMode="spline"
        dur="760ms"
        fill="freeze"
        keyPoints="0;0.72;1"
        keySplines="0.14 0.82 0.18 1;0.2 0.72 0.2 1"
        keyTimes="0;0.62;1"
        path={path}
        rotate="auto"
      />
    </g>
  )
}

function WebRiderFlight({ combo, path }: { combo: number; path: string }) {
  return (
    <g className="spider-verse-rider-flight">
      {combo >= 3 ? (
        <>
          <WebRider className="spider-verse-rider spider-verse-rider-echo spider-verse-rider-echo-red" delay={48} path={path} />
          <WebRider className="spider-verse-rider spider-verse-rider-echo spider-verse-rider-echo-blue" delay={116} path={path} />
        </>
      ) : null}
      <WebRider className="spider-verse-rider spider-verse-rider-main" delay={82} path={path} />
    </g>
  )
}

function SpiderHeroGlyph() {
  return (
    <g className="spider-verse-hero-glyph">
      <path className="spider-verse-hero-shadow" d="M92 335c28 12 78 13 111-1" />
      <path className="spider-verse-hero-blue spider-verse-hero-leg-left" d="M108 210c-7 32-30 70-54 106l-20 25 32 6 42-26 41-70" />
      <path className="spider-verse-hero-blue spider-verse-hero-leg-right" d="M143 211c17 29 39 63 68 94l28 20-23 22-38-15-53-64-18-51" />
      <path className="spider-verse-hero-red spider-verse-hero-torso" d="M102 90c15-13 42-14 57 1 13 25 15 69 2 121-16 17-42 20-63 2-12-45-11-91 4-124Z" />
      <path className="spider-verse-hero-blue spider-verse-hero-arm-left" d="M104 104 65 132 31 112l-12 22 44 34 61-26" />
      <path className="spider-verse-hero-red spider-verse-hero-arm-right" d="m155 103 42 20 31-33 20 18-39 57-67-22" />
      <path className="spider-verse-hero-head" d="M99 61c2-27 19-43 38-43 20 0 36 17 37 43-9 25-20 35-38 35-19 0-31-11-37-35Z" />
      <path className="spider-verse-hero-eye spider-verse-hero-eye-left" d="m105 48 25-11-9 28-17 8Z" />
      <path className="spider-verse-hero-eye spider-verse-hero-eye-right" d="m144 37 25 11 1 25-17-8Z" />
      <path className="spider-verse-hero-web-lines" d="M137 20v72M104 48l65 24M105 73l61-28M117 31l37 52M154 31l-36 53M101 142l61 48M133 94v121M104 118l59 31M96 169l71-2" />
      <path className="spider-verse-hero-suit-grid" d="M101 115h64M96 142h71M96 169h71M107 195h49M86 239l55-30M184 239l-55-30M64 286l60-59M204 286l-60-59" />
      <path className="spider-verse-hero-suit-glint" d="M76 130 31 112m168 11 31-33M56 316l31-18m112 18-31-18" />
      <g className="spider-verse-hero-emblem">
        <ellipse cx="134" cy="132" rx="8" ry="18" />
        <ellipse cx="134" cy="163" rx="12" ry="24" />
        <path d="m128 131-27-17m27 29-34-5m35 17-29 20m40-44 27-17m-27 29 34-5m-35 17 29 20" />
      </g>
      <g className="spider-verse-hero-shooter">
        <circle cx="229" cy="108" r="7" />
        <path d="M229 108c24-31 46-44 72-43 11 1 18-5 25-15" pathLength="1" />
        <path d="M229 108c29-10 58-7 81 8 9 6 17 5 26 0" pathLength="1" />
        <path className="spider-verse-hero-web-spray" d="M229 108c34-4 58 7 80 30 12 13 24 17 35 14" pathLength="1" />
        <circle className="spider-verse-hero-web-pellet" cx="324" cy="46" r="4" />
      </g>
      <g className="spider-verse-hero-web-volley" aria-hidden="true">
        <path d="M229 108c43-25 85-29 121-12 23 11 42 10 60-2" pathLength="1" />
        <path d="M229 108c49 2 91 19 121 51 15 16 29 22 45 20" pathLength="1" />
        <path d="M229 108c38 25 61 58 68 98 4 22 14 35 30 43" pathLength="1" />
        <circle cx="351" cy="91" r="3.5" />
        <circle cx="372" cy="161" r="3" />
        <circle cx="299" cy="206" r="2.5" />
      </g>
      <path className="spider-verse-hero-wrist-web" d="M20 134c-13 19-17 37-10 52" pathLength="1" />
      <path className="spider-verse-hero-motion-line" d="M45 286c-19 15-28 29-34 46M61 297c-18 20-25 37-27 53" pathLength="1" />
    </g>
  )
}

export function SpiderHeroFullBody() {
  return (
    <svg className="spider-verse-hero-body" viewBox="-32 -18 432 410" focusable="false" aria-hidden="true">
      <g className="spider-verse-hero-afterimage spider-verse-hero-afterimage-red">
        <path d="M104 97c24-23 61-22 77 2 13 27 12 69-2 115-12 25-41 31-66 16-18-42-20-91-9-133Z" />
        <path d="M107 215 49 333m91-118 85 115M104 112 27 145m116-32 88-20" />
      </g>
      <g className="spider-verse-hero-afterimage spider-verse-hero-afterimage-blue">
        <path d="M104 97c24-23 61-22 77 2 13 27 12 69-2 115-12 25-41 31-66 16-18-42-20-91-9-133Z" />
        <path d="M107 215 49 333m91-118 85 115M104 112 27 145m116-32 88-20" />
      </g>
      <SpiderHeroGlyph />
      <g className="spider-verse-hero-web-fan">
        <path d="M22 128C-3 93-12 61-5 28" pathLength="1" />
        <path d="M22 128C-24 112-48 91-61 62" pathLength="1" />
        <path d="M231 108C273 78 309 68 351 78" pathLength="1" />
        <path d="M231 108C286 106 326 122 359 153" pathLength="1" />
        <path d="M231 108C277 133 304 163 315 202" pathLength="1" />
      </g>
      <g className="spider-verse-hero-web-beads">
        <circle cx="0" cy="0" r="4"><animateMotion begin="220ms" dur="680ms" fill="freeze" path="M 22 128 C -3 93 -12 61 -5 28" /></circle>
        <circle cx="0" cy="0" r="3"><animateMotion begin="260ms" dur="620ms" fill="freeze" path="M 231 108 C 273 78 309 68 351 78" /></circle>
        <circle cx="0" cy="0" r="3.5"><animateMotion begin="300ms" dur="650ms" fill="freeze" path="M 231 108 C 286 106 326 122 359 153" /></circle>
      </g>
      <path className="spider-verse-hero-swing-arc" d="M-25 354C60 399 169 402 265 354" pathLength="1" />
    </svg>
  )
}

export function SpiderVenomFightScene({ climax = false }: { climax?: boolean } = {}) {
  return (
    <svg className={climax ? 'spider-verse-fight-scene spider-verse-fight-scene-climax' : 'spider-verse-fight-scene'} viewBox="0 0 900 520" focusable="false" aria-hidden="true">
      <g className="spider-verse-fight-city">
        <path className="spider-verse-fight-cityline" d="M61 405V264h38v-44h42v79h33v-119h49v89h38v-59h56v195M831 405V247h-42v-53h-47v89h-34v-122h-56v76h-39v-42h-54v210" />
        <path className="spider-verse-fight-neon" d="M82 374h223M596 373h220M115 342h117M673 342h93" />
        <path className="spider-verse-fight-rain" d="M119 110 74 182m113-96-45 72m169-99-44 72m422-36-44 72m112-99-45 72m141-95-45 72" />
      </g>
      <path className="spider-verse-fight-panel-chroma" d="M42 52 820 24l42 440-794 30Z" />
      <path className="spider-verse-fight-panel" d="M55 43 830 34l24 432-800 13Z" />
      <path className="spider-verse-fight-panel-cut" d="M85 70 808 63M76 432l735-11" />
      <g className="spider-verse-fight-hero-echo spider-verse-fight-hero-echo-red"><g transform="translate(80 91) scale(.76)"><SpiderHeroGlyph /></g></g>
      <g className="spider-verse-fight-hero-echo spider-verse-fight-hero-echo-blue"><g transform="translate(104 72) scale(.76)"><SpiderHeroGlyph /></g></g>
      <g className="spider-verse-fight-hero" transform="translate(92 82) scale(.76)">
        <g className="spider-verse-fight-hero-art"><SpiderHeroGlyph /></g>
      </g>
      <g className="spider-verse-venom-fighter" transform="translate(572 66)">
        <g className="spider-verse-venom-art">
          <path className="spider-verse-venom-body" d="M122 32c-53 4-82 47-78 105l-27 97 53 71 60 18 65-22 47-77-26-90c-3-58-35-105-94-102Z" />
          <path className="spider-verse-venom-head" d="M47 103c-2-58 24-92 76-94 56-2 86 35 79 95-20 36-42 51-78 50-35 0-58-16-77-51Z" />
          <path className="spider-verse-venom-eye" d="M58 72c29-27 55-31 82-18-12 31-33 50-67 56Z" />
          <path className="spider-verse-venom-eye" d="m157 54c29-13 56-8 83 18l-15 37c-35-6-56-24-68-55Z" />
          <path className="spider-verse-venom-mouth" d="M61 116c39 23 81 26 126 0-8 37-31 54-64 55-32-1-53-19-62-55Z" />
          <path className="spider-verse-venom-tongue" d="M119 164c-4 37 12 57 2 84-8 20-27 31-42 35" />
          <path className="spider-verse-venom-claw" d="M51 181 2 148l-16 18 48 52M197 182l57-39 15 21-52 52M72 286l-40 76 28 12 49-66M170 286l46 73-28 14-54-65" />
          <path className="spider-verse-venom-white" d="M97 194c15 14 28 19 43 0M87 217c26 19 48 24 72 0M77 242c34 22 62 27 92 0" />
          <path className="spider-verse-venom-tendril" d="M46 245c-47 21-69 9-81-21M220 250c47 21 70 7 82-24M61 279c-32 42-57 47-83 35M207 282c34 39 59 42 86 26" />
          <path className="spider-verse-venom-lash" d="M35 205c-71 3-95-32-116-73M239 208c52-3 66-31 79-67M56 293c-57 51-73 89-60 121M214 293c58 49 75 84 62 117" />
        </g>
      </g>
      <g className="spider-verse-venom-symbiote-surge" aria-hidden="true">
        <path d="M570 165c-55-42-86-29-114 8-21 29-49 33-80 10" pathLength="1" />
        <path d="M616 303c-42 37-73 40-103 20-31-21-52-12-76 16" pathLength="1" />
        <path d="M815 184c29-28 57-27 79-7 18 17 35 15 50-4" pathLength="1" />
        <path d="M802 342c28 27 52 29 75 13 16-11 31-9 43 7" pathLength="1" />
      </g>
      <g className="spider-verse-fight-web-clash">
        <path className="spider-verse-fight-web spider-verse-fight-web-hero" d="M280 170C365 132 400 181 466 214s77-1 142-50" pathLength="1" />
        <path className="spider-verse-fight-web spider-verse-fight-web-venom" d="M278 235c92 24 123-23 186-21s96 46 143 26" pathLength="1" />
        <path className="spider-verse-fight-web-knot" d="M414 176 443 205 423 236 390 212Z" />
      </g>
      <g className="spider-verse-fight-web-cage">
        <ellipse cx="700" cy="221" rx="135" ry="177" pathLength="1" />
        <path d="M700 45v352M565 221h270M603 102l194 238M797 102 603 340" pathLength="1" />
        <path d="M700 83c73 0 121 56 121 138s-48 138-121 138-121-56-121-138S627 83 700 83Z" pathLength="1" />
      </g>
      <g className="spider-verse-fight-slash-trails">
        <path d="M256 312c85-50 141-55 207-25" pathLength="1" />
        <path d="M640 133c-71 33-111 80-124 141" pathLength="1" />
        <path d="M287 344c70-27 112-29 157-12" pathLength="1" />
      </g>
      <g className="spider-verse-fight-impact">
        <path d="m413 174 12-32 10 31 31-14-19 29 32 10-34 9 15 32-29-19-12 34-10-32-32 15 20-30-31-11 33-8-15-32 29 18Z" />
        <circle cx="422" cy="207" r="18" />
        <path className="spider-verse-fight-impact-shard" d="m361 195-39-18 28 34-46 12 49 5-23 42 37-33" />
        <path className="spider-verse-fight-impact-shard" d="m481 206 43-15-33 29 42 24-49-10 3 46-22-42" />
      </g>
      <g className="spider-verse-fight-sparks" aria-hidden="true">
        <circle cx="398" cy="153" r="4" />
        <circle cx="458" cy="255" r="3" />
        <circle cx="536" cy="177" r="2.5" />
        <path d="m385 145 9-16m-1 31 16 5m43 75 12 13m-1-26 17-4m56-73 12-13m-2 28 16 4" />
      </g>
      {climax ? (
        <>
          <g className="spider-verse-boss-storm" aria-hidden="true">
            <path d="M604 86c-88-76-171-69-229 7M824 112c55-48 105-49 148-9M607 354c-91 73-172 68-231 2M814 349c61 49 109 46 146 3" pathLength="1" />
            <path d="M680 40c-30 43-28 81 6 114m76-105c-34 47-31 87 8 119M663 310c-38 45-40 86-5 126m92-123c40 42 45 82 13 122" pathLength="1" />
          </g>
          <g className="spider-verse-boss-web-shield" aria-hidden="true">
            <ellipse cx="451" cy="218" rx="94" ry="122" pathLength="1" />
            <path d="M451 96v244M357 218h188M386 132l130 172M516 132 386 304M372 172c45-27 113-27 158 0M372 264c45 27 113 27 158 0" pathLength="1" />
          </g>
          <g className="spider-verse-boss-shockwave" aria-hidden="true">
            <ellipse cx="451" cy="218" rx="124" ry="78" />
            <ellipse cx="451" cy="218" rx="176" ry="112" />
            <path d="m451 69 18 93 76-57-46 84 103 1-99 30 72 70-91-47-15 104-18-99-76 75 43-91-103 16 98-42-79-55 96 31Z" />
          </g>
          <g className="spider-verse-boss-debris" aria-hidden="true">
            <path d="m314 135-28-33 46 11Zm-25 149-45 20 31-42Zm206-169 39-34-8 49Zm89 150 48 25-51 9Zm-151 93-24 47-17-51Z" />
            <circle cx="338" cy="91" r="5" />
            <circle cx="573" cy="113" r="4" />
            <circle cx="302" cy="342" r="3.5" />
            <circle cx="565" cy="350" r="5.5" />
          </g>
          <g className="spider-verse-boss-strike" aria-hidden="true">
            <path d="M211 287C289 207 351 181 433 203" pathLength="1" />
            <path d="M688 146C604 183 553 205 474 213" pathLength="1" />
            <circle cx="451" cy="216" r="29" />
            <path d="m451 181 10 22 24-8-16 21 19 17-27-6-8 26-8-25-27 8 18-20-16-20 24 7Z" />
          </g>
        </>
      ) : null}
      <path className="spider-verse-fight-ground-crack" d="M211 418 295 397l40 18 69-12 43 16 72-23 67 22 70-18 68 15" pathLength="1" />
    </svg>
  )
}

/** 雨巷倒悬双人中近景：单丝悬停、面罩掀起、面孔对位，不再用爱心手势。 */
export function SpiderUpsideDownKissScene() {
  return (
    <svg className="spider-verse-kiss-scene" viewBox="0 0 900 560" focusable="false" aria-hidden="true">
      <g className="spider-verse-kiss-backdrop">
        <path className="spider-verse-kiss-alley-left" d="M0 0l172 24v536H0Z" />
        <path className="spider-verse-kiss-alley-right" d="M900 0l-164 28v532H900Z" />
        <path className="spider-verse-kiss-moon" d="M118 96c0-38 30-68 68-68 18 0 34 7 46 18-8-3-16-4-25-4-38 0-68 30-68 68 0 16 6 31 15 43-22-12-36-34-36-57Z" />
        <path className="spider-verse-kiss-city" d="M188 478V412h28v-28h22v52h18V368h32v46h24v-32h28v96M712 478V404h-26v-36h-24v54h-18V356h-34v52h-22v-28h-26v100" />
        <path className="spider-verse-kiss-city-lights" d="M196 438h22m28-18h20m18 32h24m368-16h-22m-26-20h-18m-20 36h-22" />
        <path className="spider-verse-kiss-rain" d="m214 48-18 42m48-56-18 42m72-50-18 42m88-46-18 42m120-40-18 42m86-52-18 42m94-44-18 42m78-50-18 42m-420 80-16 38m62-48-16 38m90-42-16 38m140-36-16 38m110-44-16 38m96-40-16 38" />
        <ellipse className="spider-verse-kiss-street" cx="452" cy="526" rx="268" ry="18" />
        <path className="spider-verse-kiss-reflection" d="M248 518c42 14 86 20 204 20 118 0 162-6 204-20M320 508c28 8 62 12 132 12s104-4 132-12" />
      </g>
      <g className="spider-verse-kiss-web">
        <path className="spider-verse-kiss-web-line" d="M452 0C448 52 458 86 444 128c-8 24-10 40-4 62" pathLength="1" />
        <path className="spider-verse-kiss-web-fan" d="M444 118C392 98 344 104 298 132M444 118c52-24 104-16 154 18M444 118c16-38 14-62 6-88" pathLength="1" />
        <circle className="spider-verse-kiss-web-knot" cx="444" cy="188" r="8" />
        <path className="spider-verse-kiss-heart-web" d="M360 318a92 56 0 1 0 184 0 92 56 0 1 0-184 0" pathLength="1" />
        <path className="spider-verse-kiss-heart-web-inner" d="M392 318a60 36 0 1 0 120 0 60 36 0 1 0-120 0" pathLength="1" />
      </g>
      <g className="spider-verse-kiss-spider">
        <path className="spider-verse-kiss-spider-leg spider-verse-kiss-spider-leg-left" d="M430 188 396 128 414 86 440 102" />
        <path className="spider-verse-kiss-spider-leg spider-verse-kiss-spider-leg-right" d="M458 188 494 126 478 86 452 102" />
        <path className="spider-verse-kiss-spider-web-grip" d="M414 86c10-12 26-12 38 0m0 0c12-12 28-12 38 0" />
        <path className="spider-verse-kiss-spider-body" d="M408 186c16-16 58-16 76 0l16 78c-22 22-74 24-96 0Z" />
        <path className="spider-verse-kiss-spider-chest-web" d="M446 190v72m-32-50h64m-58 24h52m-44 22 18-18m28 18-18-18" />
        <path className="spider-verse-kiss-spider-arm spider-verse-kiss-spider-arm-left" d="M416 198c-28 28-36 62-22 92l18 16" />
        <path className="spider-verse-kiss-spider-arm spider-verse-kiss-spider-arm-right" d="M478 196c22 18 28 42 18 72l-16 18" />
        <path className="spider-verse-kiss-spider-hand" d="M410 304c-6 8-4 16 4 20m68-22c8 8 8 16 1 22" />
        <path className="spider-verse-kiss-spider-neck" d="M428 268v16c10 10 24 10 36 0v-16" />
        <path className="spider-verse-kiss-spider-head" d="M412 284c4-32 20-46 36-46 18 0 32 16 36 46-8 30-22 44-36 44-15 0-28-14-36-44Z" />
        <path className="spider-verse-kiss-spider-eye spider-verse-kiss-spider-eye-left" d="m420 276 20-10-6 22-15 6Z" />
        <path className="spider-verse-kiss-spider-eye spider-verse-kiss-spider-eye-right" d="m454 266 20 10 0 20-15-7Z" />
        <path className="spider-verse-kiss-spider-mask-seam" d="M448 242v82m-26-44 52 18m-50 20 48-24" />
        <path className="spider-verse-kiss-spider-mask-lift" d="M418 304c18 12 40 14 62 0" />
      </g>
      <g className="spider-verse-kiss-partner">
        <g transform="translate(-6 -24)">
          <path className="spider-verse-kiss-partner-hair" d="M404 352c-8-32 10-58 40-62 34-4 58 18 60 52 2 24-8 44-28 58l-18-16-28 12c-16-8-24-26-26-44Z" />
          <path className="spider-verse-kiss-partner-hair-lock" d="M410 360c-18 8-30 24-34 48m124-38c16 6 26 22 28 44" />
          <path className="spider-verse-kiss-partner-face" d="M424 350c6-24 20-36 38-36 22 0 36 16 38 42-8 30-22 44-38 44-16 0-30-14-38-50Z" />
          <path className="spider-verse-kiss-partner-brow" d="m434 346 16-4m22 2 14 4" />
          <path className="spider-verse-kiss-partner-eye" d="m438 354 8 2m26 0 8-2" />
          <path className="spider-verse-kiss-partner-lip" d="M452 376c6-4 12-4 18 0-6 5-12 5-18 0Z" />
          <path className="spider-verse-kiss-partner-neck" d="M448 396v22c10 10 22 10 32 0v-22" />
          <path className="spider-verse-kiss-partner-shoulder" d="M448 414c-38 6-60 20-76 50l-14 28h164l-16-28c-16-26-32-44-56-50Z" />
          <path className="spider-verse-kiss-partner-arm" d="M400 438c-18-8-32 0-46 16l-10 14m108-28c-8-14-12-26-10-40" />
          <path className="spider-verse-kiss-partner-hand" d="M500 404c-6-12-4-22 4-32" />
        </g>
      </g>
      <g className="spider-verse-kiss-rim" aria-hidden="true">
        <path className="spider-verse-kiss-rim-spider" d="M408 198c-10 30-8 62 6 92" />
        <path className="spider-verse-kiss-rim-partner" d="M486 328c16 8 26 22 28 44" />
      </g>
      <g className="spider-verse-kiss-contact">
        <ellipse className="spider-verse-kiss-contact-ring" cx="450" cy="318" rx="64" ry="40" pathLength="1" />
        <path className="spider-verse-kiss-contact-spark" d="m450 308 6 10-6 10-6-10Z" />
        <circle className="spider-verse-kiss-contact-core" cx="450" cy="318" r="6" />
        <path className="spider-verse-kiss-mask-edge" d="M426 292c14 10 28 14 42 12" />
      </g>
      <path className="spider-verse-kiss-ground" d="M200 512h500" />
    </svg>
  )
}

export function SpiderWebRestScene() {
  return (
    <svg className="spider-verse-rest-scene" viewBox="0 0 1000 620" focusable="false" aria-hidden="true">
      <path className="spider-verse-rest-panel-chroma" d="M34 76 962 38l11 513-924 34Z" />
      <path className="spider-verse-rest-panel" d="M49 62 949 54l-3 512-890 2Z" />
      <g className="spider-verse-rest-backdrop">
        <path className="spider-verse-rest-moon" d="M793 91c0-45 36-81 81-81 23 0 44 10 59 26-11-5-23-8-36-8-45 0-81 36-81 81 0 22 9 42 23 57-27-13-46-42-46-75Z" />
        <path className="spider-verse-rest-city" d="M30 534V424h53v-55h45v89h35V327h61v86h46v-61h55v182M970 534V402h-49v-62h-55v94h-38V309h-64v87h-43v-49h-58v187" />
        <path className="spider-verse-rest-city-lights" d="M50 470h52m40-37h45m35 55h47m503-32h52m39-43h49m28 70h43" />
        <g className="spider-verse-rest-stars">
          <circle cx="118" cy="114" r="3" />
          <circle cx="194" cy="72" r="2" />
          <circle cx="286" cy="122" r="3.5" />
          <circle cx="388" cy="66" r="2.5" />
          <circle cx="491" cy="112" r="2" />
          <circle cx="606" cy="70" r="3" />
          <circle cx="696" cy="128" r="2.5" />
          <circle cx="905" cy="190" r="2" />
        </g>
        <g className="spider-verse-rest-clouds">
          <path d="M88 175c55-25 111-24 168 3M672 207c70-30 139-28 207 4" />
          <path d="M147 211c39-15 78-14 117 2M733 168c39-17 81-15 126 4" />
        </g>
      </g>
      <g className="spider-verse-rest-web">
        <g className="spider-verse-rest-web-anchors">
          <circle cx="51" cy="224" r="9" />
          <circle cx="949" cy="216" r="9" />
          <path d="M51 224 0 183m51 41L0 252m949-36 51-47m-51 47 51 34" />
        </g>
        <path className="spider-verse-rest-web-rim" d="M51 224Q500 635 949 216M51 224Q500 493 949 216" pathLength="1" />
        <path className="spider-verse-rest-web-spokes" d="M51 224Q264 424 500 505M949 216Q731 416 500 505M164 227Q322 442 500 505M836 223Q674 442 500 505M283 245Q386 461 500 505M717 241Q616 461 500 505M500 202V505" pathLength="1" />
        <path className="spider-verse-rest-web-rings" d="M111 258Q500 604 889 252M184 301Q500 579 816 295M267 346Q500 551 733 340M354 393Q500 526 646 390" pathLength="1" />
        <g className="spider-verse-rest-web-nodes">
          <circle cx="111" cy="258" r="4" />
          <circle cx="184" cy="301" r="3" />
          <circle cx="267" cy="346" r="4" />
          <circle cx="354" cy="393" r="3" />
          <circle cx="646" cy="390" r="3" />
          <circle cx="733" cy="340" r="4" />
          <circle cx="816" cy="295" r="3" />
          <circle cx="889" cy="252" r="4" />
        </g>
      </g>
      <g className="spider-verse-rest-couple">
        <g className="spider-verse-rest-partner">
          <path className="spider-verse-rest-partner-hair" d="M282 300c3-32 24-51 54-49 36 2 54 27 48 62-4 26-22 43-49 50l-28-12-22 7c-16-16-18-37-3-58Z" />
          <path className="spider-verse-rest-partner-hair-flow" d="M289 335c-34 12-52 33-58 63m145-78c31 15 46 38 47 68" />
          <path className="spider-verse-rest-partner-face" d="M298 295c8-23 22-34 40-33 21 1 35 17 36 42-7 29-22 42-40 41-18-1-31-17-36-50Z" />
          <path className="spider-verse-rest-partner-eye" d="m308 299 10 1m25 2 10-1" />
          <path className="spider-verse-rest-partner-smile" d="M324 320c8 5 16 5 24 0" />
          <path className="spider-verse-rest-partner-body" d="M369 317c58-9 116 2 176 37l-24 73-169-46c-27-8-36-49 17-64Z" />
          <path className="spider-verse-rest-partner-jacket" d="M389 318c23 31 45 60 66 88m-71-53 149 38m-87-58 37 78" />
          <path className="spider-verse-rest-partner-arm" d="M392 337c42 2 70 14 96 39l19 1M371 352c-31 23-49 48-54 76" />
          <path className="spider-verse-rest-partner-leg" d="M521 386c69 0 123-9 185-35l111-15M513 408c74 20 127 27 197 22l104 24" />
          <path className="spider-verse-rest-partner-shoe" d="m804 325 45 4-28 18m-15 100 44 18-37 4" />
        </g>
        <g className="spider-verse-rest-spider">
          <path className="spider-verse-rest-spider-head" d="M281 393c4-30 21-46 42-45 22 1 38 20 38 49-8 29-23 42-42 41-19-1-32-16-38-45Z" />
          <path className="spider-verse-rest-spider-eye" d="m289 386 24-11-8 27-16 7Zm42-10 22 14-2 23-17-10Z" />
          <path className="spider-verse-rest-spider-mask-web" d="M322 351v84m-32-53 63 26m-61 9 57-29m-45-25 35 60" />
          <path className="spider-verse-rest-spider-body" d="M359 384c59-10 121 3 181 39l-28 78-169-48c-28-8-38-52 16-69Z" />
          <path className="spider-verse-rest-spider-suit" d="M386 384c19 34 39 66 61 95m-75-58 154 41m-91-61 35 87M351 448l76-52m28 87 55-63" />
          <g className="spider-verse-rest-spider-emblem">
            <ellipse cx="440" cy="432" rx="7" ry="12" />
            <ellipse cx="445" cy="451" rx="10" ry="15" />
            <path d="m434 430-19-12m20 22-24-2m27 13-19 16m29-35 20-11m-19 21 24-1m-25 12 19 17" />
          </g>
          <path className="spider-verse-rest-spider-arm" d="M385 402c41-4 73-1 105-24l17-1M359 420c-34 25-52 52-55 83" />
          <path className="spider-verse-rest-spider-leg" d="M515 458c72-2 128-14 192-44l108-21M508 484c72 22 129 31 198 24l104 23" />
          <path className="spider-verse-rest-spider-boot" d="m802 382 45 3-29 19m-17 120 43 18-37 3" />
        </g>
        <g className="spider-verse-rest-joined-hands">
          <path d="M488 376c7-9 15-9 21 1 7-10 16-9 22 1" />
          <circle cx="509" cy="378" r="8" />
        </g>
      </g>
      <g className="spider-verse-rest-heart-constellation" aria-hidden="true">
        <path d="M485 167c-24-33-63-19-59 10 4 24 31 38 59 61 28-23 56-37 59-61 4-29-35-43-59-10Z" pathLength="1" />
        <circle cx="426" cy="177" r="3" />
        <circle cx="485" cy="238" r="3.5" />
        <circle cx="544" cy="177" r="3" />
      </g>
      <g className="spider-verse-rest-breeze" aria-hidden="true">
        <path d="M151 400c42-22 86-25 131-9M713 370c47-18 91-15 132 10" pathLength="1" />
        <path d="M184 446c37-15 75-14 113 4M699 430c39-16 78-13 117 8" pathLength="1" />
      </g>
    </svg>
  )
}

/** A dedicated ninth-layer breakthrough: the third suit collides with the boss at full scale. */
export function SpiderBoss3FightScene() {
  return (
    <svg className="spider-verse-boss3-scene" viewBox="0 0 1100 680" focusable="false" aria-hidden="true">
      <path className="spider-verse-boss3-panel-chroma" d="M47 76 1054 42l18 550-1005 40Z" />
      <path className="spider-verse-boss3-panel" d="M64 66 1034 56l18 538-970 13Z" />
      <g className="spider-verse-boss3-backdrop">
        <path className="spider-verse-boss3-portal" d="M548 93c-117 44-181 151-146 253 35 102 159 157 274 112 115-44 170-158 129-256-41-98-140-153-257-109Z" pathLength="1" />
        <path className="spider-verse-boss3-city" d="M66 555V417h58v-63h53v96h42V309h67v89h49v-65h74v222M1034 555V398h-61v-74h-56v102h-43V287h-76v111h-57v-54h-68v211" />
        <path className="spider-verse-boss3-city-lights" d="M86 490h245m-203-41h123m634 46h-247m185-44h-121" />
        <path className="spider-verse-boss3-rain" d="m127 126-43 78m134-104-44 80m171-105-43 78m615-40-45 80m139-107-44 80m123-106-45 82" />
      </g>
      <g className="spider-verse-boss3-hero-echo" transform="translate(139 168) scale(1.08) rotate(-13)">
        <SpiderHeroGlyph />
      </g>
      <g className="spider-verse-boss3-hero" transform="translate(168 150) scale(1.18) rotate(-10)">
        <SpiderHeroGlyph />
      </g>
      <g className="spider-verse-boss3-hero-web" aria-hidden="true">
        <path d="M392 245C458 176 522 158 585 198s105 43 158-12" pathLength="1" />
        <path d="M402 285c68-24 116-4 159 37s92 55 156 23" pathLength="1" />
        <circle cx="585" cy="198" r="8" />
      </g>
      <g className="spider-verse-boss3-boss" transform="translate(744 126)">
        <path className="spider-verse-boss3-boss-body" d="M125 19C51 29 17 91 31 170l-25 118 78 89 76 24 82-39 46-102-25-117C255 67 210 16 125 19Z" />
        <path className="spider-verse-boss3-boss-head" d="M30 119C23 45 65 6 125 7c66 1 104 44 92 113-22 45-51 67-94 66-44-1-73-23-93-67Z" />
        <path className="spider-verse-boss3-boss-eye" d="M44 84c34-32 65-37 101-18-15 39-42 62-86 68Z" />
        <path className="spider-verse-boss3-boss-eye" d="m167 66c34-20 68-13 101 18l-15 49c-44-6-71-28-86-67Z" />
        <path className="spider-verse-boss3-boss-mouth" d="M43 143c47 31 99 34 158 0-9 51-39 73-80 73-39 0-68-23-78-73Z" />
        <path className="spider-verse-boss3-boss-tongue" d="M119 213c-4 48 18 72 4 108-11 27-36 39-56 43" />
        <path className="spider-verse-boss3-boss-claw" d="M44 230-36 180l-22 27 72 74M214 230l86-58 20 32-75 76M73 375l-46 97 35 17 62-87M182 375l55 97-37 18-62-85" />
        <path className="spider-verse-boss3-boss-tendril" d="M35 312c-72 37-108 22-142-20M233 308c76 31 111 9 131-35M55 367c-55 67-92 78-131 56M216 365c58 64 96 72 135 43" pathLength="1" />
        <path className="spider-verse-boss3-boss-rib" d="M85 256c24 27 57 35 87 0M74 287c33 33 70 42 106 0M65 322c43 35 82 45 121 0" />
      </g>
      <g className="spider-verse-boss3-collision" aria-hidden="true">
        <path className="spider-verse-boss3-strike spider-verse-boss3-strike-a" d="M410 329c69-75 125-107 192-104" pathLength="1" />
        <path className="spider-verse-boss3-strike spider-verse-boss3-strike-b" d="M732 244c-63 25-100 59-126 111" pathLength="1" />
        <ellipse className="spider-verse-boss3-shockwave" cx="607" cy="324" rx="174" ry="108" />
        <ellipse className="spider-verse-boss3-shockwave spider-verse-boss3-shockwave-inner" cx="607" cy="324" rx="91" ry="55" />
        <path className="spider-verse-boss3-impact" d="m607 232 23 62 64-20-42 51 58 38-70-10-8 72-28-66-64 24 45-53-59-37 71 10Z" />
        <circle className="spider-verse-boss3-impact-core" cx="607" cy="324" r="13" />
      </g>
      <g className="spider-verse-boss3-debris" aria-hidden="true">
        <path d="m478 175-28-39 50 17Zm77 274-52 17 37-41Zm195-292 47-37-17 52Zm71 203 53 16-51 16Zm-172 97-18 57-27-54Z" />
        <circle cx="465" cy="126" r="5" />
        <circle cx="796" cy="151" r="4" />
        <circle cx="497" cy="493" r="4" />
        <circle cx="818" cy="418" r="6" />
      </g>
      <path className="spider-verse-boss3-ground" d="M157 559 287 530l89 22 102-29 105 33 92-30 112 32 91-25 107 26" pathLength="1" />
    </svg>
  )
}

/** The coda beat: Spider-Man 3 and his partner share a suspended web-rooftop moment. */
export function SpiderGirlfriendScene() {
  return (
    <svg className="spider-verse-girlfriend-scene" viewBox="0 0 1100 680" focusable="false" aria-hidden="true">
      <path className="spider-verse-girlfriend-panel-chroma" d="M42 72 1053 52l20 541-1008 37Z" />
      <path className="spider-verse-girlfriend-panel" d="M58 62 1036 63l18 530-980 5Z" />
      <g className="spider-verse-girlfriend-backdrop">
        <path className="spider-verse-girlfriend-moon" d="M168 133c0-47 38-85 85-85 25 0 47 11 63 29-12-5-25-8-39-8-47 0-85 38-85 85 0 22 8 43 22 59-28-15-46-45-46-80Z" />
        <path className="spider-verse-girlfriend-skyline" d="M54 555V445h56v-52h47v80h45V326h66v95h47v-72h74v206M1046 555V423h-57v-69h-52v88h-44V307h-71v112h-55v-58h-73v194" />
        <path className="spider-verse-girlfriend-lights" d="M73 492h256m-198-39h115m658 43h-264m200-43h-123" />
        <g className="spider-verse-girlfriend-fireflies">
          <circle cx="280" cy="146" r="4" /><circle cx="352" cy="92" r="2.5" /><circle cx="761" cy="118" r="3" /><circle cx="861" cy="177" r="2.5" /><circle cx="935" cy="101" r="3.5" />
        </g>
      </g>
      <g className="spider-verse-girlfriend-web" aria-hidden="true">
        <path className="spider-verse-girlfriend-web-line" d="M140 130Q552 606 967 132" pathLength="1" />
        <path className="spider-verse-girlfriend-web-line spider-verse-girlfriend-web-line-secondary" d="M140 130Q552 516 967 132" pathLength="1" />
        <path className="spider-verse-girlfriend-web-spokes" d="M140 130Q325 313 552 469M967 132Q776 312 552 469M275 173Q405 349 552 469M831 172Q698 348 552 469M552 158V469" pathLength="1" />
        <path className="spider-verse-girlfriend-web-ring" d="M243 229Q552 510 861 224M337 295Q552 485 769 292M426 354Q552 458 678 352" pathLength="1" />
        <circle className="spider-verse-girlfriend-web-knot" cx="552" cy="469" r="10" />
      </g>
      <g className="spider-verse-girlfriend-couple">
        <g className="spider-verse-girlfriend-partner">
          <path className="spider-verse-girlfriend-partner-hair" d="M479 336c2-36 28-59 65-57 41 2 62 31 55 70-5 29-26 49-58 57l-30-13-25 9c-18-18-22-43-7-66Z" />
          <path className="spider-verse-girlfriend-partner-hair-flow" d="M486 378c-33 16-54 41-59 75m150-84c35 13 57 38 61 73" />
          <path className="spider-verse-girlfriend-partner-face" d="M494 333c8-27 25-41 46-40 25 1 42 20 42 49-8 34-26 50-47 49-21-1-36-20-41-58Z" />
          <path className="spider-verse-girlfriend-partner-eye" d="m507 338 12 1m29 1 12-1" />
          <path className="spider-verse-girlfriend-partner-smile" d="M526 362c9 6 18 6 27 0" />
          <path className="spider-verse-girlfriend-partner-body" d="M560 378c54 5 99 30 136 76l-53 65-158-69c-26-12-24-57 75-72Z" />
          <path className="spider-verse-girlfriend-partner-jacket" d="M579 382c14 37 28 69 46 100m-67-84 136 59m-91-72 26 89" />
          <path className="spider-verse-girlfriend-partner-arm" d="M572 401c-20 20-36 42-46 67l-48 20m87-76c43 10 71 29 95 61l22 3" />
          <path className="spider-verse-girlfriend-partner-hand" d="M485 488c-8-15-7-28 4-39" />
        </g>
        <g className="spider-verse-girlfriend-spider">
          <path className="spider-verse-girlfriend-spider-leg" d="M531 427c-48 41-73 78-75 116m94-108c-2 51 10 89 37 118" />
          <path className="spider-verse-girlfriend-spider-body" d="M523 348c24-23 68-21 89 5l19 104c-31 28-86 28-113 0Z" />
          <path className="spider-verse-girlfriend-spider-head" d="M519 334c5-36 23-54 47-54 25 0 44 20 48 57-11 36-28 52-49 52-21 0-37-17-46-55Z" />
          <path className="spider-verse-girlfriend-spider-eye" d="m528 325 27-14-9 31-19 8Zm45-14 27 14 1 25-19-8Z" />
          <path className="spider-verse-girlfriend-spider-web" d="M566 281v111m-39-71 78 30m-76 14 72-35m-55-34 44 75" />
          <path className="spider-verse-girlfriend-spider-arm" d="M535 359c-28 18-45 38-54 63l-31 12m113-70c28 15 51 35 65 60l32 6" />
          <path className="spider-verse-girlfriend-spider-hand" d="M449 432c9 4 17 4 25-2m181-4c-8 4-16 3-24-3" />
          <path className="spider-verse-girlfriend-spider-boot" d="M453 540h42m64-7h44" />
        </g>
        <g className="spider-verse-girlfriend-joined-hands" aria-hidden="true">
          <path d="M474 423c11-11 23-11 34 1 10-12 23-11 33 1" />
          <circle cx="508" cy="425" r="9" />
        </g>
      </g>
      <g className="spider-verse-girlfriend-heart" aria-hidden="true">
        <path d="M508 181c-38-52-101-20-82 27 14 33 50 52 82 78 32-26 68-45 82-78 19-47-44-79-82-27Z" pathLength="1" />
        <path d="M508 201c-18-23-43-9-34 12 6 13 20 22 34 33 14-11 28-20 34-33 9-21-16-35-34-12Z" pathLength="1" />
        <circle cx="426" cy="190" r="4" /><circle cx="590" cy="190" r="4" /><circle cx="508" cy="286" r="4" />
      </g>
      <g className="spider-verse-girlfriend-mask" aria-hidden="true">
        <path d="M742 270c-23-19-51-19-75 0l8 48c17 15 42 15 59 0Z" />
        <path d="M688 289h33m-17-19v54m-28-23 55 22m-52 2 50-25" />
        <path d="M742 270c19 8 32 21 42 40" pathLength="1" />
      </g>
      <path className="spider-verse-girlfriend-ground" d="M189 570h727" pathLength="1" />
    </svg>
  )
}

// 内置九拍。每个分镜只声明自己需要的图层，新增手绘场景照此登记一条即可。
registerSpiderVerseScene('sense', { art: () => <SpiderSenseMask /> })
registerSpiderVerseScene('swing', { art: () => <SpiderHeroFullBody /> })
registerSpiderVerseScene('threat', { art: () => <SpiderSenseMask />, venomArcs: true })
registerSpiderVerseScene('clash', { art: () => <SpiderVenomFightScene />, venomArcs: true })
registerSpiderVerseScene('kiss', { art: () => <SpiderUpsideDownKissScene /> })
registerSpiderVerseScene('boss', {
  art: ({ sequenceStep }) => sequenceStep === 8 ? <SpiderBoss3FightScene /> : <SpiderVenomFightScene climax />,
  variant: ({ sequenceStep }) => sequenceStep === 8 ? 'spider-3' : undefined,
  venomArcs: true,
})
registerSpiderVerseScene('rest', { art: () => <SpiderWebRestScene />, webField: false })
registerSpiderVerseScene('girlfriend', { art: () => <SpiderGirlfriendScene />, variant: () => 'partner-coda' })
registerSpiderVerseScene('portrait', { art: () => <SpiderSenseMask /> })
registerSpiderVerseScene('breakthrough', {
  art: () => <SpiderBoss3FightScene />,
  variant: () => 'spider-3',
  venomArcs: true,
})

export function SpiderVerseEffect({ combo, geometry, id, renderConfig, sequence = combo, variant }: SpiderVerseEffectProps) {
  const config = renderConfig ?? DEFAULT_SPIDER_VERSE_RENDER_CONFIG
  const reel = config.sequence.length ? config.sequence : shotPackDefaultSequence(config.pack)
  const sequenceStep = spiderVerseSequenceStep(sequence, reel)
  const scene = spiderVerseScene(sequenceStep, reel)
  const shot = resolveShotEntry(scene, config.pack)
  const definition = spiderVerseSceneDefinition(scene, config.pack)
  const sceneContext = { sequenceStep }
  const quote = spiderVerseSceneQuote(config, scene, shot?.quote)
  const sceneArt = definition?.art(sceneContext) ?? (shot ? <CinematicShotStage grammar={shot.grammar} shotId={scene} /> : null)
  const sceneMedia = spiderVerseCinematicMedia(config, scene, definition?.variant?.(sceneContext))
  const showWebField = Boolean(definition?.art) && definition?.webField !== false
  const effectLevel = Math.max(combo, Math.min(sequenceStep, 5))
  const speedLines = createSpeedLines(geometry, id)
  const webBloom = createSpiderVerseWebBloom(geometry, id)
  const venomArcs = definition?.venomArcs ? createSpiderVerseVenomArcs(geometry, id) : []
  const ringBase = Math.max(36, Math.min(geometry.viewportWidth, geometry.viewportHeight) * 0.075)
  const normalizedX = geometry.pointerX / Math.max(1, geometry.viewportWidth) - 0.5
  const normalizedY = geometry.pointerY / Math.max(1, geometry.viewportHeight) - 0.5
  const originX = `${geometry.pointerX}px`
  const originY = `${geometry.pointerY}px`
  const style = {
    // 无媒体的主题也按配置停留，避免外层先于清理计时器淡出。
    animationDuration: config.durationMs ? `${config.durationMs}ms` : undefined,
    '--spider-media-duration': `${config.durationMs ?? 2_400}ms`,
    '--cine-origin-x': originX,
    '--cine-origin-y': originY,
    '--spider-origin-x': originX,
    '--spider-origin-y': originY,
    '--spider-scene-turn': `${(id % 2 ? 1 : -1) * (2 + effectLevel)}deg`,
    '--spider-bloom-turn': `${(id % 2 ? 1 : -1) * (7 + effectLevel * 2)}deg`,
    '--spider-bloom-scale': `${1 + effectLevel * 0.04}`,
    '--spider-depth-x': `${rounded(normalizedX * -28)}px`,
    '--spider-depth-y': `${rounded(normalizedY * -22)}px`,
    '--spider-hero-drift-x': `${rounded(normalizedX * -190)}px`,
    '--spider-hero-drift-y': `${rounded(normalizedY * -90)}px`,
    '--spider-launch-turn': `${rounded(Math.atan2(geometry.anchorY - geometry.pointerY, geometry.anchorX - geometry.pointerX) * 180 / Math.PI)}deg`,
  } as CSSProperties

  return (
    <span className={`spider-verse-viewport spider-verse-variant-${variant} spider-verse-combo-${combo} spider-verse-step-${sequenceStep} spider-verse-scene-${scene}`} data-scene={scene} data-archetype={shot?.archetypeId} data-pack={config.pack} data-shot-scale={shot?.grammar.scale} data-shot-angle={shot?.grammar.angle} data-shot-framing={shot?.grammar.framing} data-shot-lighting={shot?.grammar.lighting} data-scene-variant={definition?.variant?.(sceneContext)} data-render-mode={config.mode} data-media={Boolean(sceneMedia)} data-quote={Boolean(quote)} data-sequence-step={sequenceStep} style={style}>
      <span className="spider-verse-halftone-field" />
      {showWebField ? (
        <>
          <span className="spider-verse-flash" />
          {sequenceStep > 1 ? <span className="spider-verse-dimensional-rift" /> : null}
          <span className="spider-verse-refraction-lens"><i /><i /><i /></span>
          {sequenceStep > 1 || variant === 'echo' ? <span className="spider-verse-glitch-field"><i /><i /><i /><i /></span> : null}
          <span className="spider-verse-panel-field"><span /><span /><span /></span>
          <span className="spider-verse-origin-hud" aria-hidden="true">
            <span className="spider-verse-origin-reticle" />
            <span className="spider-verse-origin-tick spider-verse-origin-tick-a" />
            <span className="spider-verse-origin-tick spider-verse-origin-tick-b" />
            <span className="spider-verse-origin-tick spider-verse-origin-tick-c" />
            <span className="spider-verse-origin-tick spider-verse-origin-tick-d" />
          </span>
          <svg
        className="spider-verse-web-field"
        viewBox={`0 0 ${geometry.viewportWidth} ${geometry.viewportHeight}`}
        preserveAspectRatio="none"
        focusable="false"
      >
        <g className="spider-verse-speed-lines">
          {speedLines.map((path, index) => <path d={path} key={index} pathLength="1" />)}
        </g>
        <g className="spider-verse-web-bloom">
          <g className="spider-verse-web-bloom-threads">
            {webBloom.threads.map((path, index) => <path d={path} key={index} pathLength="1" />)}
          </g>
          <g className="spider-verse-web-bloom-rings">
            {webBloom.rings.map((path, index) => <path d={path} key={index} pathLength="1" />)}
          </g>
          <g className="spider-verse-web-bloom-nodes">
            {webBloom.nodes.map((node, index) => <circle cx={node.x} cy={node.y} r={index % 3 === 0 ? 4 : 2.5} key={index} />)}
          </g>
          <circle className="spider-verse-web-heart" cx={geometry.pointerX} cy={geometry.pointerY} r={7} />
        </g>
        {geometry.targetWeb ? (
          <g className="spider-verse-target-web">
            <path className="spider-verse-target-web-frame" d={geometry.targetWeb.framePath} pathLength="1" />
            <path className="spider-verse-target-web-mesh" d={geometry.targetWeb.meshPath} pathLength="1" />
            <circle className="spider-verse-target-web-knot" cx={geometry.targetWeb.centerX} cy={geometry.targetWeb.centerY} r="5" />
          </g>
        ) : null}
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
          {sequenceStep > 1 ? <path className="spider-verse-web-cross" d={geometry.crossPath} pathLength="1" /> : null}
        </g>
        <g className="spider-verse-web-pulses">
          {WEB_PULSE_DELAYS.map((delay, index) => (
            <WebPulse className={`spider-verse-web-pulse spider-verse-web-pulse-${index + 1}`} delay={delay} key={delay} path={geometry.primaryPath} />
          ))}
          {sequenceStep > 1 ? <WebPulse className="spider-verse-web-pulse spider-verse-web-pulse-cross" delay={174} path={geometry.crossPath} /> : null}
        </g>
        {sequenceStep > 1 ? <WebRiderFlight combo={effectLevel} path={geometry.primaryPath} /> : null}
        {venomArcs.length ? (
          <g className="spider-verse-venom-arcs">
            {venomArcs.map((path, index) => <path d={path} key={index} pathLength="1" />)}
            <circle className="spider-verse-venom-core" cx={geometry.pointerX} cy={geometry.pointerY} r={13} />
          </g>
        ) : null}
        <g className="spider-verse-anchor" transform={`translate(${geometry.anchorX} ${geometry.anchorY})`}>
          <circle r="8" />
          <circle r="19" />
          <path d="M-27 0H27M0-27V27M-19-19 19 19M19-19-19 19" />
        </g>
        {sequenceStep > 1 ? (
          <g className="spider-verse-crawler" transform={`translate(${geometry.anchorX} ${geometry.anchorY})`}>
            <SpiderCrawler />
          </g>
        ) : null}
        {sequenceStep > 1 ? (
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
        </>
      ) : null}
      {sceneMedia
        ? <SpiderVerseMediaScene fallback={sceneArt} media={sceneMedia} sceneId={scene} />
        : sceneArt}
      {config.mode === 'vector' ? null : <SpiderVerseCinematicLayer grade={config.grade} grammar={shot?.grammar} seed={id} />}
      <span className="spider-verse-vignette" />
      {quote ? <SpiderVerseQuote quote={quote} /> : null}
    </span>
  )
}
