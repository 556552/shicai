import { describe, expect, it } from 'vitest'
import {
  createImageViewerState,
  imageViewerStepIndex,
  isImageViewerMaterialBoundary,
} from './imageViewerNavigation'
import type { PreviewImage } from './resultTypes'

function image(fileName: string, resultIndex?: number, src = `/${fileName}`): PreviewImage {
  return { fileName, resultIndex, src }
}

describe('image viewer navigation', () => {
  it('keeps the selected image accurate after unavailable images are filtered', () => {
    const images = [image('missing.png', 0, ''), image('selected.png', 0), image('next.png', 1)]
    expect(createImageViewerState(images, 1)).toEqual({ images: images.slice(1), index: 0 })
  })

  it('moves one image per step and respects both boundaries', () => {
    expect(imageViewerStepIndex(1, 4, -1)).toBe(0)
    expect(imageViewerStepIndex(1, 4, 1)).toBe(2)
    expect(imageViewerStepIndex(0, 4, -1)).toBe(-1)
    expect(imageViewerStepIndex(3, 4, 1)).toBe(-1)
  })

  it('marks only adjacent images from different result materials as boundaries', () => {
    const images = [image('1.png', 0), image('2.png', 0), image('3.png', 1), image('detail.png')]
    expect(isImageViewerMaterialBoundary(images, 0, 1)).toBe(false)
    expect(isImageViewerMaterialBoundary(images, 1, 2)).toBe(true)
    expect(isImageViewerMaterialBoundary(images, 2, 3)).toBe(false)
  })

  it('keeps malformed navigation inputs from crashing viewer helpers', () => {
    const unsafeValue = {
      valueOf() {
        throw new Error('bad index')
      },
    }

    expect(createImageViewerState(null as never, unsafeValue as never)).toBeNull()
    expect(createImageViewerState([null, image('ok.png')] as never, unsafeValue as never)?.index).toBe(0)
    expect(imageViewerStepIndex(unsafeValue as never, unsafeValue as never, 1)).toBe(-1)
    expect(isImageViewerMaterialBoundary(null as never, unsafeValue as never, 0)).toBe(false)
  })
})
