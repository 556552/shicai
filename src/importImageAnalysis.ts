import type { CropRect } from './modules/documentImportCropGeometry'

/** Worker 与主线程共用可见像素判空/裁边；透明区按白色纸面合成，不能把隐藏 RGB 当成正文。 */
export function analyzeImagePixels(pixels: ArrayLike<number>, sampleWidth: number, sampleHeight: number, rect: CropRect, trim: boolean) {
  let dark = 0
  let minX = sampleWidth, minY = sampleHeight, maxX = 0, maxY = 0
  for (let y = 0; y < sampleHeight; y += 1) {
    for (let x = 0; x < sampleWidth; x += 1) {
      const offset = (y * sampleWidth + x) * 4
      const gray = 255 + ((pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 3 - 255) * pixels[offset + 3] / 255
      if (gray >= 245) continue
      dark += 1
      if (trim) {
        minX = Math.min(minX, x); minY = Math.min(minY, y)
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
      }
    }
  }
  let trimRect = rect
  if (trim && minX <= maxX && minY <= maxY) {
    const pad = 8
    const scaleX = rect.width / sampleWidth, scaleY = rect.height / sampleHeight
    // padding 只扩到本次选区边缘，避免主线程回退误带入相邻题目。
    const left = Math.max(rect.x, Math.round(rect.x + (minX - pad) * scaleX))
    const top = Math.max(rect.y, Math.round(rect.y + (minY - pad) * scaleY))
    const right = Math.min(rect.x + rect.width, Math.round(rect.x + (maxX + 1 + pad) * scaleX))
    const bottom = Math.min(rect.y + rect.height, Math.round(rect.y + (maxY + 1 + pad) * scaleY))
    trimRect = { x: left, y: top, width: right - left, height: bottom - top }
  }
  return { darkRatio: dark / Math.max(1, sampleWidth * sampleHeight), trimRect }
}