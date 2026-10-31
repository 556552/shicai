import { afterEach, describe, expect, it, vi } from 'vitest'
import { cropImageFileFromPage } from './modules/documentImportImageProcessing'

vi.mock('./modules/importImageWorkerPool', () => ({ runImportImageWorker: vi.fn().mockRejectedValue(new Error('no worker')) }))
afterEach(() => vi.unstubAllGlobals())

function canvasEnvironment() {
  const canvases: Array<{ encoded: boolean; operations: unknown[] }> = []
  class Canvas {
    width: number
    height: number
    encoded = false
    operations: unknown[] = []
    constructor(width = 0, height = 0) { this.width = width; this.height = height; canvases.push(this) }
    getContext() {
      const operations = this.operations
      return {
        fillStyle: '',
        fillRect(x: number, y: number, width: number, height: number) { operations.push(['fill', this.fillStyle, x, y, width, height]) },
        drawImage() { operations.push(['draw']) },
        getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) }),
      }
    }
    convertToBlob({ type }: { type: string }) { this.encoded = true; return Promise.resolve(new Blob(['image'], { type })) }
    toBlob(callback: (blob: Blob) => void, type: string) { this.encoded = true; callback(new Blob(['image'], { type })) }
  }
  vi.stubGlobal('OffscreenCanvas', Canvas)
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 32, height: 32, close: vi.fn() }))
  vi.stubGlobal('document', { createElement: () => new Canvas() })
  vi.stubGlobal('Image', class { onload?: () => void; set src(_value: string) { queueMicrotask(() => this.onload?.()) } })
  return canvases
}

async function workerRequest(type: string, mimeType: string) {
  vi.resetModules()
  let listener: (event: { data: unknown }) => void = () => {}
  const result = new Promise<Record<string, unknown>>((resolve) => {
    vi.stubGlobal('self', { addEventListener: (_type: string, next: typeof listener) => { listener = next }, postMessage: resolve })
  })
  await import('./importWorker')
  const rect = { x: 0, y: 0, width: 32, height: 32 }
  listener({ data: { type, mimeType, file: new File(['source'], 'alpha.png', { type: 'image/png' }), rect, rects: [rect], trim: false, skipBlank: false } })
  return result
}

describe.each(['cropImage', 'batchSliceImage', 'fallback'])('crop output transparency (%s)', (mode) => {
  it.each(['image/jpeg', 'image/png', 'image/webp'] as const)('only flattens the paper background for %s', async (mimeType) => {
    const canvases = canvasEnvironment()
    if (mode === 'fallback') {
      await cropImageFileFromPage(new File(['source'], 'alpha.png', { type: 'image/png' }), 'blob:test',
        { x: 0, y: 0, width: 32, height: 32 }, 'result', mimeType, 0.9)
    } else {
      expect((await workerRequest(mode, mimeType)).type).not.toBe('error')
    }
    const encoded = canvases.filter((canvas) => canvas.encoded)
    expect(encoded).toHaveLength(1)
    expect(encoded[0].operations).toEqual(mimeType === 'image/jpeg'
      ? [['fill', 'white', 0, 0, 32, 32], ['draw']] : [['draw']])
  })
})