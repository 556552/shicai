import { describe, expect, it } from 'vitest'
import { isInspectorKeyboardShortcut, viewportWidthBucket } from './useAppEnvironment'

describe('viewport width bucket', () => {
  it('keeps mobile and desktop state aligned at responsive boundaries', () => {
    expect(viewportWidthBucket(780)).toBe(0)
    expect(viewportWidthBucket(781)).toBe(781)
    expect(viewportWidthBucket(1023)).toBe(781)
    expect(viewportWidthBucket(1024)).toBe(1024)
  })

  it.each([
    [800, 500, 0], [920, 520, 0], [932, 430, 0], [956, 440, 0],
    [1023, 520, 0], [1024, 520, 1024], [932, 521, 781], [1023, 521, 781],
  ])('keeps %i × %i in the same responsive mode as CSS', (width, height, expected) => {
    expect(viewportWidthBucket(width, height)).toBe(expected)
  })

  it('lets width-only consumers match compact landscape row layouts', () => {
    const widthOnly = { compactLandscape: false }
    expect(viewportWidthBucket(780, 500, [781], widthOnly)).toBe(0)
    expect(viewportWidthBucket(800, 500, [781], widthOnly)).toBe(781)
    expect(viewportWidthBucket(1023, 520, [781], widthOnly)).toBe(781)
  })
})

describe('inspector keyboard shortcut', () => {
  it('uses Command/Control + Option + I without colliding with document import', () => {
    expect(isInspectorKeyboardShortcut({ altKey: true, ctrlKey: false, key: 'i', metaKey: true, shiftKey: false })).toBe(true)
    expect(isInspectorKeyboardShortcut({ altKey: false, ctrlKey: false, key: 'i', metaKey: true, shiftKey: true })).toBe(false)
  })
})
