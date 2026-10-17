import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { FullscreenDynamicBackground } from './FullscreenDynamicBackground'
import type { BackgroundAsset } from './backgrounds'

describe('fullscreen background rendering policy', () => {
  it('uses the explicit style without retaining a conflicting profile class', () => {
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled renderStyle="image" />)
    expect(markup).toContain('render-style-image')
    expect(markup).not.toContain('render-style-appleAmbient')
  })

  it('respects an image static preset even when the global motion switch is on', () => {
    const asset = { motionPreset: 'still' } as BackgroundAsset
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={asset} motionEnabled />)
    expect(markup).toContain('motion-still')
    expect(markup).toContain('quality-static')
    expect(markup.match(/class="([^"]*)"/)?.[1].split(/\s+/)).not.toContain('motion-dynamic')
  })
})