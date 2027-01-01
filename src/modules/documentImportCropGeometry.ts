import type { CSSProperties } from 'react'
import { clampNumber } from './documentImportPreviewSupport'

export type PdfPageImage = {
  id: string
  sourceId: string
  sourceFileName: string
  file: File
  pageNumber: number
  previewUrl: string
  renderScale?: number
  requestedScale?: number
  width: number
  height: number
}

export type CropRect = {
  x: number
  y: number
  width: number
  height: number
}

export const MIN_CROP_SIZE = 24

export function imagePoint(
  event: Pick<PointerEvent, 'clientX' | 'clientY'>,
  image: HTMLImageElement,
  page: PdfPageImage,
) {
  const bounds = image.getBoundingClientRect()
  const x = ((event.clientX - bounds.left) / bounds.width) * page.width
  const y = ((event.clientY - bounds.top) / bounds.height) * page.height
  return {
    x: clampNumber(x, 0, page.width),
    y: clampNumber(y, 0, page.height),
  }
}

export function cropOverlayStyleFor(page: PdfPageImage | null, rect: CropRect | null): CSSProperties | null {
  if (!page || !rect) return null
  return {
    left: `${(rect.x / page.width) * 100}%`,
    top: `${(rect.y / page.height) * 100}%`,
    width: `${(rect.width / page.width) * 100}%`,
    height: `${(rect.height / page.height) * 100}%`,
  }
}

export function cropPreviewFrameStyleFor(page: PdfPageImage | null, rect: CropRect | null): CSSProperties | undefined {
  if (!page || !rect) return undefined
  return { aspectRatio: `${Math.max(1, Math.round(rect.width))} / ${Math.max(1, Math.round(rect.height))}` }
}

export function cropPreviewImageStyleFor(page: PdfPageImage | null, rect: CropRect | null): CSSProperties | undefined {
  if (!page || !rect) return undefined
  return {
    width: `${(page.width / Math.max(1, rect.width)) * 100}%`,
    height: `${(page.height / Math.max(1, rect.height)) * 100}%`,
    transform: `translate(-${(rect.x / page.width) * 100}%, -${(rect.y / page.height) * 100}%)`,
    transformOrigin: 'top left',
  }
}

export function normalizeCropRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
  page: PdfPageImage,
): CropRect {
  const x = clampNumber(Math.round(Math.min(start.x, end.x)), 0, Math.max(0, page.width - 1))
  const y = clampNumber(Math.round(Math.min(start.y, end.y)), 0, Math.max(0, page.height - 1))
  const right = clampNumber(Math.max(start.x, end.x), 0, page.width)
  const bottom = clampNumber(Math.max(start.y, end.y), 0, page.height)
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(right - x)),
    height: Math.max(1, Math.round(bottom - y)),
  }
}

export function scaleCropRect(rect: CropRect, sourcePage: PdfPageImage, targetPage: PdfPageImage): CropRect {
  const scaleX = targetPage.width / Math.max(1, sourcePage.width)
  const scaleY = targetPage.height / Math.max(1, sourcePage.height)
  const x = clampNumber(Math.round(rect.x * scaleX), 0, Math.max(0, targetPage.width - 1))
  const y = clampNumber(Math.round(rect.y * scaleY), 0, Math.max(0, targetPage.height - 1))
  // 最小裁剪尺寸不能越过目标图片的剩余区域，尤其是缩小后的窄边与小图。
  return {
    x,
    y,
    width: clampNumber(Math.round(rect.width * scaleX), Math.min(MIN_CROP_SIZE, targetPage.width - x), targetPage.width - x),
    height: clampNumber(Math.round(rect.height * scaleY), Math.min(MIN_CROP_SIZE, targetPage.height - y), targetPage.height - y),
  }
}

export function roundCropRect(rect: CropRect): CropRect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  }
}

/** 固定高度切片覆盖全部源行；最后不足交互最小尺寸的尾条也不能静默丢弃。 */
export function fixedHeightSliceRects(page: Pick<PdfPageImage, 'width' | 'height'>, sliceHeight: number): CropRect[] {
  if (!Number.isSafeInteger(page.width) || !Number.isSafeInteger(page.height) || page.width <= 0 || page.height <= 0) return []
  const height = Math.max(1, Math.round(Number.isFinite(sliceHeight) ? sliceHeight : page.height))
  const rects: CropRect[] = []
  for (let y = 0; y < page.height; y += height) {
    rects.push({ x: 0, y, width: page.width, height: Math.min(height, page.height - y) })
  }
  return rects
}

export function mergeNearbySliceRects(rects: CropRect[], pageHeight: number, maximumGap = 36) {
  const sorted = rects
    .filter((rect) => rect.height >= MIN_CROP_SIZE)
    .sort((left, right) => left.y - right.y)
  const merged: CropRect[] = []
  for (const rect of sorted) {
    const last = merged.at(-1)
    if (last && rect.y - (last.y + last.height) <= maximumGap) {
      const bottom = Math.min(pageHeight, Math.max(last.y + last.height, rect.y + rect.height))
      last.height = Math.round(bottom - last.y)
      continue
    }
    merged.push({ ...rect })
  }
  return merged
}
