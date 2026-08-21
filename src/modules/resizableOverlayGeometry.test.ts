import { describe, expect, it } from 'vitest'
import {
  applyResizableOverlayDelta,
  applyResizableOverlayKeyboard,
  clampResizableOverlaySize,
  resizableOverlayViewportMax,
} from './resizableOverlayGeometry'

const bounds = {
  minWidth: 720,
  minHeight: 420,
  maxWidth: 1800,
  maxHeight: 1000,
}

describe('resizable overlay geometry', () => {
  it('clamps to the current viewport instead of a fixed pixel ceiling', () => {
    expect(resizableOverlayViewportMax(16, { width: 2560, height: 1440 })).toEqual({
      maxWidth: 2528,
      maxHeight: 1408,
    })
    expect(clampResizableOverlaySize({ width: 4000, height: 2000 }, {
      minWidth: 720,
      minHeight: 420,
      maxWidth: 2528,
      maxHeight: 1408,
    })).toEqual({ width: 2528, height: 1408 })
  })

  it('prefers fitting a short viewport over the configured minimum', () => {
    expect(clampResizableOverlaySize({ width: 1120, height: 760 }, {
      minWidth: 720,
      minHeight: 420,
      maxWidth: 1048,
      maxHeight: 368,
    })).toEqual({ width: 1048, height: 368 })
  })

  it('grows a centered overlay from the opposite edge', () => {
    const start = { width: 1120, height: 760 }
    expect(applyResizableOverlayDelta('e', start, { dx: 80, dy: 0 }, bounds)).toEqual({ width: 1200, height: 760 })
    expect(applyResizableOverlayDelta('w', start, { dx: -80, dy: 0 }, bounds)).toEqual({ width: 1200, height: 760 })
    expect(applyResizableOverlayDelta('s', start, { dx: 0, dy: 40 }, bounds)).toEqual({ width: 1120, height: 800 })
    expect(applyResizableOverlayDelta('n', start, { dx: 0, dy: -40 }, bounds)).toEqual({ width: 1120, height: 800 })
    expect(applyResizableOverlayDelta('se', start, { dx: 50, dy: 30 }, bounds)).toEqual({ width: 1170, height: 790 })
    expect(applyResizableOverlayDelta('nw', start, { dx: 40, dy: 20 }, bounds)).toEqual({ width: 1080, height: 740 })
  })

  it('maps keyboard steps onto the focused edge', () => {
    const start = { width: 1120, height: 760 }
    expect(applyResizableOverlayKeyboard('se', start, 'ArrowRight', bounds, 12)).toEqual({ width: 1132, height: 760 })
    expect(applyResizableOverlayKeyboard('se', start, 'ArrowDown', bounds, 12)).toEqual({ width: 1120, height: 772 })
    expect(applyResizableOverlayKeyboard('w', start, 'ArrowLeft', bounds, 12)).toEqual({ width: 1132, height: 760 })
    expect(applyResizableOverlayKeyboard('se', start, 'Home', bounds)).toEqual({ width: 720, height: 420 })
    expect(applyResizableOverlayKeyboard('se', start, 'End', bounds)).toEqual({ width: 1800, height: 1000 })
    expect(applyResizableOverlayKeyboard('se', start, 'Enter', bounds)).toBeNull()
  })
})
