import { describe, expect, it } from 'vitest'
import {
  ambientVisualStyle,
  buildGroupAmbientVisual,
  buildResultAmbientVisual,
  DEFAULT_AMBIENT_VISUAL,
  withAmbientPalette,
} from './visualIdentity'

describe('visual identity helpers', () => {
  it('keeps unsafe runtime visual inputs from crashing ambient visuals', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad visual text')
      },
      valueOf() {
        throw new Error('bad visual number')
      },
    }
    const unsafeAsset = {
      get id() {
        throw new Error('bad asset id')
      },
      get thumbnailUrl() {
        throw new Error('bad asset thumbnail')
      },
    }
    const unsafePayload = {
      get sequence() {
        throw new Error('bad sequence')
      },
      get items() {
        throw new Error('bad items')
      },
    }

    expect(buildGroupAmbientVisual({
      id: unsafeValue,
      name: unsafeValue,
      itemCount: unsafeValue,
      enabledCount: unsafeValue,
    } as never).title).toBe('未命名素材库')

    const resultVisual = buildResultAmbientVisual({
      groupName: unsafeValue,
      resultText: unsafeValue,
      resultCount: unsafeValue,
      payload: unsafePayload,
      assets: [unsafeAsset],
      sourceLabel: unsafeValue,
    } as never)
    expect(resultVisual.title).toBe('随机结果')
    expect(resultVisual.artworkUrl).toBeUndefined()

    const paletteVisual = withAmbientPalette({ key: unsafeValue, palette: unsafeValue } as never, {
      primary: unsafeValue,
      secondary: unsafeValue,
      accent: unsafeValue,
    } as never)
    expect(paletteVisual.key).toBe(`${DEFAULT_AMBIENT_VISUAL.key}:palette`)
    const style = ambientVisualStyle({ palette: unsafeValue } as never) as Record<string, string>
    expect(style['--ambient-primary']).toBe(
      DEFAULT_AMBIENT_VISUAL.palette.primarySoft,
    )
  })
})
