import { describe, expect, it } from 'vitest'
import { recommendedReadingSpeechVoices } from './readingTts'

function voice(name: string, lang: string, defaultVoice = false): SpeechSynthesisVoice {
  return {
    default: defaultVoice,
    lang,
    localService: true,
    name,
    voiceURI: name,
  }
}

describe('recommended reading speech voices', () => {
  it('keeps the selected voice and prioritizes the document language', () => {
    const voices = [
      voice('other', 'en-US'),
      voice('zh-tw', 'zh-TW'),
      voice('system-default', 'en-US', true),
      voice('zh-cn', 'zh-CN'),
      voice('selected', 'fr-FR'),
    ]

    expect(recommendedReadingSpeechVoices(voices, 'zh-CN', 'selected', 4).map((item) => item.voiceURI)).toEqual([
      'selected',
      'zh-cn',
      'zh-tw',
      'system-default',
    ])
  })

  it('always returns at least one recommendation when voices are available', () => {
    expect(recommendedReadingSpeechVoices([voice('first', 'en-US')], 'zh-CN', '', 0)).toHaveLength(1)
  })
})
