import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as geometry from './documentImportCropGeometry'

// 执行实际入口的纯几何前段；既覆盖旧内联循环，也防止新 helper 未接入导入入口。
const source = readFileSync(new URL('../DocumentImportDialog.tsx', import.meta.url), 'utf8')
const start = source.indexOf('    const sliceHeight =', source.indexOf('async function slicePageByHeight('))
const end = source.indexOf('    const batchItems =', start)
// eslint-disable-next-line @typescript-eslint/no-implied-eval -- 仅执行仓库内固定的纯几何前段，验证实际入口且让同一回归能复现旧循环丢行。
const sliceRects = new Function('page', 'heightValue', 'MIN_CROP_SIZE', 'DEFAULT_AUTO_SLICE_HEIGHT', 'fixedHeightSliceRects',
  `${source.slice(start, end).replace(': CropRect[]', '')}\nreturn baseRects`) as (...args: unknown[]) => geometry.CropRect[]

describe('fixed-height import slicing', () => {
  it.each([1, 23, 24, 500, 501, 523, 524, 1001])('preserves every source row including a short %i-pixel page or tail', (height) => {
    const page = { width: 257, height }
    const helper = (geometry as unknown as Record<string, unknown>).fixedHeightSliceRects
    const rects = sliceRects(page, 500, geometry.MIN_CROP_SIZE, 500, helper)
    expect(rects.length).toBeGreaterThan(0)
    let bottom = 0
    for (const rect of rects) {
      expect(rect).toMatchObject({ x: 0, y: bottom, width: page.width })
      expect(rect.height).toBeGreaterThan(0)
      expect(rect.height).toBeLessThanOrEqual(500)
      bottom += rect.height
    }
    expect(bottom).toBe(page.height)
  })
})