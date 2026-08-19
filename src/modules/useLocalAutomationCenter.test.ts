import { describe, expect, it } from 'vitest'
import { LocalAutomationTrackParseError, parseLocalAutomationTracks } from './useLocalAutomationCenter'

describe('parseLocalAutomationTracks', () => {
  it('accepts explicit artist-title lines and tabular album data', () => {
    expect(parseLocalAutomationTracks('Daft Punk - Get Lucky\nTaylor Swift\tCruel Summer\tLover')).toEqual([
      { artist: 'Daft Punk', title: 'Get Lucky' },
      { artist: 'Taylor Swift', title: 'Cruel Summer', album: 'Lover' },
    ])
  })

  it('rejects ambiguous free-form text before a plan reaches the server', () => {
    expect(() => parseLocalAutomationTracks('Get Lucky')).toThrow(LocalAutomationTrackParseError)
  })

  it('keeps the UI batch cap aligned with the local Music adapter', () => {
    const lines = Array.from({ length: 101 }, (_, index) => `Artist ${index} - Track ${index}`).join('\n')
    expect(() => parseLocalAutomationTracks(lines)).toThrow('单个计划最多包含 100 首歌曲')
  })
})
