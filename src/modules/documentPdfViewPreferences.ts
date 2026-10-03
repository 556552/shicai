import { readLocalStorageItem, writeLocalStorageItem } from './appRuntime'

export const PDF_VIEW_SCALE_PRESETS = [0.01, 0.05, 0.1, 0.14, 0.2, 0.3, 0.4, 0.5]
export const PDF_MIN_VIEW_SCALE = PDF_VIEW_SCALE_PRESETS[0]
export const PDF_MAX_VIEW_SCALE = 2.5
export const PDF_VIEW_SCALE_STEP = 0.05
const PDF_VIEW_SCALE_KEY = 'random-token-studio-pdf-view-scale'

// 首次按容器适宽；只记屏幕缩放，不把阅读偏好混入 PDF 输出倍率或裁剪坐标。
export function readPdfViewScale() {
  const stored = readLocalStorageItem(PDF_VIEW_SCALE_KEY)
  const value = Number(stored)
  return stored !== null && Number.isFinite(value) && value >= PDF_MIN_VIEW_SCALE && value <= PDF_MAX_VIEW_SCALE ? value : 1
}

export function writePdfViewScale(value: number) {
  writeLocalStorageItem(PDF_VIEW_SCALE_KEY, String(value))
}