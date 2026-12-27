import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [1440, 320]) for (const theme of ['light', 'dark'] as const) {
  test(`knowledge storage actions and exam content retain their layout at ${width}px in ${theme}`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 1000 }, hasTouch: width < 500, reducedMotion: 'reduce', serviceWorkers: 'block' })
    try {
      await mockFeedbackApp(context)
      const page = await context.newPage()
      for (const module of ['knowledge', 'exam']) {
        await page.goto(`/?workspace=${module}`, { waitUntil: 'domcontentloaded' })
        await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
        const transfer = page.getByRole('region', { name: `${module === 'exam' ? '应试' : 'AI '}知识保存与备份` })
        await expect(transfer).toBeVisible()
        await expect(transfer.locator('details')).not.toHaveAttribute('open')
        expect((await transfer.boundingBox())!.height).toBeLessThan(80)
        if (module === 'knowledge' && width < 500) {
          const columns = await page.locator('.knowledge-stat-grid').evaluate(root => getComputedStyle(root).gridTemplateColumns.split(' ').length)
          expect(columns).toBe(2)
        }
        await transfer.locator('summary').click()
        await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
        const geometry = await transfer.evaluate((root) => {
          const actions = [...root.querySelectorAll('.local-knowledge-transfer-actions')]
          return actions.flatMap((group) => [...group.querySelectorAll('button')].map((button, index, buttons) => {
            const box = button.getBoundingClientRect()
            const previous = buttons[index - 1]?.getBoundingClientRect()
            return { left: box.left, right: box.right, height: box.height, gap: previous ? (Math.abs(previous.top - box.top) < 1 ? box.left - previous.right : box.top - previous.bottom) : null }
          }))
        })
        for (const action of geometry) {
          expect(action.left).toBeGreaterThanOrEqual(0)
          expect(action.right).toBeLessThanOrEqual(width)
          expect(action.height).toBeGreaterThanOrEqual(width < 500 ? 44 : 28)
          if (action.gap !== null) expect(action.gap).toBeGreaterThanOrEqual(7)
        }
        if (module === 'exam') {
          const filter = await page.locator('.exam-filterbar').boundingBox()
          const reader = await page.locator('.exam-reader-layout').boundingBox()
          expect(filter!.height).toBeLessThan(180)
          expect(reader!.y - (filter!.y + filter!.height)).toBeLessThanOrEqual(1)
          if (width > 1024) expect(reader!.y).toBeLessThan(700)
          await page.getByRole('searchbox', { name: '搜索应试知识库', exact: true }).fill('no-matching-knowledge-audit')
          await page.getByRole('searchbox', { name: '搜索应试知识库', exact: true }).press('Enter')
          await expect(page.locator('.exam-page')).toHaveAttribute('data-state', 'empty')
          const pageBox = await page.locator('.exam-page').boundingBox()
          expect((await transfer.boundingBox())!.width).toBeGreaterThan(pageBox!.width * 0.8)
        }
        await page.screenshot({ path: testInfo.outputPath(`${module}-${width}-${theme}.png`) })
      }
    } finally { await context.close() }
  })
}

for (const width of [320, 390]) for (const theme of ['light', 'dark'] as const) {
  test(`feedback navigation keeps all five labels visible at ${width}px in ${theme}`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 844 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' })
    try {
      await mockFeedbackApp(context)
      const page = await context.newPage()
      await page.goto('/?feedback=1', { waitUntil: 'domcontentloaded' })
      const tabs = page.getByRole('radiogroup', { name: '反馈训练区域' })
      await expect(tabs).toBeVisible()
      await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
      const radios = tabs.getByRole('radio')
      await expect(radios).toHaveCount(5)
      // 只检查按钮高度会漏掉外层轨道被压扁、标签实际不可见的情况。
      for (const fontSize of [32, 16]) {
        await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
        await expect.poll(() => tabs.evaluate(track => {
          const bounds = track.getBoundingClientRect()
          return Array.from(track.querySelectorAll('[role="radio"]')).every(button => {
            const box = button.getBoundingClientRect()
            const label = button.querySelector('span')!
            return box.left >= bounds.left && box.right <= bounds.right && box.height >= 44
              && box.top >= bounds.top && box.bottom <= bounds.bottom
              && label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1
          })
        })).toBe(true)
      }
      await radios.first().focus()
      await page.keyboard.press('End')
      await expect(radios.last()).toBeFocused()
      await page.keyboard.press('Home')
      await expect(radios.first()).toBeFocused()
      await page.screenshot({ path: testInfo.outputPath(`feedback-tabs-${width}-${theme}.png`) })
    } finally { await context.close() }
  })
}