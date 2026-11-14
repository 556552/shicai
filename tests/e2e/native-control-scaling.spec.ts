import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

// 隔离公共组件的实际DOM骨架，检验狭窄宿主，不受业务页面固定宽度掩盖。
const styles = ['apple-tokens', 'apple-controls', 'apple-primitives', 'apple-typography', 'apple-accessibility']
  .map((name) => readFileSync(new URL(`../../src/styles/${name}.css`, import.meta.url), 'utf8')).join('\n')

for (const fontSize of [16, 32]) test(`native labels and field accessories stay readable at ${fontSize}px root size`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const icon = '<svg width="16" height="16" aria-hidden="true"><path d="M2 8h12M8 2v12" stroke="currentColor"/></svg>'
  const content = `<main><button class="native-button native-button-plain" style="width:100%"><span class="native-button-icon">${icon}</span><span class="native-button-label">将当前学习结果保存到指定素材库</span></button><span class="native-field-shell"><span class="native-field-icon">${icon}</span><input class="native-text-field" value="120" aria-label="学习时长"><span class="native-field-trailing"><span>分钟</span></span></span></main>`
  await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles}*{box-sizing:border-box}html{font-size:${fontSize}px}body{margin:16px}main{display:grid;gap:24px;width:100%}</style>${content}`)
  const metrics = await page.locator('main').evaluate((root) => {
    const button = root.querySelector('button')!
    const label = button.querySelector('.native-button-label')!
    const icon = button.querySelector('svg')!.getBoundingClientRect()
    const field = root.querySelector('.native-field-shell')!
    const trailing = field.querySelector('.native-field-trailing')!
    const box = field.getBoundingClientRect(), tail = trailing.getBoundingClientRect()
    return { labelWidth: label.clientWidth, labelContentWidth: label.scrollWidth, iconWidth: icon.width,
      buttonHeight: button.getBoundingClientRect().height, labelHeight: label.getBoundingClientRect().height,
      fieldBottom: box.bottom, trailingBottom: tail.bottom, trailingTop: tail.top, fieldTop: box.top,
      overflow: document.documentElement.scrollWidth > innerWidth }
  })
  await page.screenshot({ path: testInfo.outputPath(`controls-${fontSize}.png`) })
  expect(metrics.labelContentWidth).toBeLessThanOrEqual(metrics.labelWidth + 1)
  // 浏览器矩形可能带亚像素浮点尾差，保持千分之一像素的尺寸精度。
  expect(metrics.iconWidth).toBeCloseTo(16, 3)
  expect(metrics.labelHeight).toBeLessThanOrEqual(metrics.buttonHeight)
  expect(metrics.trailingTop).toBeGreaterThanOrEqual(metrics.fieldTop - 0.001)
  expect(metrics.trailingBottom).toBeLessThanOrEqual(metrics.fieldBottom + 0.001)
  expect(metrics.overflow).toBe(false)
})