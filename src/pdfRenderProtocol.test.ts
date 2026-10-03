import { describe, expect, it } from 'vitest'
import { constrainedPdfRenderSize } from './pdfRenderProtocol'

describe('constrainedPdfRenderSize', () => {
  it('keeps normal Retina A4 previews at the requested pixels', () => {
    expect(constrainedPdfRenderSize(1591, 2059)).toEqual({ width: 1591, height: 2059, scaleFactor: 1 })
  })

  it('bounds oversized PDF canvases without changing their aspect ratio', () => {
    const size = constrainedPdfRenderSize(40_000, 20_000)
    expect(size.width).toBeLessThanOrEqual(8192)
    expect(size.height).toBeLessThanOrEqual(8192)
    expect(size.width * size.height).toBeLessThanOrEqual(32_000_000)
    expect(size.width / size.height).toBeCloseTo(2)
  })

  it.each([[40_000, 40_000], [20_000, 30_000], [8192.1, 3906.3], [Number.MAX_VALUE, Number.MAX_VALUE]])('keeps rounded dimensions within both budgets (%s × %s)', (width, height) => {
    const size = constrainedPdfRenderSize(width, height)
    expect(size.width).toBeGreaterThanOrEqual(1)
    expect(size.height).toBeGreaterThanOrEqual(1)
    expect(size.width).toBeLessThanOrEqual(8192)
    expect(size.height).toBeLessThanOrEqual(8192)
    expect(size.width * size.height).toBeLessThanOrEqual(32_000_000)
    expect(Number.isFinite(size.scaleFactor)).toBe(true)
  })

  it('preserves the exact budget boundary and normalizes invalid dimensions', () => {
    expect(constrainedPdfRenderSize(8000, 4000)).toEqual({ width: 8000, height: 4000, scaleFactor: 1 })
    expect(constrainedPdfRenderSize(Number.NaN, -1)).toEqual({ width: 1, height: 1, scaleFactor: 1 })
  })
})