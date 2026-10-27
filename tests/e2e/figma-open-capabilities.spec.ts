import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import type { OpenCapabilitySettings } from '../../src/modules/openCapabilitiesTypes'

test('Figma webhook event filters preserve typed separators and save normalized events', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context)
  let settings: OpenCapabilitySettings = {
    webhook: { enabled: false, url: 'https://example.com/webhook', secret: '', events: ['*'] },
  }
  const savedEvents: string[][] = []
  await context.route(/\/api\/(load_config_templates|list_auto_tag_rules|load_operation_journal|load_recycle_bin)$/, (route) => route.fulfill({
    contentType: 'application/json', body: '[]',
  }))
  await context.route('**/api/load_analytics_report', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      generatedAt: '2026-10-27T10:00:00Z', rangeDays: 90, materialGrowth: [], randomHits: [], tagUsage: [], quoteClicks: [], libraryPerformance: [],
      importSuccess: { totals: { status: null, sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 }, byStatus: [], trend: [] },
      memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } },
      historyFrequency: { trend: [], byHour: [], byGroup: [] },
    }),
  }))
  await context.route('**/api/load_open_capabilities', (route) => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ settings }),
  }))
  await context.route('**/api/save_open_capabilities', (route) => {
    settings = route.request().postDataJSON().settings as OpenCapabilitySettings
    savedEvents.push(settings.webhook.events)
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ settings, message: '开放能力设置已保存' }) })
  })
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible()
  const openSettings = async () => {
    if (testInfo.project.use.isMobile) {
      await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
      await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^设置/ }).click()
    } else await page.getByLabel('打开设置', { exact: true }).click()
  }
  await openSettings()
  const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
  await dialog.getByRole('radio', { name: '高级', exact: true }).click()
  const panel = dialog.locator('.open-capabilities-panel')
  const events = panel.getByRole('textbox', { name: '事件过滤', exact: true })
  await expect(events).toHaveValue('*')

  // 逐键输入才会触发原来的 split/filter/join 缺陷；直接填入整串不能覆盖这个问题。
  await events.fill('add_items')
  await events.pressSequentially(', save_generation_history')
  await expect(events).toHaveValue('add_items, save_generation_history')
  await panel.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect.poll(() => savedEvents.at(-1)).toEqual(['add_items', 'save_generation_history'])

  await events.fill('')
  await expect(events).toHaveValue('')
  await events.pressSequentially('update_item， add_items')
  await expect(events).toHaveValue('update_item， add_items')
  await panel.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect.poll(() => savedEvents.at(-1)).toEqual(['update_item', 'add_items'])
  await expect(events).toHaveValue('update_item, add_items')

  await events.fill('')
  await events.blur()
  await expect(events).toHaveValue('*')
  await panel.getByRole('button', { name: '保存设置', exact: true }).click()
  await expect.poll(() => savedEvents.at(-1)).toEqual(['*'])
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await openSettings()
  await dialog.getByRole('radio', { name: '高级', exact: true }).click()
  await expect(events).toHaveValue('*')
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
  const artifactRoot = process.env.FIGMA_OPEN_CAPABILITIES_ARTIFACTS
  if (artifactRoot) await panel.screenshot({ path: `${artifactRoot}/webhook-events-${testInfo.project.name}.png` })
})