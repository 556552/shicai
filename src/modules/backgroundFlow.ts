import type { BackgroundRenderProfile } from './backgroundColorPipeline'

type ManagedCanvasColorSpace = 'srgb' | 'display-p3'

function managedCanvasColorSpace(colorSpace: BackgroundRenderProfile['colorSpace']): ManagedCanvasColorSpace {
  return colorSpace === 'p3' ? 'display-p3' : 'srgb'
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

// 图像结构只在换图时采样一次；此结果作为小纹理参与连续流动，不参与逐帧 CPU 计算。
export function flowPixelsFromImage(
  image: HTMLImageElement,
  flowSize: number,
  colorSpace: BackgroundRenderProfile['colorSpace'],
) {
  const neutral = new Uint8Array(flowSize * flowSize * 4).fill(128)
  for (let index = 3; index < neutral.length; index += 4) neutral[index] = 128
  const canvas = document.createElement('canvas')
  canvas.width = flowSize
  canvas.height = flowSize
  try {
    const context = managed2dContext(canvas, colorSpace)
    if (!context) return { pixels: neutral, hasFlow: false }
    context.drawImage(image, 0, 0, flowSize, flowSize)
    const data = context.getImageData(0, 0, flowSize, flowSize).data
    const lumas = new Float32Array(flowSize * flowSize)
    const chromas = new Float32Array(flowSize * flowSize)
    const hues = new Float32Array(flowSize * flowSize)
    let coverage = 0
    for (let index = 0; index < lumas.length; index += 1) {
      const offset = index * 4
      // 结构只来自可见覆盖；半透明纹理降低贡献，全透明 RGB 不形成虚假边缘。
      const alpha = data[offset + 3] / 255
      coverage += alpha
      const red = data[offset] / 255 * alpha
      const green = data[offset + 1] / 255 * alpha
      const blue = data[offset + 2] / 255 * alpha
      lumas[index] = 0.2126 * red + 0.7152 * green + 0.0722 * blue
      chromas[index] = Math.max(red, green, blue) - Math.min(red, green, blue)
      hues[index] = hueUnit(red, green, blue)
    }
    if (coverage === 0) return { pixels: neutral, hasFlow: false }
    const output = new Uint8Array(flowSize * flowSize * 4)
    for (let y = 0; y < flowSize; y += 1) {
      for (let x = 0; x < flowSize; x += 1) {
        const index = y * flowSize + x
        const leftIndex = y * flowSize + Math.max(0, x - 1)
        const rightIndex = y * flowSize + Math.min(flowSize - 1, x + 1)
        const topIndex = Math.max(0, y - 1) * flowSize + x
        const bottomIndex = Math.min(flowSize - 1, y + 1) * flowSize + x
        const lumaDx = lumas[rightIndex] - lumas[leftIndex]
        const lumaDy = lumas[bottomIndex] - lumas[topIndex]
        const chromaDx = chromas[rightIndex] - chromas[leftIndex]
        const chromaDy = chromas[bottomIndex] - chromas[topIndex]
        const hueDx = hueDelta(hues[rightIndex], hues[leftIndex])
        const hueDy = hueDelta(hues[bottomIndex], hues[topIndex])
        const edgeX = lumaDx * 0.62 + chromaDx * 0.24 + hueDx * chromas[index] * 0.42
        const edgeY = lumaDy * 0.62 + chromaDy * 0.24 + hueDy * chromas[index] * 0.42
        const tangentX = -edgeY
        const tangentY = edgeX
        const radialX = (x / Math.max(1, flowSize - 1) - 0.5) * 0.18
        const radialY = (y / Math.max(1, flowSize - 1) - 0.5) * 0.18
        const length = Math.hypot(tangentX + radialX, tangentY + radialY) || 1
        const flowX = (tangentX + radialX) / length
        const flowY = (tangentY + radialY) / length
        const edgeEnergy = clamp(Math.hypot(edgeX, edgeY) * 3.4 + chromas[index] * 1.2, 0, 1)
        const offset = index * 4
        output[offset] = Math.round((flowX * 0.5 + 0.5) * 255)
        output[offset + 1] = Math.round((flowY * 0.5 + 0.5) * 255)
        output[offset + 2] = Math.round(edgeEnergy * 255)
        output[offset + 3] = Math.round(lumas[index] * 255)
      }
    }
    return { pixels: output, hasFlow: true }
  } catch {
    return { pixels: neutral, hasFlow: false }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

function managed2dContext(canvas: HTMLCanvasElement, colorSpace: BackgroundRenderProfile['colorSpace']) {
  const settings = {
    willReadFrequently: true,
    colorSpace: managedCanvasColorSpace(colorSpace),
  } as CanvasRenderingContext2DSettings & { colorSpace?: ManagedCanvasColorSpace }
  try {
    const context = canvas.getContext('2d', settings)
    if (context) return context
  } catch { /* 旧版 Canvas 拒绝色域选项时仍可进行普通结构采样。 */ }
  return canvas.getContext('2d', { willReadFrequently: true })
}

function hueUnit(red: number, green: number, blue: number) {
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  if (delta <= 0.0001) return 0
  if (max === red) return (((green - blue) / delta + 6) % 6) / 6
  if (max === green) return ((blue - red) / delta + 2) / 6
  return ((red - green) / delta + 4) / 6
}

function hueDelta(right: number, left: number) {
  const delta = right - left
  if (delta > 0.5) return delta - 1
  if (delta < -0.5) return delta + 1
  return delta
}