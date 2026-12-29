import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('素材操作菜单在视口缩放和恢复后仍可见', async ({ context, page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await mockFeedbackApp(context)
  await page.goto('/')
  await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  await page.locator('[data-material-group-id] .material-library-card-main').first().click()
  const library = page.locator('.material-library-dialog-overlay')
  await library.locator('.material-row-menu-anchor').first().evaluate((element) => {
    Object.assign((element as HTMLElement).style, { position: 'fixed', left: '8px', top: '450px', zIndex: '10' })
  })
  await library.getByRole('button', { name: '更多素材操作', exact: true }).first().click()
  const menu = library.getByRole('group', { name: '素材操作', exact: true })
  await expect(menu).toBeVisible()
  for (const phase of ['before', 'zoom', 'restore']) {
    if (phase !== 'before') await page.evaluate((zoom) => {
      const viewport = window.visualViewport!
      if (zoom) Object.defineProperties(viewport, {
        width: { configurable: true, value: 180 },
        offsetLeft: { configurable: true, value: 40 },
        scale: { configurable: true, value: 2 },
      })
      else for (const key of ['width', 'offsetLeft', 'scale']) Reflect.deleteProperty(viewport, key)
      viewport.dispatchEvent(new Event('resize'))
    }, phase === 'zoom')
    await expect.poll(() => menu.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      const viewport = window.visualViewport!
      return rect.width > 0 && rect.height > 0 && rect.left >= viewport.offsetLeft - 1 &&
        rect.right <= viewport.offsetLeft + viewport.width + 1 && rect.top >= viewport.offsetTop - 1 &&
        rect.bottom <= viewport.offsetTop + viewport.height + 1
    }), { message: phase }).toBe(true)
    if (phase === 'restore') await expect.poll(() => menu.evaluate((element) => element.getBoundingClientRect().left)).toBeLessThan(40)
  }
})
