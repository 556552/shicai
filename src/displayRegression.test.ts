import { describe, expect, it } from 'vitest'
import {
  buildDisplayItem,
  compareDisplayAlgorithms,
  displayCopyText,
  summarizeDisplayQuality,
  visibleRawText,
} from './displayEngine'
import { DISPLAY_FIXTURES } from './displayFixtures'

describe('display regression gates', () => {
  it('keeps the golden fixture library inside the display quality budget', () => {
    const displays = DISPLAY_FIXTURES.map((fixture) => buildDisplayItem(fixture.input))
    const summary = summarizeDisplayQuality(displays)

    expect(summary.total).toBe(DISPLAY_FIXTURES.length)
    expect(summary.averageScore).toBeGreaterThanOrEqual(70)
    expect(summary.lowQualityCount).toBeLessThanOrEqual(4)
    expect(summary.riskFlagCounts.missing).toBe(1)
  })

  it('keeps stable and next algorithms comparable without severe regressions', () => {
    const comparison = compareDisplayAlgorithms(DISPLAY_FIXTURES.map((fixture) => fixture.input), {
      changeLimit: DISPLAY_FIXTURES.length,
    })

    expect(comparison.total).toBe(DISPLAY_FIXTURES.length)
    expect(comparison.beforeSummary.averageScore).toBeGreaterThanOrEqual(70)
    expect(comparison.afterSummary.averageScore).toBeGreaterThanOrEqual(70)
    expect(comparison.severeRegressionCount).toBe(0)
    expect(comparison.changes.length).toBeLessThanOrEqual(DISPLAY_FIXTURES.length)
  })

  it('detects score regressions when visual scoring is enabled against a neutral baseline', () => {
    const input = {
      id: 'regression-sample',
      index: 0,
      text: '复杂长文本 '.repeat(120),
      itemType: 'text' as const,
    }
    const comparison = compareDisplayAlgorithms([input], {
      beforeConfig: { featureFlags: { visualScoring: false } },
      afterConfig: { featureFlags: { visualScoring: true } },
      regressionThreshold: 5,
    })

    expect(comparison.regressedCount).toBe(1)
    expect(comparison.changes[0]?.reason).toContain('score')
  })

  it('preserves raw text and copy semantics for every display fixture', () => {
    for (const fixture of DISPLAY_FIXTURES) {
      const display = buildDisplayItem(fixture.input)
      expect(display.title, fixture.name).not.toBe('')
      expect(visibleRawText(display), fixture.name).not.toBeUndefined()
      expect(displayCopyText(display), fixture.name).not.toBe('')
    }
  })
})
