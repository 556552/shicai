import type { ImageOutputFormat } from '../documentImportPresets'
import type { CropRect } from './documentImportCropGeometry'
import { runImportImageWorker } from './importImageWorkerPool'
import { withImageExtension } from './documentImportPreviewSupport'

export async function cropImageFileFromPage(
  sourceFile: File,
  fallbackUrl: string,
  rect: CropRect,
  fileName: string,
  mimeType: ImageOutputFormat,
  quality: number,
) {
  const workerFile = await cropImageFileWithWorker(sourceFile, rect, fileName, mimeType, quality)
  if (workerFile) return workerFile
  return cropImageFile(fallbackUrl, rect, fileName, mimeType, quality)
}

export async function trimImageFileRect(file: File, fallbackUrl: string, rect: CropRect) {
  const workerResult = await analyzeImageRectWithWorker(file, rect, true)
  return workerResult?.trimRect ?? trimImageRect(fallbackUrl, rect)
}

export async function isBlankImageFileRect(file: File, fallbackUrl: string, rect: CropRect) {
  const stats = await imageRectAnalysis(file, fallbackUrl, rect, false)
  return stats.darkRatio < 0.006
}

export async function imageRectAnalysis(file: File, fallbackUrl: string, rect: CropRect, trim: boolean) {
  const workerResult = await analyzeImageRectWithWorker(file, rect, trim)
  return workerResult ?? await imageRectStats(fallbackUrl, rect)
}

export function canvasToImageBlob(
  canvas: HTMLCanvasElement,
  mimeType: ImageOutputFormat = 'image/webp',
  quality = 0.9,
) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob)
          return
        }
        canvas.toBlob(
          (fallback) => {
            if (fallback) resolve(fallback)
            else reject(new Error('无法生成图片切片'))
          },
          'image/png',
        )
      },
      mimeType,
      quality,
    )
  })
}

async function cropImageFile(
  sourceUrl: string,
  rect: CropRect,
  fileName: string,
  mimeType: ImageOutputFormat,
  quality: number,
) {
  const image = await loadImage(sourceUrl)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(rect.width))
  canvas.height = Math.max(1, Math.round(rect.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法创建裁剪画布')
  context.drawImage(
    image,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  const blob = await canvasToImageBlob(canvas, mimeType, quality)
  return new File([blob], withImageExtension(fileName, blob.type), { type: blob.type })
}

async function cropImageFileWithWorker(
  file: File,
  rect: CropRect,
  fileName: string,
  mimeType: ImageOutputFormat,
  quality: number,
) {
  try {
    const response = await runImportImageWorker({ type: 'cropImage', file, rect, fileName, mimeType, quality }, 45_000)
    if (!response || response.type !== 'croppedImage' || !(response.blob instanceof Blob)) {
      throw new Error('图片裁剪返回异常')
    }
    const result = {
      blob: response.blob,
      fileName: typeof response.fileName === 'string' ? response.fileName : fileName,
      mimeType: typeof response.mimeType === 'string' ? response.mimeType : response.blob.type,
    }
    return new File([result.blob], withImageExtension(result.fileName, result.mimeType), {
      type: result.mimeType,
    })
  } catch {
    return null
  }
}

async function analyzeImageRectWithWorker(file: File, rect: CropRect, trim: boolean) {
  try {
    const response = await runImportImageWorker({ type: 'analyzeImageRect', file, rect, trim }, 30_000)
    if (!response || response.type !== 'imageRectAnalysis' || typeof response.darkRatio !== 'number' || !response.trimRect) {
      throw new Error('图片采样返回异常')
    }
    return { darkRatio: response.darkRatio, trimRect: response.trimRect as CropRect }
  } catch {
    return null
  }
}

function loadImage(sourceUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法读取裁剪图片'))
    image.src = sourceUrl
  })
}

async function trimImageRect(sourceUrl: string, rect: CropRect) {
  const image = await loadImage(sourceUrl)
  const sampleWidth = Math.min(260, Math.max(1, Math.round(rect.width)))
  const sampleHeight = Math.min(260, Math.max(1, Math.round(rect.height)))
  const canvas = document.createElement('canvas')
  canvas.width = sampleWidth
  canvas.height = sampleHeight
  const context = canvas.getContext('2d')
  if (!context) return rect
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, sampleWidth, sampleHeight)
  const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
  let minX = sampleWidth
  let minY = sampleHeight
  let maxX = 0
  let maxY = 0
  for (let y = 0; y < sampleHeight; y += 1) {
    for (let x = 0; x < sampleWidth; x += 1) {
      const offset = (y * sampleWidth + x) * 4
      const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
      if (gray < 245) {
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }
  }
  if (minX > maxX || minY > maxY) return rect
  const pad = 8
  const scaleX = rect.width / sampleWidth
  const scaleY = rect.height / sampleHeight
  return {
    x: Math.max(0, Math.round(rect.x + (minX - pad) * scaleX)),
    y: Math.max(0, Math.round(rect.y + (minY - pad) * scaleY)),
    width: Math.min(rect.width, Math.round((maxX - minX + 1 + pad * 2) * scaleX)),
    height: Math.min(rect.height, Math.round((maxY - minY + 1 + pad * 2) * scaleY)),
  }
}

async function imageRectStats(sourceUrl: string, rect: CropRect) {
  const image = await loadImage(sourceUrl)
  const sampleWidth = Math.min(120, Math.max(1, Math.round(rect.width)))
  const sampleHeight = Math.min(120, Math.max(1, Math.round(rect.height)))
  const canvas = document.createElement('canvas')
  canvas.width = sampleWidth
  canvas.height = sampleHeight
  const context = canvas.getContext('2d')
  if (!context) return { darkRatio: 1 }
  context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, sampleWidth, sampleHeight)
  const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data
  let dark = 0
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const gray = (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3
    if (gray < 245) dark += 1
  }
  return { darkRatio: dark / Math.max(1, pixels.length / 4) }
}
