/**
 * Pure Web Audio API ambient soundscape generator.
 * Zero external audio assets required; synthesized in real-time.
 */

export type AmbientSoundType = 'rain' | 'ocean' | 'fireplace'

let audioCtx: AudioContext | null = null
let currentType: AmbientSoundType | null = null
let masterGain: GainNode | null = null
let noiseNode: AudioNode | null = null
let filterNode: BiquadFilterNode | null = null

function getAudioContext(): AudioContext {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    audioCtx = new AudioContextClass()
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined)
  }
  return audioCtx
}

function createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const bufferSize = ctx.sampleRate * 2
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
  const output = buffer.getChannelData(0)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0

  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1
    b0 = 0.99886 * b0 + white * 0.0555179
    b1 = 0.99332 * b1 + white * 0.0750759
    b2 = 0.96900 * b2 + white * 0.1538520
    b3 = 0.86650 * b3 + white * 0.3104856
    b4 = 0.55000 * b4 + white * 0.5329522
    b5 = -0.7616 * b5 - white * 0.0168980
    output[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
    output[i] *= 0.11
    b6 = white * 0.115926
  }

  return buffer
}

export function startAmbientSound(type: AmbientSoundType = 'rain', volume = 0.5): boolean {
  try {
    const ctx = getAudioContext()
    stopAmbientSound()

    masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(volume, ctx.currentTime)

    const buffer = createPinkNoiseBuffer(ctx)
    const noiseSource = ctx.createBufferSource()
    noiseSource.buffer = buffer
    noiseSource.loop = true

    filterNode = ctx.createBiquadFilter()

    if (type === 'rain') {
      filterNode.type = 'lowpass'
      filterNode.frequency.setValueAtTime(800, ctx.currentTime)
    } else if (type === 'ocean') {
      filterNode.type = 'bandpass'
      filterNode.frequency.setValueAtTime(400, ctx.currentTime)
      filterNode.Q.setValueAtTime(1.2, ctx.currentTime)
    } else {
      // Fireplace
      filterNode.type = 'lowpass'
      filterNode.frequency.setValueAtTime(450, ctx.currentTime)
    }

    noiseSource.connect(filterNode)
    filterNode.connect(masterGain)
    masterGain.connect(ctx.destination)

    noiseSource.start(0)
    noiseNode = noiseSource
    currentType = type
    return true
  } catch {
    return false
  }
}

export function setAmbientVolume(volume: number): void {
  if (masterGain && audioCtx) {
    masterGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), audioCtx.currentTime)
  }
}

export function stopAmbientSound(): void {
  if (noiseNode) {
    try {
      (noiseNode as AudioBufferSourceNode).stop()
      noiseNode.disconnect()
    } catch {
      // Already stopped
    }
    noiseNode = null
  }
  if (masterGain) {
    masterGain.disconnect()
    masterGain = null
  }
  currentType = null
}

export function getActiveAmbientSound(): AmbientSoundType | null {
  return currentType
}
