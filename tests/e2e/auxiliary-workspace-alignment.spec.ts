import { expect, test, type Locator } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function expectCompleteSegments(tabs: Locator) {
  const geometry = await tabs.evaluate((element) => {
    const track = element.getBoundingClientRect()
    return [...element.querySelectorAll('.native-segmented-option')].map((radio) => {
      const rect = radio.getBoundingClientRect(), label = radio.querySelector('span')!
      return { width: rect.width, right: rect.right - track.right, textOverflow: label.scrollWidth - label.clientWidth }
    })
  })
  for (const radio of geometry) {
    expect(radio.width).toBeGreaterThanOrEqual(44)
    expect(radio.right).toBeLessThanOrEqual(1)
    expect(radio.textOverflow).toBeLessThanOrEqual(1)
  }
}

test('learning and competition retain complete narrow large-text segments', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context, { data: { settings: { memoryEnabled: true } } })
  await context.route('**/api/load_config_templates', (route) => route.fulfill({ json: [] }))
  await context.route('**/api/load_learning_overview', (route) => route.fulfill({ json: {
    activeSession: null, dueReviews: [], recentSessions: [], skillStates: [],
    stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] },
  } }))
  await context.route('**/api/list_competition_runs', (route) => route.fulfill({ json: { items: [], hasMore: false } }))
  await page.setViewportSize({ width: 320, height: 740 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?workspace=memory')
  await page.getByRole('radio', { name: '练习', exact: true }).click()
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await expectCompleteSegments(page.locator('.learning-workspace-tabs'))
  const duration = page.locator('.learning-duration .native-segmented')
  await duration.scrollIntoViewIfNeeded()
  await expectCompleteSegments(duration)
  await duration.getByRole('radio', { name: '60分钟', exact: true }).click()
  await expect(duration.getByRole('radio', { name: '60分钟', exact: true })).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('learning-duration-320-large-text.png') })
  await page.goto('/?workspace=competition')
  const competition = page.getByRole('radiogroup', { name: '模拟竞争视图' })
  await expect(competition).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await competition.scrollIntoViewIfNeeded()
  await expectCompleteSegments(competition)
  await competition.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await expect(competition.getByRole('radio', { name: '模拟历史', exact: true })).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('competition-tabs-320-large-text.png') })
})

test('calendar result keeps complete pillars and time at 320px large text', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?workspace=bazi')
  await page.getByLabel('公历出生日期', { exact: true }).fill('2000-01-01')
  await page.getByRole('button', { name: '生成候选', exact: true }).click()
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  const result = page.locator('.bazi-candidate-detail')
  await expect(result).toBeVisible()
  const values = result.locator('.bazi-pillar strong, .bazi-interval-list p span')
  expect(await values.count()).toBeGreaterThanOrEqual(5)
  // 字号变化触发容器查询重排后，文字和干支本身都必须落在对应卡片内。
  await expect.poll(() => values.evaluateAll((elements) => Math.max(...elements.flatMap((element) => [
    element.scrollWidth - element.clientWidth,
    element.getBoundingClientRect().right - element.closest('.bazi-pillar, .bazi-interval-list')!.getBoundingClientRect().right,
  ])))).toBeLessThanOrEqual(1)
  await result.locator('.bazi-interval-list').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('calendar-result-320-large-text.png') })
})