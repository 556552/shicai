import { expect, type Page } from '@playwright/test'

/** 沿用真实触摸/指针唤醒行为，不禁用产品的工具栏自动隐藏。 */
export async function revealFullscreenControls(page: Page) {
  const fullscreen = page.locator('.result-fullscreen')
  const more = fullscreen.getByRole('button', { name: '更多结果操作', exact: true })
  if (!(await more.isVisible())) {
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await fullscreen.tap({ position: { x: 8, y: 8 } })
    else await fullscreen.hover({ position: { x: 8, y: 8 } })
  }
  await expect(more).toBeVisible()
}