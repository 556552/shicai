import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('memory settings retain export recovery and rule-template save protection', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context, { data: { memory: {
    dayCounts: [], dueReviews: [], upcomingReviews: [],
    summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 1, totalReviews: 0 },
  } } })
  await context.route('**/api/load_learning_overview', (route) => route.fulfill({ json: {
    activeSession: null, recentSessions: [],
    stats: { todayMinutes: 0, completedSessions: 0, attemptCount: 0, averageScore: 0, confidenceGap: 0, hintRate: 0, weakErrors: [] },
  } }))
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'memory'))
  const loaded = page.waitForResponse('**/api/load_app_data')
  await context.route('**/api/load_app_resources', async (route) => {
    const data = await (await loaded).json()
    const slices: Record<string, unknown> = {
      memory: { memory: data.memory }, settings: { settings: data.settings, presets: data.presets },
      materials: { activeGroupId: data.activeGroupId, groups: data.groups, items: data.items, materialPage: data.materialPage },
    }
    const names = route.request().postDataJSON().resources as string[]
    await route.fulfill({ json: { resources: Object.fromEntries(names.map(name => [name, slices[name] ?? {}])), versions: Object.fromEntries(names.map(name => [name, 1])) } })
  })
  await page.goto('/')
  const data = await (await loaded).json()
  await page.getByRole('radio', { name: '进展', exact: true }).click()
  const entry = page.getByRole('button', { name: /^复习设置/ })
  await entry.click()
  const settings = page.getByRole('dialog', { name: '复习设置', exact: true })
  await expect(settings).toBeVisible()
  const unusedSpace = await settings.locator('.native-dialog-body').evaluate(body => body.getBoundingClientRect().bottom - body.lastElementChild!.getBoundingClientRect().bottom)
  expect(unusedSpace, 'review settings end with their actions instead of a fixed-height blank').toBeLessThanOrEqual(20)
  // 维护动作随容器换行；窄屏和大字仍能纵向滚到最后一项。
  for (const [width, height, size] of [[390, 844, 16], [320, 844, 32], [667, 375, 32]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, size)
    const body = settings.locator('.native-dialog-body')
    await body.evaluate(element => { element.scrollTop = element.scrollHeight; element.scrollLeft = 0 })
    await page.screenshot({ path: info.outputPath(`memory-settings-actions-${width}-${size}.png`) })
    expect.soft(await body.evaluate(element => element.scrollWidth - element.clientWidth), 'maintenance actions stay within the dialog').toBeLessThanOrEqual(1)
    const exportAction = settings.getByRole('button', { name: '导出复习结果', exact: true })
    await exportAction.scrollIntoViewIfNeeded()
    await expect(exportAction).toBeInViewport({ ratio: 1 })
    await exportAction.click({ trial: true })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '16px' })

  let exportAttempts = 0
  let releaseExport: () => void = () => undefined
  const exportGate = new Promise<void>((resolve) => { releaseExport = resolve })
  await context.route('**/api/export_memory_reviews', async (route) => {
    exportAttempts += 1
    if (exportAttempts === 1) {
      await exportGate
      await route.fulfill({ status: 400, json: { error: '复习导出暂时失败，请重试' } })
    } else await route.fulfill({ json: { fileName: 'reviews.json', content: '[]' } })
  })
  await settings.getByRole('button', { name: '导出复习结果', exact: true }).click()
  await expect(settings).toHaveAttribute('data-dialog-busy', 'true')
  await expect(settings.getByRole('button', { name: '重算记忆权重', exact: true })).toBeDisabled()
  await expect(settings.getByRole('button', { name: '复习规则', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(settings).toBeVisible()
  releaseExport()
  await expect(page.getByText('复习导出暂时失败，请重试', { exact: false }).first()).toBeVisible()
  await expect(settings.getByRole('button', { name: '导出复习结果', exact: true })).toBeEnabled()
  const downloaded = page.waitForEvent('download')
  await settings.getByRole('button', { name: '导出复习结果', exact: true }).click()
  expect((await downloaded).suggestedFilename()).toBe('reviews.json')
  expect(exportAttempts).toBe(2)

  await settings.getByRole('button', { name: '复习规则', exact: true }).click()
  const rules = page.getByRole('dialog', { name: '复习规则', exact: true })
  let releaseSave: () => void = () => undefined
  const saveGate = new Promise<void>((resolve) => { releaseSave = resolve })
  const writes: Array<Record<string, unknown>> = []
  await context.route('**/api/save_app_settings', async (route) => {
    const savedSettings = route.request().postDataJSON().settings
    writes.push(savedSettings)
    await saveGate
    Object.assign(data.settings, savedSettings)
    await route.fulfill({ json: data })
  })
  await rules.getByRole('button', { name: '强化模板', exact: true }).click()
  await expect(rules).toHaveAttribute('data-dialog-busy', 'true')
  await expect(rules.getByRole('button', { name: '标准模板', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(rules).toBeVisible()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ memoryMaxDailyReviews: 120, memoryAlgorithmMode: 'intensive', memoryDesiredRetention: 0.93 })
  releaseSave()
  await expect(rules.getByRole('combobox', { name: '复习算法', exact: true })).toHaveValue('intensive')
  await expect(rules.getByRole('combobox', { name: '目标记忆率', exact: true })).toHaveValue('0.93')
  await expect(rules.getByRole('button', { name: '标准模板', exact: true })).toBeEnabled()
  await rules.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(rules).toBeHidden()
  await expect(entry).toBeFocused()
})