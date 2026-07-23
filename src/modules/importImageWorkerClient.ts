type WorkerCropRect = {
  x: number
  y: number
  width: number
  height: number
}

type WorkerImageOutputFormat = 'image/webp' | 'image/jpeg' | 'image/png'

export async function batchAnalyzeImageRectsWithWorker(
  file: File,
  rects: WorkerCropRect[],
  trim: boolean,
) {
  if (!rects.length) return []
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null
  }
  try {
    const worker = new Worker(new URL('../importWorker.ts', import.meta.url), { type: 'module' })
    return await new Promise<Array<{ darkRatio: number; trimRect: WorkerCropRect; sourceIndex: number }>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('图片批量采样超时'))
      }, Math.max(30_000, rects.length * 500))
      worker.onmessage = (event: MessageEvent<{
        type: string
        analyses?: Array<{ darkRatio?: number; trimRect?: WorkerCropRect; sourceIndex?: number }>
        message?: string
      }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        if (event.data.type === 'error') {
          reject(new Error(event.data.message || '图片批量采样失败'))
          return
        }
        if (event.data.type !== 'batchImageRectAnalysis' || !Array.isArray(event.data.analyses)) {
          reject(new Error('图片批量采样返回异常'))
          return
        }
        const analyses = event.data.analyses.map((analysis, index) => ({
          darkRatio: analysis.darkRatio,
          trimRect: analysis.trimRect,
          sourceIndex: analysis.sourceIndex ?? index,
        }))
        if (analyses.some((analysis) => typeof analysis.darkRatio !== 'number' || !analysis.trimRect)) {
          reject(new Error('图片批量采样数据异常'))
          return
        }
        resolve(analyses as Array<{ darkRatio: number; trimRect: WorkerCropRect; sourceIndex: number }>)
      }
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error instanceof Error ? event.error : new Error(event.message || '图片批量采样失败'))
      }
      worker.postMessage({
        type: 'batchAnalyzeImageRects',
        file,
        rects,
        trim,
      })
    })
  } catch {
    return null
  }
}

export async function batchSliceImageWithWorker(
  file: File,
  rects: WorkerCropRect[],
  fileNamePrefix: string,
  mimeType: WorkerImageOutputFormat,
  quality: number,
  trim: boolean,
  skipBlank: boolean,
  fileNames?: string[],
) {
  if (!rects.length) return []
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return null
  }
  try {
    const worker = new Worker(new URL('../importWorker.ts', import.meta.url), { type: 'module' })
    const result = await new Promise<Array<{ blob: Blob; fileName: string; mimeType: string; rect: WorkerCropRect; sourceIndex: number }>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('图片批量切片超时'))
      }, Math.max(45_000, rects.length * 5_000))
      worker.onmessage = (event: MessageEvent<{
        type: string
        slices?: Array<{ blob?: Blob; fileName?: string; mimeType?: string; rect?: WorkerCropRect; sourceIndex?: number }>
        message?: string
      }>) => {
        window.clearTimeout(timer)
        worker.terminate()
        if (event.data.type === 'error') {
          reject(new Error(event.data.message || '图片批量切片失败'))
          return
        }
        if (event.data.type !== 'batchSlicedImage' || !Array.isArray(event.data.slices)) {
          reject(new Error('图片批量切片返回异常'))
          return
        }
        resolve(event.data.slices.filter((slice) => slice.blob).map((slice) => ({
          blob: slice.blob as Blob,
          fileName: slice.fileName ?? fileNamePrefix,
          mimeType: slice.mimeType ?? (slice.blob as Blob).type,
          rect: slice.rect ?? rects[slice.sourceIndex ?? 0],
          sourceIndex: slice.sourceIndex ?? 0,
        })))
      }
      worker.onerror = (event) => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(event.error instanceof Error ? event.error : new Error(event.message || '图片批量切片失败'))
      }
      worker.postMessage({
        type: 'batchSliceImage',
        file,
        rects,
        fileNamePrefix,
        fileNames,
        mimeType,
        quality,
        trim,
        skipBlank,
        blankDarkRatio: 0.006,
      })
    })
    return result.map((slice) => ({
      file: new File([slice.blob], withImageExtension(slice.fileName, slice.mimeType), { type: slice.mimeType }),
      rect: slice.rect,
      sourceIndex: slice.sourceIndex,
    }))
  } catch {
    return null
  }
}

function withImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp'
  const baseName = fileName.replace(/\.(png|jpe?g|webp)$/i, '')
  return `${baseName || 'image'}.${extension}`
}
