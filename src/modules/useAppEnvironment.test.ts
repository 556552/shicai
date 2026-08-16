import { describe, expect, it } from 'vitest'
import { isInspectorKeyboardShortcut, viewportWidthBucket } from './useAppEnvironment'

describe('viewport width bucket', () => {
  it('keeps mobile and desktop state aligned at responsive boundaries', () => {
    expect(viewportWidthBucket(780)).toBe(0)
    expect(viewportWidthBucket(781)).toBe(781)
    expect(viewportWidthBucket(1023)).toBe(781)
    expect(viewportWidthBucket(1024)).toBe(1024)
  })

  it('keeps compact landscape devices in the same mobile mode as CSS', () => {
    expect(viewportWidthBucket(800, 500)).toBe(0)
    expect(viewportWidthBucket(920, 520)).toBe(0)
    expect(viewportWidthBucket(921, 520)).toBe(781)
    expect(viewportWidthBucket(920, 521)).toBe(781)
  })

  it('lets width-only consumers match compact landscape row layouts', () => {
    const widthOnly = { compactLandscape: false }
    expect(viewportWidthBucket(780, 500, [781], widthOnly)).toBe(0)
    expect(viewportWidthBucket(800, 500, [781], widthOnly)).toBe(781)
    expect(viewportWidthBucket(920, 520, [781], widthOnly)).toBe(781)
  })
})

describe('inspector keyboard shortcut', () => {
  it('uses Command/Control + Option + I without colliding with document import', () => {
    expect(isInspectorKeyboardShortcut({ altKey: true, ctrlKey: false, key: 'i', metaKey: true, shiftKey: false })).toBe(true)
    expect(isInspectorKeyboardShortcut({ altKey: false, ctrlKey: false, key: 'i', metaKey: true, shiftKey: true })).toBe(false)
  })
})
