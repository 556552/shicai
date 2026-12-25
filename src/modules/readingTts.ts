import { useSyncExternalStore } from 'react'
import { createReadingPlaybackProgress } from './readingPlaybackProgress'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { READING_PLAYBACK_STARTED_EVENT, READING_PLAYBACK_STOP_EVENT } from './readingPlaybackEvents'

export type ReadingTtsStatus = 'idle' | 'playing' | 'paused'

export type ReadingTtsSnapshot = {
  status: ReadingTtsStatus
  itemId: number | null
  currentOffset: number
  rate: number
  voiceUri: string
  supported: boolean
  title: string
  textLength: number
  progressError: string
}

const MAX_UTTERANCE_CHARS = 900
const MIN_UTTERANCE_CHARS = 260
const listeners = new Set<() => void>()
let snapshot: ReadingTtsSnapshot = {
  status: 'idle',
  itemId: null,
  currentOffset: 0,
  rate: 1,
  voiceUri: '',
  title: '',
  textLength: 0,
  progressError: '',
  supported: typeof window !== 'undefined' && 'speechSynthesis' in window,
}
let activeText = ''
let activeTitle = ''
let activeToken = 0
let pendingSeek = false
let segmentStart = 0
let activeScope = ''
let lastPosition: { itemId: number; offset: number } | null = null
let progressSession: ReturnType<typeof createReadingPlaybackProgress> | null = null

export function useReadingTts() {
  return useSyncExternalStore(subscribeReadingTts, readingTtsSnapshot, readingTtsSnapshot)
}

export function readingTtsSnapshot() {
  return snapshot
}

// 停止会清理播放快照，但最后一笔位置要覆盖自然结束的批处理与迟到的阅读面板加载。
export function readingPlaybackPosition(itemId: number) {
  return activeScope === offlineQueueScope() && lastPosition?.itemId === itemId ? lastPosition.offset : null
}

export function releaseStoppedReadingProgress(itemId: number) {
  if (snapshot.status !== 'idle' || lastPosition?.itemId !== itemId) return
  // 手动阅读已接管进度，旧失败不能再重试覆盖新位置；已发出的写入仍按共享队列完成。
  progressSession?.release(true)
  progressSession = null
  lastPosition = null
  updateSnapshot({ progressError: '' })
}

export function readingSpeechVoices() {
  if (!snapshot.supported) return []
  return window.speechSynthesis.getVoices()
}

export function recommendedReadingSpeechVoices(
  voices: SpeechSynthesisVoice[],
  language: string,
  selectedVoiceUri = '',
  limit = 12,
) {
  const normalizedLanguage = language.toLocaleLowerCase()
  const primaryLanguage = normalizedLanguage.split('-')[0]
  return [...voices]
    .sort((left, right) => voicePriority(left) - voicePriority(right) || left.name.localeCompare(right.name))
    .slice(0, Math.max(1, limit))

  function voicePriority(voice: SpeechSynthesisVoice) {
    if (voice.voiceURI === selectedVoiceUri) return -1
    const voiceLanguage = voice.lang.toLocaleLowerCase()
    if (voiceLanguage === normalizedLanguage) return 0
    if (voiceLanguage.split('-')[0] === primaryLanguage) return 1
    if (voice.default) return 2
    return 3
  }
}

export function playReadingText(options: {
  itemId: number
  text: string
  title?: string | null
  startOffset?: number
  rate?: number
  voiceUri?: string
}) {
  if (!snapshot.supported || !`${options.text ?? ''}`.trim()) return false
  if (activeText) progressSession?.finish(snapshot.currentOffset)
  progressSession?.release()
  activeScope = offlineQueueScope()
  activeText = speechFriendlyText(options.text)
  activeTitle = `${options.title ?? '阅读朗读'}`.trim() || '阅读朗读'
  const session = createReadingPlaybackProgress(options.itemId, activeText.length, (progressError) => {
    if (progressSession === session) updateSnapshot({ progressError })
  })
  progressSession = session
  activeToken += 1
  window.speechSynthesis.cancel()
  updateSnapshot({
    itemId: options.itemId,
    title: activeTitle,
    textLength: activeText.length,
    progressError: '',
    currentOffset: boundedOffset(options.startOffset ?? 0, activeText.length),
    rate: boundedRate(options.rate ?? snapshot.rate),
    voiceUri: `${options.voiceUri ?? snapshot.voiceUri}`,
    status: 'playing',
  })
  updateMediaSession()
  window.dispatchEvent(new Event(READING_PLAYBACK_STARTED_EVENT))
  speakNextSegment(activeToken)
  return true
}

export function pauseReadingText() {
  if (!snapshot.supported || snapshot.status !== 'playing' || !validReadingScope()) return
  window.speechSynthesis.pause()
  updateSnapshot({ status: 'paused' })
  progressSession?.update(snapshot.currentOffset, true)
  updateMediaSession()
}

export function resumeReadingText() {
  if (!snapshot.supported || snapshot.status !== 'paused' || !validReadingScope()) return
  window.speechSynthesis.resume()
  updateSnapshot({ status: 'playing' })
  if (pendingSeek) speakNextSegment(activeToken)
  updateMediaSession()
}

export function stopReadingText() {
  if (activeText) progressSession?.finish(snapshot.currentOffset)
  activeToken += 1
  if (snapshot.supported) window.speechSynthesis.cancel()
  pendingSeek = false
  activeText = ''
  updateSnapshot({ status: 'idle', itemId: null, currentOffset: 0 })
  updateMediaSession()
}

export function seekReadingText(offset: number) {
  if (!snapshot.supported || !activeText || !validReadingScope()) return
  const wasPaused = snapshot.status === 'paused'
  activeToken += 1
  window.speechSynthesis.cancel()
  // 暂停期间只记住新位置，等用户继续时再创建语音，避免短暂出声。
  pendingSeek = wasPaused
  updateSnapshot({ currentOffset: boundedOffset(offset, activeText.length) })
  if (wasPaused) progressSession?.update(snapshot.currentOffset, true)
  else speakNextSegment(activeToken)
}

export function configureReadingVoice(rate: number, voiceUri: string) {
  updateSnapshot({ rate: boundedRate(rate), voiceUri: `${voiceUri ?? ''}` })
  if (snapshot.itemId && activeText && snapshot.status !== 'idle') seekReadingText(snapshot.currentOffset)
}

function speakNextSegment(token: number) {
  if (token !== activeToken || !validReadingScope()) return
  if (!activeText || snapshot.currentOffset >= activeText.length) {
    stopReadingText()
    return
  }
  pendingSeek = false
  const range = nextSpeechRange(activeText, snapshot.currentOffset)
  segmentStart = range.start
  const utterance = new SpeechSynthesisUtterance(activeText.slice(range.start, range.end))
  utterance.rate = snapshot.rate
  utterance.lang = document.documentElement.lang || navigator.language || 'zh-CN'
  const voice = preferredVoice(snapshot.voiceUri)
  if (voice) utterance.voice = voice
  utterance.onboundary = (event) => {
    if (token !== activeToken || !validReadingScope()) return
    updateSnapshot({ currentOffset: Math.min(activeText.length, segmentStart + Math.max(0, event.charIndex)) })
  }
  utterance.onend = () => {
    if (token !== activeToken || !validReadingScope()) return
    updateSnapshot({ currentOffset: range.end })
    speakNextSegment(token)
  }
  utterance.onerror = (event) => {
    if (token !== activeToken || event.error === 'canceled' || event.error === 'interrupted') return
    stopReadingText()
  }
  window.speechSynthesis.speak(utterance)
}

function preferredVoice(voiceUri: string) {
  const voices = readingSpeechVoices()
  if (voiceUri) {
    const configured = voices.find((voice) => voice.voiceURI === voiceUri)
    if (configured) return configured
  }
  const language = (document.documentElement.lang || navigator.language || 'zh-CN').toLowerCase()
  return voices.find((voice) => voice.lang.toLowerCase() === language)
    ?? voices.find((voice) => voice.lang.toLowerCase().startsWith(language.split('-')[0]))
    ?? voices.find((voice) => voice.default)
    ?? voices[0]
}

function nextSpeechRange(text: string, offset: number) {
  const start = boundedOffset(offset, text.length)
  const maximumEnd = Math.min(text.length, start + MAX_UTTERANCE_CHARS)
  if (maximumEnd === text.length) return { start, end: maximumEnd }
  const candidate = text.slice(start + MIN_UTTERANCE_CHARS, maximumEnd)
  const boundary = Math.max(
    candidate.lastIndexOf('。'),
    candidate.lastIndexOf('！'),
    candidate.lastIndexOf('？'),
    candidate.lastIndexOf('\n'),
    candidate.lastIndexOf('. '),
  )
  return { start, end: boundary >= 0 ? start + MIN_UTTERANCE_CHARS + boundary + 1 : maximumEnd }
}

// 中文注释：仅把 Markdown 控制符替换为空格并保持字符串长度，TTS 位置仍可映射回原文。
function speechFriendlyText(value: string) {
  return `${value ?? ''}`.replace(/[*_#>`~|]/g, ' ')
}

function boundedOffset(value: number, length: number) {
  return Math.min(length, Math.max(0, Math.floor(Number(value) || 0)))
}

function boundedRate(value: number) {
  return Math.min(2, Math.max(0.5, Number(value) || 1))
}

function updateSnapshot(patch: Partial<ReadingTtsSnapshot>) {
  snapshot = { ...snapshot, ...patch }
  if (patch.currentOffset !== undefined && activeText) {
    if (snapshot.itemId !== null) lastPosition = { itemId: snapshot.itemId, offset: snapshot.currentOffset }
    progressSession?.update(snapshot.currentOffset)
  }
  listeners.forEach((listener) => listener())
}

function subscribeReadingTts(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function updateMediaSession() {
  if (!('mediaSession' in navigator)) return
  try {
    navigator.mediaSession.metadata = activeText
      ? new MediaMetadata({ title: activeTitle, artist: '蓍蔡阅读', album: '文档朗读' })
      : null
    navigator.mediaSession.playbackState = snapshot.status === 'idle' ? 'none' : snapshot.status
    navigator.mediaSession.setActionHandler('play', resumeReadingText)
    navigator.mediaSession.setActionHandler('pause', pauseReadingText)
    navigator.mediaSession.setActionHandler('stop', stopReadingText)
    navigator.mediaSession.setActionHandler('seekbackward', () => seekReadingText(snapshot.currentOffset - 300))
    navigator.mediaSession.setActionHandler('seekforward', () => seekReadingText(snapshot.currentOffset + 300))
  } catch {
    // 某些 WebView 只暴露部分 Media Session 能力，朗读本身仍可继续。
  }
}

export function retryReadingProgress() {
  progressSession?.retry()
}

function validReadingScope() {
  if (activeScope === offlineQueueScope()) return true
  clearReadingSession()
  return false
}

function clearReadingSession() {
  progressSession?.cancel()
  progressSession = null
  lastPosition = null
  stopReadingText()
  updateSnapshot({ title: '', textLength: 0, progressError: '' })
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // 登出或切换数据库立即终止旧音频和在途进度，不能把同 ID 素材串到新数据集。
  window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, clearReadingSession)
  window.addEventListener(READING_PLAYBACK_STOP_EVENT, stopReadingText)
}
