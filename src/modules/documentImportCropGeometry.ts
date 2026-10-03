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
  const x = clampNumber(Math.min(start.x, end.x), 0, page.width)
  const y = clampNumber(Math.min(start.y, end.y), 0, page.height)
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
  return {
    x: clampNumber(Math.round(rect.x * scaleX), 0, targetPage.width),
    y: clampNumber(Math.round(rect.y * scaleY), 0, targetPage.height),
    width: clampNumber(Math.round(rect.width * scaleX), MIN_CROP_SIZE, targetPage.width),
    height: clampNumber(Math.round(rect.height * scaleY), MIN_CROP_SIZE, targetPage.height),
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
