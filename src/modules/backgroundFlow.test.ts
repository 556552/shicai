import { afterEach, describe, expect, it, vi } from 'vitest'
import { flowPixelsFromImage } from './backgroundFlow'

afterEach(() => vi.unstubAllGlobals())

function withPixels(values: number[][], rejectOptions = false) {
  const data = new Uint8ClampedArray(values.flat())
  const context = { drawImage: vi.fn(), getImageData: () => ({ data }) }
  const getContext = vi.fn((_type: string, options?: Record<string, unknown>) => {
    if (rejectOptions && options?.colorSpace) throw new Error('unsupported color space')
    return context
  })
  const canvas = { width: 0, height: 0, getContext }
  vi.stubGlobal('document', { createElement: () => canvas })
  return canvas
}

const image = {} as HTMLImageElement

describe('background structure flow sampling', () => {
  it('does not create artificial edges from invisible RGB', () => {
    const values = [[255, 0, 0, 0], [0, 255, 0, 0], [0, 0, 255, 0], [255, 255, 255, 0]]
    const canvas = withPixels(values)
    expect(flowPixelsFromImage(image, 2, 'srgb')).toEqual({ pixels: new Uint8Array(16).fill(128), hasFlow: false })
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0)
  })

  it('weights translucent structure by visible coverage and preserves opaque results', () => {
    withPixels(Array.from({ length: 4 }, () => [255, 0, 0, 128]))
    const translucent = flowPixelsFromImage(image, 2, 'srgb')
    expect(translucent.hasFlow).toBe(true)
    expect(translucent.pixels[3]).toBe(Math.round(0.2126 * 128))
    expect(translucent.pixels[2]).toBe(Math.round(1.2 * 128))
    withPixels(Array.from({ length: 4 }, () => [255, 0, 0, 255]))
    const opaque = flowPixelsFromImage(image, 2, 'srgb')
    expect(opaque.pixels[3]).toBe(54)
    expect(opaque.pixels[2]).toBe(255)
  })

  it('retains structure analysis when legacy Canvas rejects optional color-space settings', () => {
    const canvas = withPixels(Array.from({ length: 4 }, () => [80, 80, 80, 255]), true)
    expect(flowPixelsFromImage(image, 2, 'p3').hasFlow).toBe(true)
    expect(canvas.getContext).toHaveBeenLastCalledWith('2d', { willReadFrequently: true })
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0)
  })
})