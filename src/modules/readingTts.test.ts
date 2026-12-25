import { describe, expect, it, vi } from 'vitest'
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
  it('defers seeking and voice changes until paused speech resumes', async () => {
    const speechSynthesis = { speak: vi.fn(), cancel: vi.fn(), resume: vi.fn(), pause: vi.fn(), getVoices: () => [] }
    vi.stubGlobal('window', Object.assign(new EventTarget(), { speechSynthesis }))
    vi.stubGlobal('document', { documentElement: { lang: 'zh-CN' } })
    vi.stubGlobal('SpeechSynthesisUtterance', class {
      text: string
      constructor(text: string) { this.text = text }
    })
    vi.resetModules()
    vi.doMock('./readingPlaybackProgress', () => ({ createReadingPlaybackProgress: () => ({ update: vi.fn(), finish: vi.fn(), release: vi.fn() }) }))
    try {
      const tts = await import('./readingTts')
      tts.playReadingText({ itemId: 1, text: '第一段第二段' })
      tts.pauseReadingText()
      tts.seekReadingText(3)
      tts.configureReadingVoice(1.25, '')
      expect(tts.readingTtsSnapshot().status).toBe('paused')
      expect(speechSynthesis.speak).toHaveBeenCalledOnce()
      tts.resumeReadingText()
      expect(speechSynthesis.speak).toHaveBeenLastCalledWith(expect.objectContaining({ text: '第二段', rate: 1.25 }))
      tts.stopReadingText()
    } finally {
      vi.doUnmock('./readingPlaybackProgress')
      vi.unstubAllGlobals()
      vi.resetModules()
    }
  })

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
