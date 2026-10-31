import { afterEach, describe, expect, it, vi } from 'vitest'
import { imageRectAnalysis, trimImageFileRect } from './modules/documentImportImageProcessing'
import { normalizeCropRect, scaleCropRect, type PdfPageImage } from './modules/documentImportCropGeometry'

vi.mock('./modules/importImageWorkerPool', () => ({ runImportImageWorker: vi.fn().mockRejectedValue(new Error('no worker')) }))

afterEach(() => vi.unstubAllGlobals())

function pixels(width: number, height: number, sample: (x: number, y: number) => number[]) {
  return new Uint8ClampedArray(Array.from({ length: width * height }, (_, i) => sample(i % width, Math.floor(i / width))).flat())
}

function canvasEnvironment(sample: (x: number, y: number) => number[]) {
  class Canvas {
    width: number
    height: number
    constructor(width = 0, height = 0) { this.width = width; this.height = height }
    getContext() {
      return { drawImage() {}, getImageData: () => ({ data: pixels(this.width, this.height, sample) }) }
    }
    convertToBlob() { return Promise.resolve(new Blob(['slice'], { type: 'image/png' })) }
  }
  vi.stubGlobal('OffscreenCanvas', Canvas)
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 400, height: 400, close: vi.fn() }))
  vi.stubGlobal('document', { createElement: () => new Canvas() })
  vi.stubGlobal('Image', class {
    onload?: () => void
    set src(_value: string) { queueMicrotask(() => this.onload?.()) }
  })
}

async function workerRequest(type: string, extra: Record<string, unknown>) {
  vi.resetModules()
  let listener: (event: { data: unknown }) => void = () => {}
  const result = new Promise<Record<string, unknown>>((resolve) => {
    vi.stubGlobal('self', { addEventListener: (_type: string, next: typeof listener) => { listener = next }, postMessage: resolve })
  })
  await import('./importWorker')
  listener({ data: { type, file: new File(['page'], 'page.png', { type: 'image/png' }), ...extra } })
  return result
}

const rect = { x: 100, y: 200, width: 32, height: 32 }
const file = new File(['page'], 'page.png', { type: 'image/png' })

describe('image analysis uses visible pixels and stays within the selection', () => {
  it.each([[0, 0, 0, 0], [0, 0, 0, 1], [255, 0, 0, 0]])('treats transparent and nearly transparent pixels as blank (%j)', async (r, g, b, a) => {
    canvasEnvironment(() => [r, g, b, a])
    expect(await workerRequest('analyzeImageRect', { rect, trim: true })).toMatchObject({ type: 'imageRectAnalysis', darkRatio: 0, trimRect: rect })
    const batch = await workerRequest('batchAnalyzeImageRects', { rects: [rect], trim: true })
    expect(batch.analyses).toEqual([{ sourceIndex: 0, darkRatio: 0, trimRect: rect }])
    const slices = await workerRequest('batchSliceImage', { rects: [rect], trim: true, skipBlank: true })
    expect(slices.slices).toEqual([])
    expect(await imageRectAnalysis(file, 'blob:test', rect, false)).toMatchObject({ darkRatio: 0 })
  })

  it('honors trim and keeps padding inside the selected rectangle in Worker and fallback paths', async () => {
    canvasEnvironment((x, y) => x === 0 && y === 0 ? [0, 0, 0, 255] : [0, 0, 0, 0])
    const expected = { x: 100, y: 200, width: 9, height: 9 }
    expect(await workerRequest('analyzeImageRect', { rect, trim: true })).toMatchObject({ darkRatio: 1 / 1024, trimRect: expected })
    expect(await imageRectAnalysis(file, 'blob:test', rect, true)).toMatchObject({ darkRatio: 1 / 1024, trimRect: expected })
    expect(await trimImageFileRect(file, 'blob:test', rect)).toEqual(expected)
  })

  it('keeps fallback trim padding inside an opaque crop even without Worker support', async () => {
    canvasEnvironment((x, y) => x === 0 && y === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255])
    expect(await trimImageFileRect(file, 'blob:test', rect)).toEqual({ x: 100, y: 200, width: 9, height: 9 })
  })

  it('returns the requested fallback trim analysis rather than blank statistics alone', async () => {
    canvasEnvironment(() => [255, 255, 255, 255])
    expect(await imageRectAnalysis(file, 'blob:test', rect, true)).toMatchObject({ darkRatio: 0, trimRect: rect })
  })

  it('reports unavailable Worker sampling so callers can use the main-thread fallback', async () => {
    canvasEnvironment(() => [255, 255, 255, 255])
    vi.stubGlobal('OffscreenCanvas', class { getContext() { return null } })
    expect(await workerRequest('analyzeImageRect', { rect, trim: true })).toMatchObject({ type: 'error' })
    expect(await workerRequest('batchAnalyzeImageRects', { rects: [rect], trim: true })).toMatchObject({ type: 'error' })
    expect(await imageRectAnalysis(file, 'blob:test', rect, true)).toMatchObject({ darkRatio: 0, trimRect: rect })
  })

  it('retains visible translucent content and ordinary opaque image contrast', async () => {
    canvasEnvironment(() => [0, 0, 0, 128])
    expect(await workerRequest('analyzeImageRect', { rect, trim: false })).toMatchObject({ darkRatio: 1 })
    expect(await imageRectAnalysis(file, 'blob:test', rect, false)).toMatchObject({ darkRatio: 1 })
  })
})

describe('crop rectangles remain inside destination images', () => {
  const page = (width: number, height: number) => ({ width, height }) as PdfPageImage
  it('keeps a border click and a fractional drag within the last pixel', () => {
    expect(normalizeCropRect({ x: 100, y: 80 }, { x: 100, y: 80 }, page(100, 80))).toEqual({ x: 99, y: 79, width: 1, height: 1 })
    expect(normalizeCropRect({ x: 99.6, y: 79.6 }, { x: 100, y: 80 }, page(100, 80))).toEqual({ x: 99, y: 79, width: 1, height: 1 })
  })

  it('caps scaled minimum crop size by the available image area', () => {
    const scaled = scaleCropRect({ x: 90, y: 70, width: 10, height: 10 }, page(100, 80), page(20, 16))
    expect(scaled).toEqual({ x: 18, y: 14, width: 2, height: 2 })
    expect(scaleCropRect({ x: 100, y: 80, width: 1, height: 1 }, page(100, 80), page(1, 1))).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })
})