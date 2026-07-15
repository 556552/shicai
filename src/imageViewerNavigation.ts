import type { ImageViewerState, PreviewImage } from './resultTypes'

export function createImageViewerState(images: PreviewImage[], selectedIndex: number): ImageViewerState | null {
  const sourceImages = Array.isArray(images) ? images.filter((image): image is PreviewImage => Boolean(image && typeof image === 'object')) : []
  const safeSelectedIndex = Math.max(0, Math.floor(safeNumber(selectedIndex) ?? 0))
  const selectedImage = sourceImages[safeSelectedIndex]
  const availableImages = sourceImages.filter((image) => Boolean(image.src))
  if (!availableImages.length) return null
  const availableIndex = selectedImage ? availableImages.indexOf(selectedImage) : -1
  return {
    images: availableImages,
    index: availableIndex >= 0 ? availableIndex : Math.min(safeSelectedIndex, availableImages.length - 1),
  }
}

export function imageViewerStepIndex(currentIndex: number, total: number, direction: -1 | 1) {
  const safeIndex = Math.floor(safeNumber(currentIndex) ?? -1)
  const safeTotal = Math.max(0, Math.floor(safeNumber(total) ?? 0))
  const safeDirection = direction === -1 ? -1 : 1
  const nextIndex = safeIndex + safeDirection
  return nextIndex >= 0 && nextIndex < safeTotal ? nextIndex : -1
}

export function isImageViewerMaterialBoundary(
  images: PreviewImage[],
  previousIndex: number,
  currentIndex: number,
) {
  const sourceImages = Array.isArray(images) ? images : []
  const previousResultIndex = sourceImages[Math.floor(safeNumber(previousIndex) ?? -1)]?.resultIndex
  const currentResultIndex = sourceImages[Math.floor(safeNumber(currentIndex) ?? -1)]?.resultIndex
  return previousResultIndex !== undefined
    && currentResultIndex !== undefined
    && previousResultIndex !== currentResultIndex
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}
