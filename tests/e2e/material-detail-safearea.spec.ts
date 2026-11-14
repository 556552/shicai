import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [390, 820, 1023]) {
  test(`material detail owns one safe-area inset in preview and reading at ${width}px`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await mockFeedbackApp(context)
    await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
    const loaded = page.waitForResponse('**/api/load_app_data')
    await page.goto('/')
    const data = await (await loaded).json()
    const item = data.items[0]
    await context.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false } }))
    await context.route('**/api/get_material_detail', (route) => route.fulfill({ json: { item, assets: [] } }))
    await context.route('**/api/get_reading_workspace', (route) => route.fulfill({ json: {
      itemId: item.id, textLength: item.value.length, insightsStale: false, annotations: [],
      state: { status: 'unread', progress: 0, positionOffset: 0, positionLabel: '', summary: '', reviewQuestions: [], insightsHash: null, lastReadAt: null, completedAt: null, updatedAt: null },
    } }))
    await page.addStyleTag({ content: ':root { --apple-safe-area-top: 59px; --apple-safe-area-bottom: 34px; --apple-safe-area-left: 7px; --apple-safe-area-right: 9px; }' })
    await page.locator('[data-material-group-id] .material-library-card-main').first().click()
    await page.locator('.material-library-dialog .material-display-button').first().click()
    const dialog = page.locator('.material-detail-dialog')
    await expect(dialog).toBeVisible()

    for (const mode of ['preview', 'reading'] as const) {
      if (mode === 'reading') {
        await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
        await expect(dialog.getByRole('region', { name: '阅读工作区' })).toBeVisible()
      }
      for (const top of [0, 59]) {
        // 真实 env 值在桌面引擎为零，通过同一公共变量验证安全区与无安全区两种几何。
        await page.evaluate(async (value) => {
          document.documentElement.style.setProperty('--apple-safe-area-top', `${value}px`)
          await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        }, top)
        const geometry = await dialog.evaluate((element) => {
          const header = element.querySelector<HTMLElement>('.material-detail-header')!
          const content = header.firstElementChild as HTMLElement
          const close = header.querySelector<HTMLElement>('[title="关闭"]')!
          const style = getComputedStyle(header)
          return { top: element.getBoundingClientRect().top, headerHeight: header.getBoundingClientRect().height,
            paddingTop: Number.parseFloat(style.paddingTop), paddingLeft: Number.parseFloat(style.paddingLeft), paddingRight: Number.parseFloat(style.paddingRight),
            contentTop: content.getBoundingClientRect().top, closeRight: close.getBoundingClientRect().right }
        })
        expect(geometry.top).toBe(0)
        expect(geometry.paddingTop).toBe(top + 8)
        expect(geometry.paddingLeft).toBe(19)
        expect(geometry.paddingRight).toBe(21)
        expect(geometry.contentTop).toBeGreaterThanOrEqual(top + 8)
        expect(geometry.headerHeight).toBeGreaterThanOrEqual((mode === 'reading' ? 99 : 83) + top)
        expect(geometry.closeRight).toBeLessThanOrEqual(width - 21)
      }
    }
    if (width === 390) await page.screenshot({ path: testInfo.outputPath('reading-safearea.png') })
    await dialog.getByRole('button', { name: '返回预览', exact: true }).click()
    await expect(dialog.getByRole('radio', { name: '预览', exact: true })).toBeFocused()
  })
}