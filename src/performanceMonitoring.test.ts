import { describe, expect, it } from 'vitest'
import {
  normalizePerformanceSampleRate,
  ratePerformanceMetric,
  shouldSamplePerformance,
} from './performanceMonitoring'

describe('performance monitoring', () => {
  it('normalizes configurable sampling without allowing invalid rates', () => {
    expect(normalizePerformanceSampleRate('0.25')).toBe(0.25)
    expect(normalizePerformanceSampleRate(-1)).toBe(0)
    expect(normalizePerformanceSampleRate(2)).toBe(1)
    expect(normalizePerformanceSampleRate('invalid', 0.2)).toBe(0.2)
  })

  it('uses stable Web Vitals quality thresholds', () => {
    expect(ratePerformanceMetric('LCP', 2500)).toBe('good')
    expect(ratePerformanceMetric('LCP', 2501)).toBe('needs-improvement')
    expect(ratePerformanceMetric('CLS', 0.3)).toBe('poor')
    expect(ratePerformanceMetric('INP', 200)).toBe('good')
  })

  it('samples deterministically at the configured boundary', () => {
    expect(shouldSamplePerformance(0)).toBe(false)
    expect(shouldSamplePerformance(1)).toBe(true)
    expect(shouldSamplePerformance(0.25, () => 0.24)).toBe(true)
    expect(shouldSamplePerformance(0.25, () => 0.25)).toBe(false)
  })
})
