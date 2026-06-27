import { describe, expect, it } from 'vitest'
import {
  ambientVisualStyle,
  buildGroupAmbientVisual,
  buildResultAmbientVisual,
  DEFAULT_AMBIENT_VISUAL,
  resolveAmbientImagePalette,
  withAmbientPalette,
} from './visualIdentity'

describe('visual identity helpers', () => {
  it('keeps unsafe runtime visual inputs from crashing ambient helpers', async () => {
    const throwingValue = {
      toString() {
        throw new Error('bad visual text')
      },
      valueOf() {
        throw new Error('bad visual number')
      },
    }
    const groupVisual = buildGroupAmbientVisual({
      id: throwingValue,
      name: throwingValue,
      itemCount: throwingValue,
      enabledCount: throwingValue,
      updatedAt: throwingValue,
    } as never, throwingValue as never)
    const resultVisual = buildResultAmbientVisual({
      groupName: throwingValue,
      resultText: throwingValue,
      resultCount: throwingValue,
      payload: {
        version: throwingValue,
        sequence: [throwingValue, 1],
        items: {
          1: { title: throwingValue, text: throwingValue, assetIds: [1] },
        },
        meta: { seed: throwingValue, poolHash: throwingValue },
      },
      assets: [{ id: 1, thumbnailUrl: '/thumb.png' }],
      sourceLabel: throwingValue,
    } as never)
    const paletteVisual = withAmbientPalette({
      key: throwingValue,
      title: throwingValue,
      sourceType: throwingValue,
      intensity: throwingValue,
      palette: throwingValue,
    } as never, throwingValue as never)

    expect(groupVisual.title).toBe('未命名素材库')
    expect(groupVisual.subtitle).toBe('0 可用 / 0 条素材')
    expect(resultVisual.title).toBe('随机结果')
    expect(resultVisual.artworkUrl).toBe('/thumb.png')
    expect(paletteVisual.title).toBe(DEFAULT_AMBIENT_VISUAL.title)
    const style = ambientVisualStyle({ palette: throwingValue } as never) as Record<string, string>
    expect(style['--ambient-primary']).toBe(
      DEFAULT_AMBIENT_VISUAL.palette.primarySoft,
    )
    await expect(resolveAmbientImagePalette(throwingValue as never)).resolves.toBeNull()
  })
})
