import { describe, expect, it } from 'vitest'
import {
  MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT,
  MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH,
  MATERIAL_DETAIL_OVERLAY_MIN_HEIGHT,
  MATERIAL_DETAIL_OVERLAY_MIN_WIDTH,
  normalizeResizableOverlayPreference,
  readResizableOverlayPreference,
  writeResizableOverlayPreference,
} from './resizableOverlayPreference'

class MemoryStorage {
  values = new Map<string, string>()
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

const defaults = {
  defaultWidth: MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH,
  defaultHeight: MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT,
  minWidth: MATERIAL_DETAIL_OVERLAY_MIN_WIDTH,
  minHeight: MATERIAL_DETAIL_OVERLAY_MIN_HEIGHT,
  maxWidth: 1800,
  maxHeight: 1000,
}

describe('resizable overlay preference', () => {
  it('falls back to public defaults for malformed storage', () => {
    expect(normalizeResizableOverlayPreference({ width: 'wide', height: -2, maximized: 'yes' }, defaults)).toEqual({
      width: MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH,
      height: MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT,
      customized: false,
      maximized: false,
    })
  })

  it('clamps a stored size to the current viewport and keeps maximize', () => {
    expect(normalizeResizableOverlayPreference({
      width: 4000,
      height: 2000,
      customized: true,
      maximized: true,
    }, defaults)).toEqual({
      width: 1800,
      height: 1000,
      customized: true,
      maximized: true,
    })
  })

  it('round-trips a valid preference without requiring storage', () => {
    const storage = new MemoryStorage()
    const saved = writeResizableOverlayPreference('overlay', {
      width: 1400,
      height: 900,
      customized: true,
      maximized: false,
    }, defaults, storage)
    expect(saved).toEqual({
      width: 1400,
      height: 900,
      customized: true,
      maximized: false,
    })
    expect(readResizableOverlayPreference('overlay', defaults, storage)).toEqual(saved)
    expect(readResizableOverlayPreference('overlay', defaults)).toEqual({
      width: MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH,
      height: MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT,
      customized: false,
      maximized: false,
    })
  })
})
