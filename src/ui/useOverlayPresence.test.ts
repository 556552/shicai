import { describe, expect, it } from 'vitest'
import { overlayPresenceForOpen, settleOverlayPresence } from './useOverlayPresence'

describe('overlay presence', () => {
  it('keeps a closed overlay present until its exit settles', () => {
    const closing = overlayPresenceForOpen({ open: true, closing: false }, false)
    expect(closing).toEqual({ open: false, closing: true })
    expect(settleOverlayPresence(closing)).toEqual({ open: false, closing: false })
  })

  it('cancels a pending exit when the overlay reopens', () => {
    expect(overlayPresenceForOpen({ open: false, closing: true }, true)).toEqual({ open: true, closing: false })
  })
})
