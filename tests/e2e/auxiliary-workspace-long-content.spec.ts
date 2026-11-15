import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const longTitle = 'W'.repeat(100)
const viewports = [{ width: 667, height: 375 }, { width: 844, height: 390 }]

test('long learning source titles stay inside their landscape status cards', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context, { data: { settings: { memoryEnabled: true } } })
  await context.route('**/api/load_config_templates', (route) => route.fulfill({ json: [] }))
  await context.route('**/api/load_learning_overview', (route) => route.fulfill({ json: {
    activeSession: null, dueReviews: [], recentSessions: [],
    skillStates: [{ sourceType: 'manual', sourceId: null, sourceTitle: longTitle, attemptCount: 3, masteryScore: 80, confidenceGap: 5, hintRate: 0, dominantError: null, recommendation: '下一轮练习继续核对依据。'.repeat(30) }],
    stats: { attemptCount: 3, averageScore: 80, completedSessions: 1, confidenceGap: 5, hintRate: 0, todayMinutes: 15, weakErrors: [] },
  } }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?workspace=memory')
  await page.getByRole('radio', { name: '进展', exact: true }).click()
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    const title = page.locator('.learning-skill-states article strong').first()
    await title.scrollIntoViewIfNeeded()
    await expect(title).toHaveText(longTitle)
    const bounds = await title.evaluate((element) => ({ titleOverflow: element.scrollWidth - element.clientWidth, cardOverflow: element.closest('article')!.scrollWidth - element.closest('article')!.clientWidth }))
    expect(bounds.titleOverflow).toBeLessThanOrEqual(1)
    expect(bounds.cardOverflow).toBeLessThanOrEqual(1)
    await page.screenshot({ path: testInfo.outputPath(`learning-long-title-${viewport.width}.png`) })
  }
})

test('long competition titles keep inline delete actions clear in landscape', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context)
  await context.route('**/api/list_competition_runs', (route) => route.fulfill({ json: { items: [{ id: 1, title: longTitle, userTotal: 80, maxTotal: 100, populationSize: 100, userRank: 5, exact: true, createdAt: '2026-11-16T00:00:00.000Z' }], hasMore: false } }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?workspace=competition')
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    const row = page.locator('.competition-history-list > li').first()
    await row.getByRole('button', { name: `删除模拟记录：${longTitle}`, exact: true }).click()
    const title = row.locator('strong')
    await expect(title).toHaveText(longTitle)
    // 名称必须完整换行；确认区仍在行内可见，不依靠横向拖动才能取消。
    const bounds = await row.evaluate((element) => {
      const title = element.querySelector('strong')!, actions = element.querySelector('.competition-actions')!
      return { titleOverflow: title.scrollWidth - title.clientWidth, rowOverflow: element.scrollWidth - element.clientWidth, titleRight: title.getBoundingClientRect().right, actionsLeft: actions.getBoundingClientRect().left }
    })
    expect(bounds.titleOverflow).toBeLessThanOrEqual(1)
    expect(bounds.rowOverflow).toBeLessThanOrEqual(1)
    expect(bounds.titleRight).toBeLessThanOrEqual(bounds.actionsLeft + 1)
    await row.getByRole('button', { name: '取消', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath(`competition-long-title-${viewport.width}.png`) })
    await row.getByRole('button', { name: '取消', exact: true }).click()
    await expect(row.getByRole('button', { name: `删除模拟记录：${longTitle}`, exact: true })).toBeVisible()
  }
})