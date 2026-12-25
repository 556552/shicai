import { performSensoryFeedback } from './sensoryFeedback'

let audioContext: AudioContext | null = null

function getAudioContext() {
  if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return null
  try {
    if (!audioContext || audioContext.state === 'closed') audioContext = new window.AudioContext()
    return audioContext
  } catch {
    return null
  }
}

/** 在用户点击开关时解锁浏览器音频，确保稍后归零时能够播放。 */
export async function prepareTimerAlertSound() {
  const context = getAudioContext()
  if (!context) return false
  try {
    if (context.state === 'suspended') await context.resume()
    return context.state === 'running'
  } catch {
    return false
  }
}

export async function playTimerAlertSound() {
  const context = getAudioContext()
  if (!context || !await prepareTimerAlertSound()) return false
  const startedAt = context.currentTime
  for (const [index, frequency] of [660, 880].entries()) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const toneStart = startedAt + index * 0.22
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, toneStart)
    gain.gain.exponentialRampToValueAtTime(0.14, toneStart + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, toneStart + 0.16)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(toneStart)
    oscillator.stop(toneStart + 0.18)
  }
  return true
}

export function performTimerAlertHaptics() {
  performSensoryFeedback('success')
}
