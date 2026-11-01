import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  ACTION_EFFECT_CLEANUP_MS,
  ACTION_EFFECT_COMBO_WINDOW_MS,
  ACTION_EFFECT_MAX_COMBO,
  actionWordLengthClass,
  createActionBurstMotion,
  latestCinematicBurstId,
  normalizeActionWords,
  selectActionBurstVariant,
  selectActionWord,
  shouldRemoveCompletedActionBurst,
} from './ActionClickEffect'
import {
  createSpiderVerseGeometry,
  createSpiderVerseVenomArcs,
  createSpiderVerseWebBloom,
} from './spiderVerseGeometry'
import { CinematicShotStage } from './CinematicShotStage'
import { SpiderVerseEffect } from './SpiderVerseEffect'
import { SpiderVerseMediaScene } from './SpiderVerseMediaScene'
import { spiderVerseCinematicMedia } from './spiderVerseCinematicMedia'
import { resolveSpiderVerseRenderConfig, spiderVerseConfigFromBackgroundBindings, spiderVerseSceneQuote } from './spiderVerseRenderConfig'
import { normalizeShotGrammar } from '../../shared/shotGrammar.mjs'
import { resolveShotEntry } from '../../shared/shotArchetypeCatalog.mjs'
import { registeredSpiderVerseScenes, registerSpiderVerseScene } from './spiderVerseSceneRegistry'
import {
  SPIDER_VERSE_SEQUENCE_LENGTH,
  spiderVerseScene,
  spiderVerseSequenceStep,
} from './spiderVerseSequence'

describe('shared action click effect', () => {
  it('normalizes configurable words without duplicates', () => {
    expect(normalizeActionWords(' 点击\n踩，踩, 践踏 ')).toEqual(['点击', '踩', '践踏'])
    expect(normalizeActionWords('点击、踩；踩踏;践踏')).toEqual(['点击', '踩', '踩踏', '践踏'])
    expect(normalizeActionWords(['', ' A ', 'A'])).toEqual(['A'])
    expect(normalizeActionWords(Array.from({ length: 21 }, (_, index) => `动作${index}`))).toHaveLength(21)
  })

  it('avoids an immediate repeat when alternatives exist', () => {
    const random = vi.fn(() => 0)
    expect(selectActionWord(['点击', '踩'], '', random)).toBe('点击')
    expect(selectActionWord(['点击', '踩'], '点击', random)).toBe('踩')
  })

  it('directs edge impacts into the viewport and preserves their origin vector', () => {
    expect(createActionBurstMotion(12, 20, 390, 844, 1)).toMatchObject({
      left: 120,
      top: 120,
      originX: -108,
      originY: -100,
    })
    const bottomRight = createActionBurstMotion(380, 830, 390, 844, 2)
    expect(bottomRight.exitX).toBeLessThan(0)
    expect(bottomRight.exitY).toBeLessThan(0)
    expect(createActionBurstMotion(0, 0, 480, 800, 1).left).toBe(120)
    expect(createActionBurstMotion(0, 0, 481, 800, 1).left).toBe(150)
    expect(createActionBurstMotion(470, 20, 481, 800, 1, 'long').left).toBe(301)
  })

  it('keeps action motion finite for degenerate browser metrics', () => {
    const motion = createActionBurstMotion(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN, Number.NaN)
    for (const value of Object.values(motion)) expect(Number.isFinite(value)).toBe(true)
  })

  it('directs repeatable variants and typography by word length', () => {
    expect(actionWordLengthClass('踩')).toBe('short')
    expect(actionWordLengthClass('多元冲击')).toBe('medium')
    expect(actionWordLengthClass('这是一个很长的动作词')).toBe('long')
    expect(selectActionBurstVariant(2, '踩', 3)).toBe('echo')
    expect(selectActionBurstVariant(2, '踩', 1)).toBe('punch')
  })

  it('keeps only the newest burst eligible for the full-viewport cinematic layer', () => {
    expect(latestCinematicBurstId([])).toBe(null)
    expect(latestCinematicBurstId([{ id: 4 }, { id: 9 }, { id: 12 }])).toBe(12)
    expect(shouldRemoveCompletedActionBurst(9, 12)).toBe(true)
    expect(shouldRemoveCompletedActionBurst(12, 12)).toBe(false)
    expect(ACTION_EFFECT_CLEANUP_MS).toBeGreaterThanOrEqual(1_600)
    expect(ACTION_EFFECT_COMBO_WINDOW_MS).toBeGreaterThan(420)
    expect(ACTION_EFFECT_MAX_COMBO).toBe(7)
  })

  it('builds a viewport-wide web sling toward the opposite edge', () => {
    const fromLeft = createSpiderVerseGeometry(80, 42, 1200, 800, 1)
    expect(fromLeft).toMatchObject({
      pointerX: 80,
      pointerY: 42,
      anchorX: 1134,
      viewportHeight: 800,
      viewportWidth: 1200,
    })
    expect(fromLeft.primaryPath).toMatch(/^M 80 42 Q /)
    expect(fromLeft.crossPath).toContain(' 936 704')

    const fromRight = createSpiderVerseGeometry(1120, 42, 1200, 800, 2)
    expect(fromRight.anchorX).toBe(66)
    expect(fromRight.secondaryAnchorX).toBe(264)
  })

  it('clamps web origins and anchors for tiny or out-of-range viewports', () => {
    const geometry = createSpiderVerseGeometry(-40, 999, 180, 120, 3)
    expect(geometry.pointerX).toBe(0)
    expect(geometry.pointerY).toBe(120)
    expect(geometry.anchorX).toBe(162)
    expect(geometry.anchorY).toBeGreaterThanOrEqual(18)
    expect(geometry.anchorY).toBeLessThanOrEqual(102)
    expect(geometry.primaryPath).not.toMatch(/NaN|Infinity/)
    expect(geometry.echoPath).not.toMatch(/NaN|Infinity/)
  })

  it('keeps degenerate viewport inputs finite and inside the viewport', () => {
    const geometry = createSpiderVerseGeometry(Number.NaN, Number.POSITIVE_INFINITY, 1, 1, Number.NaN)
    expect(geometry).toMatchObject({
      pointerX: 0.5,
      pointerY: 0.5,
      viewportHeight: 1,
      viewportWidth: 1,
    })
    for (const value of [
      geometry.anchorX,
      geometry.anchorY,
      geometry.crossControlX,
      geometry.crossControlY,
      geometry.pointerX,
      geometry.pointerY,
      geometry.secondaryAnchorX,
      geometry.secondaryAnchorY,
    ]) {
      expect(Number.isFinite(value)).toBe(true)
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(1)
    }
    expect(geometry.primaryPath).not.toMatch(/NaN|Infinity/)
    expect(geometry.crossPath).not.toMatch(/NaN|Infinity/)
  })

  it('creates a varied local web bloom without invalid SVG coordinates', () => {
    const geometry = createSpiderVerseGeometry(160, 260, 1280, 900, 7)
    const bloom = createSpiderVerseWebBloom(geometry, 7)
    expect(bloom.threads).toHaveLength(10)
    expect(bloom.rings).toHaveLength(3)
    expect(bloom.nodes).toHaveLength(10)
    expect(new Set(bloom.threads).size).toBeGreaterThan(8)
    for (const path of [...bloom.threads, ...bloom.rings]) expect(path).not.toMatch(/NaN|Infinity/)
    for (const node of bloom.nodes) {
      expect(Number.isFinite(node.x)).toBe(true)
      expect(Number.isFinite(node.y)).toBe(true)
    }
  })

  it('keeps the web bloom finite for malformed geometry', () => {
    const bloom = createSpiderVerseWebBloom({
      anchorX: Number.NaN,
      anchorY: Number.POSITIVE_INFINITY,
      crossControlX: Number.NaN,
      crossControlY: Number.NaN,
      crossPath: '',
      echoPath: '',
      primaryPath: '',
      pointerX: Number.NaN,
      pointerY: Number.POSITIVE_INFINITY,
      secondaryAnchorX: Number.NaN,
      secondaryAnchorY: Number.NaN,
      viewportHeight: 1,
      viewportWidth: 1,
    }, Number.NaN)
    expect(bloom.threads.every((path) => !/NaN|Infinity/.test(path))).toBe(true)
    expect(bloom.rings.every((path) => !/NaN|Infinity/.test(path))).toBe(true)
    expect(bloom.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true)
  })

  it('keeps an edge bloom inside the viewport instead of clipping its web origin', () => {
    const geometry = createSpiderVerseGeometry(0, 0, 390, 844, 8)
    const bloom = createSpiderVerseWebBloom(geometry, 8)
    for (const node of bloom.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x).toBeLessThanOrEqual(390)
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeLessThanOrEqual(844)
    }
    expect(bloom.threads.every((path) => !/NaN|Infinity/.test(path))).toBe(true)
  })

  it('renders a nine-beat reel independently from rapid-click combo timing', () => {
    const geometry = createSpiderVerseGeometry(240, 180, 1200, 800, 9, {
      height: 42,
      left: 210,
      top: 158,
      width: 190,
    })
    const render = (sequence: number, variant: 'echo' | 'punch' | 'slash' | 'stamp') => renderToStaticMarkup(createElement(SpiderVerseEffect, {
      combo: 1,
      geometry,
      id: 9,
      renderConfig: resolveSpiderVerseRenderConfig({ mode: 'vector' }),
      sequence,
      variant,
    }))
    const first = render(1, 'punch')
    const second = render(2, 'slash')
    const third = render(3, 'echo')
    const fourth = render(4, 'echo')
    const fifth = render(5, 'echo')
    const sixth = render(6, 'echo')
    const seventh = render(7, 'echo')
    const eighth = render(8, 'punch')
    const ninth = render(9, 'echo')
    const tenth = render(10, 'punch')
    expect(first).toContain('spider-verse-refraction-lens')
    expect(first).toContain('spider-verse-mask')
    expect(first).toContain('data-scene="sense"')
    expect(first).not.toContain('spider-verse-dimensional-rift')
    expect(first).not.toContain('spider-verse-rider-main')
    expect(second).toContain('spider-verse-dimensional-rift')
    expect(second).toContain('data-scene="swing"')
    expect(second).toContain('spider-verse-hero-body')
    expect(second).toContain('spider-verse-hero-web-fan')
    expect(second).toContain('spider-verse-hero-afterimage')
    expect(second).toContain('spider-verse-hero-web-spray')
    expect(second).toContain('spider-verse-rider-main')
    expect(second).toContain('spider-verse-target-web-frame')
    expect(third).toContain('spider-verse-rider-echo-red')
    expect(third).toContain('spider-verse-venom-arcs')
    expect(third).toContain('data-scene="threat"')
    expect(third).toContain('spider-verse-mask')
    expect(third).not.toContain('spider-verse-fight-scene')
    expect(first).toContain('spider-verse-portrait-bust')
    expect(fourth).toContain('spider-verse-fight-scene')
    expect(fourth).toContain('spider-verse-venom-fighter')
    expect(fourth).toContain('spider-verse-fight-web-cage')
    expect(fourth).toContain('spider-verse-venom-lash')
    expect(fourth).not.toContain('spider-verse-fight-scene-climax')
    expect(fourth).not.toContain('spider-verse-kiss-scene')
    expect(fifth).toContain('spider-verse-kiss-scene')
    expect(fifth).toContain('spider-verse-kiss-spider')
    expect(fifth).toContain('spider-verse-kiss-partner')
    expect(fifth).toContain('spider-verse-kiss-contact')
    expect(fifth).not.toContain('spider-verse-fight-scene')
    expect(sixth).toContain('data-scene="boss"')
    expect(sixth).toContain('spider-verse-fight-scene-climax')
    expect(sixth).toContain('spider-verse-boss-storm')
    expect(sixth).toContain('spider-verse-boss-web-shield')
    expect(sixth).toContain('spider-verse-boss-shockwave')
    expect(sixth).not.toContain('spider-verse-rest-scene')
    expect(seventh).toContain('data-scene="rest"')
    expect(seventh).toContain('spider-verse-rest-scene')
    expect(seventh).toContain('spider-verse-rest-web-rim')
    expect(seventh).toContain('spider-verse-rest-spider')
    expect(seventh).toContain('spider-verse-rest-partner')
    expect(seventh).toContain('spider-verse-rest-joined-hands')
    expect(seventh).not.toContain('spider-verse-fight-scene')
    expect(eighth).toContain('data-sequence-step="8"')
    expect(eighth).toContain('data-scene="boss"')
    expect(eighth).toContain('data-scene-variant="spider-3"')
    expect(eighth).toContain('spider-verse-boss3-scene')
    expect(ninth).toContain('data-sequence-step="9"')
    expect(ninth).toContain('data-scene="girlfriend"')
    expect(ninth).toContain('data-scene-variant="partner-coda"')
    expect(ninth).toContain('spider-verse-girlfriend-scene')
    expect(tenth).toContain('data-sequence-step="1"')
    expect(tenth).toContain('data-scene="sense"')
    expect([first, second, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth].every((markup) => !/NaN|Infinity/.test(markup))).toBe(true)
  })

  it('cycles stable scene numbers and clamps malformed sequence inputs', () => {
    expect(SPIDER_VERSE_SEQUENCE_LENGTH).toBe(9)
    expect(Array.from({ length: 9 }, (_, index) => spiderVerseSequenceStep(index + 1))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(Array.from({ length: 9 }, (_, index) => spiderVerseScene(index + 1))).toEqual([
      'sense',
      'swing',
      'threat',
      'clash',
      'kiss',
      'boss',
      'rest',
      'boss',
      'girlfriend',
    ])
    expect(spiderVerseSequenceStep(10)).toBe(1)
    expect(spiderVerseSequenceStep(18)).toBe(9)
    expect(spiderVerseSequenceStep(0)).toBe(1)
    expect(spiderVerseSequenceStep(-4)).toBe(1)
    expect(spiderVerseSequenceStep(Number.NaN)).toBe(1)
    expect(spiderVerseSequenceStep(Number.POSITIVE_INFINITY)).toBe(1)
  })

  it('routes third-hit venom arcs to both web anchors', () => {
    const geometry = createSpiderVerseGeometry(160, 260, 1280, 900, 7)
    const arcs = createSpiderVerseVenomArcs(geometry, 7)
    expect(arcs).toHaveLength(2)
    expect(arcs[0]).toMatch(/^M 160 260 L /)
    expect(arcs[0]).toContain(`L ${geometry.anchorX} ${geometry.anchorY}`)
    expect(arcs[1]).toContain(`L ${geometry.secondaryAnchorX} ${geometry.secondaryAnchorY}`)
    expect(arcs.every((path) => !/NaN|Infinity/.test(path))).toBe(true)
  })
})

describe('spider-verse render configuration', () => {
  const renderEffect = (renderConfig: ReturnType<typeof resolveSpiderVerseRenderConfig>, sequence: number) =>
    renderToStaticMarkup(createElement(SpiderVerseEffect, {
      combo: 1,
      geometry: createSpiderVerseGeometry(240, 180, 1200, 800, 4),
      id: 4,
      renderConfig,
      sequence,
      variant: 'punch',
    }))

  it('falls back to the cinematic default whenever the input is missing or unknown', () => {
    expect(resolveSpiderVerseRenderConfig(null)).toEqual({ grade: 'standard', media: {}, mode: 'cinematic', pack: 'spider-verse', sequence: [] })
    expect(resolveSpiderVerseRenderConfig({ grade: 'wild', mode: 'holo' })).toMatchObject({ grade: 'standard', mode: 'cinematic' })
    expect(resolveSpiderVerseRenderConfig({ grade: 'soft', mode: 'vector' })).toMatchObject({ grade: 'soft', mode: 'vector' })
  })

  it('renders the four quoted scenes repeatedly without truncating to the old nine beats', () => {
    const config = resolveSpiderVerseRenderConfig({ pack: 'spider-quotes' })
    const scenes = ['quote-responsibility', 'quote-mask', 'quote-faith', 'quote-together']
    for (let index = 0; index < 12; index += 1) {
      const scene = scenes[index % scenes.length]
      const markup = renderEffect(config, index + 1)
      expect(markup).toContain(`data-scene="${scene}"`)
      expect(markup).toContain(resolveShotEntry(scene, config.pack)?.quote?.text)
      expect(markup).toContain('<video')
    }
  })

  it('overrides and hides individual quotes without dropping their scene', () => {
    const fallback = resolveShotEntry('quote-faith', 'spider-quotes')?.quote
    const config = resolveSpiderVerseRenderConfig({ pack: 'spider-quotes', quotes: {
      'quote-responsibility': '  自定义字幕  ',
      'quote-mask': null,
      'quote-faith': { text: '<b>相信自己</b>', original: 'Keep going.', speaker: '自定义人物', source: '自有片段' },
    } })
    expect(spiderVerseSceneQuote(config, 'quote-responsibility')?.text).toBe('自定义字幕')
    expect(spiderVerseSceneQuote(config, 'quote-faith', fallback)).toEqual({ text: '<b>相信自己</b>', original: 'Keep going.', speaker: '自定义人物', source: '自有片段' })
    expect(renderEffect(config, 3)).toContain('&lt;b&gt;相信自己&lt;/b&gt;')
    expect(renderEffect(config, 2)).not.toContain('spider-verse-quote"')
    expect(renderEffect(config, 2)).toContain('data-scene="quote-mask"')
    const hidden = resolveSpiderVerseRenderConfig({ pack: 'spider-quotes', quotes: false })
    expect(spiderVerseSceneQuote(hidden, 'quote-faith', fallback)).toBeNull()
    expect(renderEffect(hidden, 3)).not.toContain('这就是信仰的一跃。')
    expect(spiderVerseSceneQuote(resolveSpiderVerseRenderConfig({ quotes: { 'iris-ecu': '别名字幕' } }), 'sense')?.text).toBe('别名字幕')
  })

  it('bounds optional quote duration and leaves missing timing unchanged', () => {
    expect(resolveSpiderVerseRenderConfig({ durationMs: 200 }).durationMs).toBe(1_200)
    expect(resolveSpiderVerseRenderConfig({ durationMs: 40_000 }).durationMs).toBe(10_000)
    expect(resolveSpiderVerseRenderConfig({ durationMs: 4_800 }).durationMs).toBe(4_800)
    expect(resolveSpiderVerseRenderConfig({ durationMs: Number.NaN }).durationMs).toBeUndefined()
  })

  it('scopes original clips to the quote pack and keeps configured footage first', () => {
    const config = resolveSpiderVerseRenderConfig({ pack: 'spider-quotes' })
    const media = spiderVerseCinematicMedia(config, 'quote-faith')
    expect(media?.video).toContain('leap-of-faith.mp4')
    expect(media?.poster).toContain('leap-of-faith.webp')
    expect(spiderVerseCinematicMedia({ ...config, pack: 'spider-verse' }, 'quote-faith')).toBeNull()
    expect(spiderVerseCinematicMedia({ ...config, pack: 'noir' }, 'quote-faith')).toBeNull()
    expect(spiderVerseCinematicMedia({ ...config, mode: 'vector' }, 'quote-faith')).toBeNull()
    const custom = resolveSpiderVerseRenderConfig({ pack: 'spider-quotes', mode: 'media', media: { 'quote-faith': { video: '/my-shot.mp4' } } })
    expect(spiderVerseCinematicMedia(custom, 'quote-faith')).toEqual(custom.media['quote-faith'])
  })

  it('uses a still frame without mounting video when motion is reduced', () => {
    const media = { fit: 'contain' as const, video: '/clip.mp4', image: '/image.webp', poster: '/poster.webp', opacity: 1 }
    const reduced = renderToStaticMarkup(createElement(SpiderVerseMediaScene, { fallback: null, media, sceneId: 'quote-faith', motion: false, sustained: true }))
    expect(reduced).not.toContain('<video')
    expect(reduced).not.toContain('/clip.mp4')
    expect(reduced).toContain('src="/poster.webp"')
    const paused = renderToStaticMarkup(createElement(SpiderVerseMediaScene, { fallback: null, media, sceneId: 'quote-faith', playing: false }))
    expect(paused).toContain('<video')
    expect(paused).not.toContain('autoPlay')
  })

  it('accepts only same-origin paths and safe protocols as media sources', () => {
    const config = resolveSpiderVerseRenderConfig({
      media: {
        'Bad Id': { image: '/rejected.png' },
        boss: { poster: '/poster-without-frame.jpg' },
        clash: { fit: 'contain', image: '/media/clash.webp', opacity: 2 },
        kiss: { video: 'javascript:alert(1)' },
        rest: { video: '//evil.example.com/steal.mp4' },
        swing: { video: 'https://cdn.example.com/swing.mp4' },
      },
      mode: 'media',
    })
    expect(Object.keys(config.media).sort()).toEqual(['clash', 'swing'])
    expect(config.media.clash).toMatchObject({ fit: 'contain', image: '/media/clash.webp', opacity: 1 })
    expect(config.media.swing.video).toBe('https://cdn.example.com/swing.mp4')
  })

  it('supplies distinct cinematic frames for the nine beats and their aliases', () => {
    const config = resolveSpiderVerseRenderConfig(null)
    const scenes = ['sense', 'swing', 'threat', 'clash', 'kiss', 'boss', 'rest', 'boss', 'girlfriend']
    const frames = scenes.map((scene, index) => spiderVerseCinematicMedia(config, scene, index === 7 ? 'spider-3' : undefined))
    expect(frames.map((media) => media?.atlas?.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(frames.every((media) => media?.image && media.atlas?.columns === 3 && media.atlas.rows === 3)).toBe(true)
    expect(spiderVerseCinematicMedia(config, 'iris-ecu')).toEqual(frames[0])
    expect(spiderVerseCinematicMedia(config, 'invert-rain-two')).toEqual(frames[4])
    expect(spiderVerseCinematicMedia(config, 'breakthrough')?.atlas?.index).toBe(7)
  })

  it('preserves configured media and keeps built-in frames scoped to their pack', () => {
    const custom = resolveSpiderVerseRenderConfig({
      mode: 'media', media: { 'invert-rain-two': { image: '/media/own-rain.webp' } },
    })
    expect(spiderVerseCinematicMedia(custom, 'kiss')).toEqual(custom.media['invert-rain-two'])
    expect(spiderVerseCinematicMedia({ ...custom, mode: 'vector' }, 'kiss')).toBeNull()
    expect(spiderVerseCinematicMedia(resolveSpiderVerseRenderConfig({ pack: 'noir' }), 'high-hold')).toBeNull()
    expect(spiderVerseCinematicMedia(resolveSpiderVerseRenderConfig(null), 'unknown-scene')).toBeNull()
    expect(spiderVerseCinematicMedia(resolveSpiderVerseRenderConfig(null), 'constructor')).toBeNull()
    expect(spiderVerseCinematicMedia(resolveSpiderVerseRenderConfig({ mode: 'media' }), 'constructor')).toBeNull()
    // 自定义素材仍可用于其他主题包，内置蜘蛛侠图集不能串包。
    expect(spiderVerseCinematicMedia({ ...custom, pack: 'noir' }, 'kiss')).toEqual(custom.media['invert-rain-two'])
  })

  it('accepts bounded atlas cells and discards malformed crop coordinates', () => {
    const resolveAtlas = (atlas: unknown) => resolveSpiderVerseRenderConfig({
      mode: 'media', media: { sense: { image: '/media/atlas.webp', atlas } },
    }).media.sense
    expect(resolveAtlas({ columns: 3, rows: 3, index: 8 }).atlas).toEqual({ columns: 3, rows: 3, index: 8 })
    expect(resolveAtlas({ columns: 1, rows: 1, index: 0 }).atlas).toEqual({ columns: 1, rows: 1, index: 0 })
    for (const atlas of [
      { columns: 0, rows: 3, index: 0 },
      { columns: 3, rows: -1, index: 0 },
      { columns: 3, rows: 3, index: -1 },
      { columns: 3, rows: 3, index: 9 },
      { columns: 3, rows: 3, index: 0.5 },
      { columns: Number.POSITIVE_INFINITY, rows: 3, index: 0 },
    ]) {
      const media = resolveAtlas(atlas)
      expect(media.image).toBe('/media/atlas.webp')
      expect(media.atlas).toBeUndefined()
    }
  })

  it('drives the beat count from a custom sequence while keeping the built-in reel intact', () => {
    expect(resolveSpiderVerseRenderConfig({ sequence: 'swing, clash、KISS; !!' }).sequence).toEqual(['swing', 'clash', 'kiss'])
    expect(spiderVerseSequenceStep(3, ['swing', 'clash'])).toBe(1)
    expect(spiderVerseScene(2, ['swing', 'clash'])).toBe('clash')
    expect(spiderVerseScene(4)).toBe('clash')
  })

  it('swaps the render layer by mode without dropping the vector art', () => {
    const vector = renderEffect(resolveSpiderVerseRenderConfig({ mode: 'vector' }), 4)
    const cinematic = renderEffect(resolveSpiderVerseRenderConfig({ grade: 'strong', mode: 'cinematic' }), 4)
    expect(vector).toContain('spider-verse-fight-scene')
    expect(vector).not.toContain('spider-verse-cinematic')
    expect(cinematic).toContain('spider-verse-cinematic-strong')
    expect(cinematic).toContain('spider-verse-fight-scene')
    expect(cinematic).toContain('spider-verse-cinematic-grain')
  })

  it('prefers configured footage and keeps art visible while media loads', () => {
    const config = resolveSpiderVerseRenderConfig({
      media: { clash: { video: 'https://cdn.example.com/clash.mp4' } },
      mode: 'media',
    })
    const configured = renderEffect(config, 4)
    const unconfigured = renderEffect(config, 5)
    expect(configured).toContain('spider-verse-media-scene')
    expect(configured).toContain('https://cdn.example.com/clash.mp4')
    expect(configured).toContain('spider-verse-fight-scene')
    expect(configured).toContain('data-ready="false"')
    expect(unconfigured).toContain('spider-verse-media-scene')
    expect(unconfigured).toContain('spider-verse-kiss-scene')
  })

  it('renders a newly registered scene once the sequence references it', () => {
    expect(registerSpiderVerseScene('Night Fall', { art: () => null })).toBe(false)
    expect(registerSpiderVerseScene('nightfall', {
      art: () => createElement('span', { className: 'custom-nightfall' }),
      webField: false,
    })).toBe(true)
    const markup = renderEffect(resolveSpiderVerseRenderConfig({ mode: 'vector', sequence: ['nightfall'] }), 1)
    expect(registeredSpiderVerseScenes()).toContain('nightfall')
    expect(markup).toContain('data-scene="nightfall"')
    expect(markup).toContain('custom-nightfall')
    expect(markup).not.toContain('spider-verse-web-field')
  })

  it('resolves archetype aliases to the same spider-verse art and media', () => {
    const aliased = renderEffect(resolveSpiderVerseRenderConfig({ mode: 'vector', sequence: ['invert-rain-two'] }), 1)
    expect(aliased).toContain('data-scene="invert-rain-two"')
    expect(aliased).toContain('data-archetype="invert-rain-two"')
    expect(aliased).toContain('spider-verse-kiss-scene')
    const media = renderEffect(resolveSpiderVerseRenderConfig({
      media: { 'invert-rain-two': { image: '/media/rain.webp' } },
      mode: 'media',
    }), 5)
    expect(media).toContain('spider-verse-media-scene')
    expect(media).toContain('/media/rain.webp')
  })

  it('renders grammar-only stages for catalog shots and the noir pack', () => {
    const tatami = renderEffect(resolveSpiderVerseRenderConfig({ mode: 'cinematic', sequence: ['tatami-low'] }), 1)
    expect(tatami).toContain('data-scene="tatami-low"')
    expect(tatami).toContain('cinematic-shot-stage')
    expect(tatami).toContain('cinematic-shot-tatami')
    expect(tatami).toContain('data-shot-angle="low"')
    expect(tatami).toContain('data-composition="horizontal"')
    expect(tatami).not.toContain('spider-verse-kiss-scene')
    expect(tatami).not.toContain('spider-verse-web-field')
    const noir = renderEffect(resolveSpiderVerseRenderConfig({ pack: 'noir' }), 1)
    expect(noir).toContain('data-pack="noir"')
    expect(noir).toContain('data-scene="noir-slat"')
    expect(noir).toContain('data-shot-lighting="low-key"')
    expect(noir).toContain('cinematic-shot-stage')
    expect(noir).toContain('cinematic-shot-slats')
    expect(noir).not.toContain('spider-verse-kiss-scene')
    expect(noir).not.toContain('spider-verse-mask')
    const corridor = renderEffect(resolveSpiderVerseRenderConfig({ mode: 'cinematic', sequence: ['corridor-track'] }), 1)
    expect(corridor).toContain('cinematic-shot-corridor')
    expect(corridor).toContain('data-movement="track"')
    const framed = renderEffect(resolveSpiderVerseRenderConfig({ mode: 'cinematic', sequence: ['window-frame'] }), 1)
    expect(framed).toContain('cinematic-shot-window')
    expect(framed).toContain('data-composition="frame-in-frame"')
  })

  it('keeps a grammar-only stage recognizable without pack art', () => {
    const insert = renderToStaticMarkup(createElement(CinematicShotStage, {
      shotId: 'insert-macro',
      grammar: normalizeShotGrammar({ scale: 'ecu', framing: 'insert', angle: 'high' }),
    }))
    expect(insert).toContain('data-shot="insert-macro"')
    expect(insert).toContain('cinematic-shot-insert')
    expect(insert).toContain('data-framing="insert"')
    const pov = renderToStaticMarkup(createElement(CinematicShotStage, {
      shotId: 'pov-hold',
      grammar: normalizeShotGrammar({ framing: 'pov', lighting: 'side', movement: 'zoom-in' }),
    }))
    expect(pov).toContain('cinematic-shot-pov')
    expect(pov).toContain('cinematic-shot-side-key')
    expect(pov).toContain('cinematic-shot-move-zoom-in')
  })

  it('holds showcase footage on screen instead of fading it out', () => {
    const media = { fit: 'cover' as const, image: '/media/metropolis.webp', opacity: 1, poster: '', video: '' }
    const click = renderToStaticMarkup(createElement(SpiderVerseMediaScene, { fallback: null, media, sceneId: 'els-establish' }))
    const showcase = renderToStaticMarkup(createElement(SpiderVerseMediaScene, { fallback: null, media, sceneId: 'els-establish', sustained: true }))
    expect(click).toContain('spider-verse-media-scene')
    expect(click).not.toContain('is-sustained')
    expect(showcase).toContain('is-sustained')
    expect(showcase).toContain('/media/metropolis.webp')
  })

  it('turns background beat bindings into a media reel', () => {
    expect(spiderVerseConfigFromBackgroundBindings([])).toBeNull()
    expect(spiderVerseConfigFromBackgroundBindings([
      { effectBeat: null, url: '/media/unbound.webp' },
      { effectBeat: 2, effectScene: '', id: 1, url: 'javascript:alert(1)' },
    ])).toBeNull()

    const config = spiderVerseConfigFromBackgroundBindings([
      { effectBeat: 2, effectScene: '', id: 1, url: '/media/swing.webp', weight: 1 },
      { effectBeat: 2, effectScene: '', id: 2, url: '/media/swing-heavy.webp', weight: 3 },
      { effectBeat: 4, effectScene: 'kiss', id: 3, thumbnailUrl: '/media/kiss-thumb.webp', url: '/media/kiss.webp', weight: 1 },
    ])
    expect(config).toMatchObject({
      mode: 'media',
      media: {
        swing: { image: '/media/swing-heavy.webp' },
        kiss: { image: '/media/kiss.webp', poster: '/media/kiss-thumb.webp' },
      },
    })
    expect(config?.sequence[1]).toBe('swing')
    expect(config?.sequence[3]).toBe('kiss')
    expect(config?.sequence).toHaveLength(9)

    const wide = spiderVerseConfigFromBackgroundBindings([
      { effectBeat: 10, effectScene: 'els-establish', id: 4, url: '/media/metropolis.webp' },
    ])
    expect(wide?.sequence).toHaveLength(10)
    expect(wide?.sequence[0]).toBe('sense')
    expect(wide?.sequence[9]).toBe('els-establish')
    expect(wide?.media['els-establish'].image).toBe('/media/metropolis.webp')
    const tenth = renderEffect(resolveSpiderVerseRenderConfig(wide), 10)
    expect(tenth).toContain('data-scene="els-establish"')
    expect(tenth).toContain('spider-verse-media-scene')
    expect(tenth).toContain('/media/metropolis.webp')
  })
})
