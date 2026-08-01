import { runImportImageWorker } from './importImageWorkerPool'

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
  try {
    const response = await runImportImageWorker({ type: 'batchAnalyzeImageRects', file, rects, trim }, Math.max(30_000, rects.length * 500))
    if (!response || response.type !== 'batchImageRectAnalysis' || !Array.isArray(response.analyses)) {
      throw new Error('图片批量采样返回异常')
    }
    const analyses = (response.analyses as Array<{ darkRatio?: number; trimRect?: WorkerCropRect; sourceIndex?: number }>)
      .map((analysis, index) => ({
        darkRatio: analysis.darkRatio,
        trimRect: analysis.trimRect,
        sourceIndex: analysis.sourceIndex ?? index,
      }))
    if (analyses.some((analysis) => typeof analysis.darkRatio !== 'number' || !analysis.trimRect)) {
      throw new Error('图片批量采样数据异常')
    }
    return analyses as Array<{ darkRatio: number; trimRect: WorkerCropRect; sourceIndex: number }>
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
  try {
    const response = await runImportImageWorker({
      type: 'batchSliceImage', file, rects, fileNamePrefix, fileNames, mimeType, quality, trim, skipBlank, blankDarkRatio: 0.006,
    }, Math.max(45_000, rects.length * 5_000))
    if (!response || response.type !== 'batchSlicedImage' || !Array.isArray(response.slices)) {
      throw new Error('图片批量切片返回异常')
    }
    const result = (response.slices as Array<{ blob?: Blob; fileName?: string; mimeType?: string; rect?: WorkerCropRect; sourceIndex?: number }>)
      .filter((slice) => slice.blob).map((slice) => ({
        blob: slice.blob as Blob,
        fileName: slice.fileName ?? fileNamePrefix,
        mimeType: slice.mimeType ?? (slice.blob as Blob).type,
        rect: slice.rect ?? rects[slice.sourceIndex ?? 0],
        sourceIndex: slice.sourceIndex ?? 0,
      }))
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
