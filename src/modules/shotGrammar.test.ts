import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHOT_PACK,
  normalizeShotGrammar,
  normalizeShotId,
  normalizeShotPackId,
  resolveShotId,
  shotIdEquivalents,
} from '../../shared/shotGrammar.mjs'
import {
  SHOT_ARCHETYPES,
  knownShotId,
  resolveShotEntry,
  resolveShowcaseReelIds,
  sequenceFromCinematicReel,
  shotEffectSceneOptions,
  shotPackDefaultSequence,
  shotPackShowcaseSequence,
  toCinematicReel,
} from '../../shared/shotArchetypeCatalog.mjs'

describe('shot grammar schema', () => {
  it('discards illegal dimensions and keeps a complete grammar object', () => {
    expect(normalizeShotId('Invert-Rain-Two')).toBe('invert-rain-two')
    expect(normalizeShotId('Not A Shot')).toBe('')
    expect(normalizeShotPackId('NOIR')).toBe('noir')
    expect(normalizeShotPackId('marvel')).toBe('')
    expect(normalizeShotGrammar({ scale: 'WIDE', angle: 'tilt-shift', lensMm: 900, focus: { x: 140, y: -8 } })).toEqual({
      scale: 'ms',
      angle: 'eye',
      framing: 'single',
      composition: 'center',
      movement: 'static',
      lighting: 'soft',
      grade: 'standard',
      lensMm: 300,
      focus: { x: 100, y: 0 },
    })
    expect(normalizeShotGrammar({ scale: 'other', angle: 'unknown', framing: 'OTHER', movement: 'other', lighting: 'unknown' })).toMatchObject({
      scale: 'ms',
      angle: 'eye',
      framing: 'single',
      movement: 'static',
      lighting: 'soft',
    })
  })

  it('round-trips an OTIO-shaped cinematic reel without a runtime', () => {
    const reel = toCinematicReel('spider-verse', ['kiss', 'els-establish'])
    expect(reel.metadata.cinematic.pack).toBe('spider-verse')
    expect(reel.tracks[0].children.map((clip) => clip.name)).toEqual(['kiss', 'els-establish'])
    expect(reel.tracks[0].children[0].metadata.cinematic.archetypeId).toBe('invert-rain-two')
    expect(sequenceFromCinematicReel(reel)).toEqual(['kiss', 'els-establish'])
    expect(resolveShowcaseReelIds('noir', [])).toEqual(shotPackShowcaseSequence('noir'))
    expect(resolveShowcaseReelIds('spider-verse', ['els-establish', 'Not A Shot'])).toEqual(['els-establish'])
  })

  it('maps legacy spider-verse scene ids onto reusable archetypes', () => {
    expect(resolveShotId('kiss')).toBe('invert-rain-two')
    expect(resolveShotId('sense')).toBe('iris-ecu')
    expect(resolveShotId('portrait')).toBe('iris-ecu')
    expect(resolveShotId('breakthrough')).toBe('low-smash')
    expect(resolveShotId('iris-ecu')).toBe('iris-ecu')
    expect(shotIdEquivalents('kiss')).toEqual(expect.arrayContaining(['invert-rain-two', 'kiss']))
    expect(shotIdEquivalents('iris-ecu')).toEqual(expect.arrayContaining(['iris-ecu', 'sense', 'portrait']))
  })

  it('ships twenty-four technique archetypes and two theme packs', () => {
    expect(Object.keys(SHOT_ARCHETYPES)).toHaveLength(24)
    expect(shotPackDefaultSequence('')).toEqual(['sense', 'swing', 'threat', 'clash', 'kiss', 'boss', 'rest', 'boss', 'girlfriend'])
    expect(shotPackDefaultSequence('noir')).toEqual(['noir-slat', 'profile-two', 'high-hold', 'silhouette-coda'])
    expect(shotPackShowcaseSequence(DEFAULT_SHOT_PACK)).toHaveLength(9)
    expect(knownShotId('tatami-low')).toBe(true)
    expect(knownShotId('venom-kiss')).toBe(false)
  })

  it('lets a pack overlay HUD copy without rewriting the grammar', () => {
    const generic = resolveShotEntry('invert-rain-two', 'noir')
    const spider = resolveShotEntry('kiss', 'spider-verse')
    expect(generic?.grammar.scale).toBe('mcu')
    expect(generic?.hud.title).toBe('雨巷倒悬')
    expect(spider?.archetypeId).toBe('invert-rain-two')
    expect(spider?.hud.title).toBe('雨巷倒悬之吻')
    expect(spider?.hud.label).toBe('倒悬之吻')
    expect(resolveShotEntry('unknown-shot', 'spider-verse')).toBeNull()
  })

  it('lists pack scenes first then the remaining catalog', () => {
    const spider = shotEffectSceneOptions('spider-verse')
    const noir = shotEffectSceneOptions('noir')
    expect(spider[0]).toEqual({ id: 'sense', label: '头像' })
    expect(spider.some((item) => item.id === 'tatami-low')).toBe(true)
    expect(noir[0]).toEqual({ id: 'noir-slat', label: '条纹光' })
    expect(noir.map((item) => item.id)).toContain('els-establish')
  })

  it('keeps the catalog and grammar stage out of the first-screen entries', async () => {
    const nodeFsSpecifier = 'node:fs'
    const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
      readFileSync: (path: URL, encoding: 'utf8') => string
    }
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    const systemCss = readFileSync(new URL('../styles/apple-system.css', import.meta.url), 'utf8')
    const backgrounds = readFileSync(new URL('./backgrounds.tsx', import.meta.url), 'utf8')
    const sequence = readFileSync(new URL('./spiderVerseSequence.ts', import.meta.url), 'utf8')
    const shotCss = readFileSync(new URL('../styles/apple-cinematic-shot.css', import.meta.url), 'utf8')
    const loader = readFileSync(new URL('./spiderVerseStyleLoader.ts', import.meta.url), 'utf8')
    expect(app).not.toContain('shotArchetypeCatalog')
    expect(app).not.toContain('cinematic-shot')
    expect(systemCss).not.toContain('cinematic-shot')
    expect(systemCss).not.toContain('shotArchetypeCatalog')
    expect(systemCss).not.toContain('apple-cinematic-shot')
    expect(backgrounds).not.toContain("from '../../shared/shotArchetypeCatalog.mjs'")
    expect(backgrounds).toContain("import('../../shared/shotArchetypeCatalog.mjs')")
    expect(backgrounds).toContain('SPIDER_VERSE_MAX_BEAT')
    const showcase = readFileSync(new URL('./SpiderVerseShowcase.tsx', import.meta.url), 'utf8')
    expect(showcase).toContain('resolveShowcaseReelIds')
    expect(showcase).toContain('spiderVerseCinematicMedia')
    expect(showcase).toContain('sustained')
    expect(sequence).not.toContain('shotArchetypeCatalog')
    expect(loader).toContain('../styles/apple-cinematic-shot.css')
    expect(loader).not.toContain('apple-system.css')
    expect(shotCss).toContain('.cinematic-shot-stage')
  })
})
