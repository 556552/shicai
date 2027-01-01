import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const [width, height, fontSize] of [[900, 700, 16], [320, 844, 32], [768, 1024, 32], [844, 390, 16], [667, 375, 32]]) {
  test(`settings controls reflow within their panel at ${width}×${height} and ${fontSize}px type`, async ({ browser, baseURL }, info) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: width < 900, reducedMotion: 'reduce', serviceWorkers: 'block' })
    try {
      await mockFeedbackApp(context)
      // 只读布局验收隔离所有高级列表，不访问用户数据或真实备份。
      await context.route(/\/api\/(load_operation_journal|load_recycle_bin|list_managed_backups|load_object_versions|load_config_templates|list_auto_tag_rules|load_automation_tasks)$/, route => route.fulfill({ json: [] }))
      await context.route('**/api/load_tag_center', route => route.fulfill({ json: { tags: [], total: 0 } }))
      await context.route('**/api/load_analytics_report', route => route.fulfill({ json: {
        generatedAt: '2026-11-16T10:00:00Z', rangeDays: 90, materialGrowth: [], randomHits: [], tagUsage: [], quoteClicks: [], libraryPerformance: [],
        importSuccess: { totals: { status: null, sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 }, byStatus: [], trend: [] },
        memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } }, historyFrequency: { trend: [], byHour: [], byGroup: [] },
      } }))
      const page = await context.newPage()
      await page.goto('/?workspace=generator')
      await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20000 })
      if (await page.getByLabel('打开设置', { exact: true }).isVisible()) await page.getByLabel('打开设置', { exact: true }).click()
      else {
        await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
        await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^设置/ }).click()
      }
      const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
      await expect(dialog.locator('.system-settings-level-switch')).toBeVisible()
      await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await document.fonts.ready }, fontSize)
      if (width <= 780 || height <= 520) {
        // 标题可收缩，关闭按钮应留在同一行，分区切换独占下一行。
        const header = await dialog.locator('.system-settings-header').evaluate(element => {
          const title = element.querySelector('.system-settings-title')!.getBoundingClientRect()
          const close = element.querySelector(':scope > .native-icon-action')!.getBoundingClientRect()
          const levels = element.querySelector('.system-settings-level-switch')!.getBoundingClientRect()
          return { overlap: Math.min(title.bottom, close.bottom) - Math.max(title.top, close.top), closeLeft: close.left, titleRight: title.right, levelsTop: levels.top, rowBottom: Math.max(title.bottom, close.bottom) }
        })
        expect(header.overlap, 'close action remains beside the title').toBeGreaterThan(0)
        expect(header.closeLeft).toBeGreaterThanOrEqual(header.titleRight)
        expect(header.levelsTop).toBeGreaterThanOrEqual(header.rowBottom)
      }
      const menu = dialog.getByRole('combobox', { name: '基础设置分区', exact: true })
      if (await menu.isVisible()) await menu.selectOption('theme')
      else await dialog.getByRole('navigation', { name: '基础设置分区' }).getByRole('button', { name: '主题模式', exact: true }).click()
      // 首屏应能直接切换主题，无需先滚过系统状态摘要。
      await expect(dialog.getByRole('radiogroup', { name: '主题模式', exact: true })).toBeInViewport({ ratio: 1 })
      const assertLabels = async () => {
        const clipped = await dialog.locator('.native-segmented-option > span').evaluateAll(elements => elements.filter(element => element.clientWidth && (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1)).map(element => element.textContent))
        expect.soft(clipped, 'segmented labels remain complete').toEqual([])
      }
      await assertLabels()
      await dialog.getByRole('radio', { name: '高级', exact: true }).click()
      await expect(dialog.locator('.analytics-report-panel')).toBeVisible()
      const primary = dialog.locator('.system-settings-primary')
      const rule = dialog.locator('.tag-center-rule-form')
      await rule.scrollIntoViewIfNeeded()
      const outside = await rule.evaluate(element => {
        const bounds = element.getBoundingClientRect()
        return [...element.querySelectorAll('input,select,button')].filter(control => control.getBoundingClientRect().right > bounds.right + 1).map(control => control.textContent || control.getAttribute('aria-label'))
      })
      expect.soft(outside, 'tag rule fields and submit action fit their column').toEqual([])
      await page.screenshot({ path: info.outputPath('tag-rules.png') })
      const token = dialog.getByRole('textbox', { name: 'HTTP API token', exact: true })
      await token.scrollIntoViewIfNeeded()
      expect.soft((await token.boundingBox())!.width, 'API token is readable beside its actions').toBeGreaterThanOrEqual(120)
      await assertLabels()
      const clippedSelects = await dialog.locator('.automation-task-controls select, .release-policy-grid select').evaluateAll(elements => elements.filter(element => element.clientHeight < parseFloat(getComputedStyle(element).lineHeight)).map(element => element.closest('label')?.textContent))
      expect.soft(clippedSelects, 'advanced select height follows enlarged text').toEqual([])
      const backup = dialog.locator('.system-settings-governance .backup-panel').first()
      await backup.scrollIntoViewIfNeeded()
      const backupOverflow = await backup.evaluate(element => {
        const bounds = element.getBoundingClientRect()
        return [...element.querySelectorAll('button,input')].filter(control => control.getBoundingClientRect().right > bounds.right + 1 || control.scrollWidth > control.clientWidth + 1).map(control => control.textContent || control.getAttribute('aria-label'))
      })
      expect.soft(backupOverflow, 'backup actions remain visible and readable').toEqual([])
      const clippedChecks = await dialog.locator('.backup-policy-grid .native-checkbox, .analytics-privacy-controls .native-checkbox').evaluateAll(elements => elements.filter(element => element.scrollHeight > element.clientHeight + 1).map(element => element.textContent))
      expect.soft(clippedChecks, 'multiline checkbox labels keep their own row height').toEqual([])
      expect.soft(await primary.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'settings need no horizontal page scrolling').toBe(true)
      await backup.locator('.button-row > button').first().scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath('backup-actions.png') })
      await dialog.getByRole('radio', { name: '基础', exact: true }).focus()
      await page.keyboard.press('ArrowRight')
      await expect(dialog.getByRole('radio', { name: '个性化', exact: true })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    } finally { await context.close() }
  })
}