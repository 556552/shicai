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
})