import { expect, test } from '@playwright/test'

test('Figma paper summary follows the visible search and category results', async ({ page }) => {
  const createdAt = '2026-10-27 10:00:00'
  const data = {
    activeGroupId: null, categories: [], groups: [], items: [], presets: [], tagStats: [], history: [], quoteGroups: [], quoteItems: [],
    dbConfig: { driver: 'sqlite', database: 'exam_fixture', path: '/tmp/exam-summary.sqlite3', host: '', user: '', password: '', port: 0 },
    status: { ok: true, message: '论文筛选验收' },
    materialPage: { total: 0, limit: 60, offset: 0, hasMore: false },
    historyPage: { total: 0, limit: 60, offset: 0, hasMore: false },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { totalPlans: 0, totalReviews: 0, reviewedCount: 0, pendingCount: 0, dueCount: 0, overdueCount: 0, todayDueCount: 0, leechCount: 0, recallRate: 0, completionRate: 0, shouldNotify: false, notificationDate: '', notificationText: '' } },
    settings: { defaultGroupId: null, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, resultDisplayMode: 'auto', resultDensity: 'standard', theme: 'light', language: 'zh-CN', memoryEnabled: false, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryMaxDailyReviews: 50, memoryDesiredRetention: 0.9 },
  }
  await page.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    let response: unknown = {}
    if (command === 'access_status') response = { required: false, authenticated: true }
    if (command === 'load_app_data' || command === 'save_app_settings') response = data
    if (command === 'load_app_resources') {
      const resources = { materials: { activeGroupId: null, groups: [], categories: [], items: [], materialPage: data.materialPage }, settings: { settings: data.settings, presets: [] }, tags: { tagStats: [] }, quotes: { quoteGroups: [], quoteItems: [], quoteItemsTotal: 0, quoteItemsTruncated: false }, history: { history: [], historyPage: data.historyPage }, memory: { memory: data.memory } }
      response = { resources, versions: Object.fromEntries(Object.keys(resources).map((name) => [name, 1])) }
    }
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules', 'load_items_for_groups'].includes(command ?? '')) response = []
    if (['load_material_page', 'load_history_page', 'load_quote_page', 'load_tag_center'].includes(command ?? '')) response = { items: [], tags: [], total: 0, hasMore: false }
    if (command === 'list_background_assets') response = { items: [], total: 0, limit: 60, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') response = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'load_workflow_launcher_state') response = { completedAt: createdAt, dismissedAt: createdAt, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/?workspace=exam', { waitUntil: 'domcontentloaded' })
  await page.getByRole('radio', { name: '论文库', exact: true }).click()
  const summary = page.locator('.exam-paper-summary')
  const rows = page.locator('.exam-publication-row')
  const search = page.getByRole('searchbox', { name: '搜索应试知识库', exact: true })
  const searchFor = async (query: string) => {
    await search.fill(query)
    await search.press('Enter')
  }

  // 单篇理论论文不能沿用全库的综述数量；单篇系统综述和空结果也须保持同一统计口径。
  await searchFor('10.1177/001316446502500304')
  await expect(rows).toHaveCount(1)
  await expect(summary).toHaveText('1篇匹配论文 · 0 篇证据综述')
  await searchFor('10.3102/00346543049002252')
  await expect(rows).toHaveCount(1)
  await expect(summary).toHaveText('1篇匹配论文 · 1 篇证据综述')
  await page.getByRole('button', { name: /04 主动回忆/ }).click()
  await expect(rows).toHaveCount(0)
  await expect(summary).toHaveText('0篇匹配论文 · 0 篇证据综述')
  await page.getByRole('button', { name: /^全部 \d+/ }).click()
  await expect(summary).toHaveText('1篇匹配论文 · 1 篇证据综述')
  await searchFor('没有这篇论文-figma-regression')
  await expect(summary).toHaveText('0篇匹配论文 · 0 篇证据综述')
  await searchFor('')
  const visibleKinds = await rows.locator('summary > span:first-child').allTextContents()
  await expect(summary).toHaveText(`${visibleKinds.length}篇核心论文 · ${visibleKinds.filter((kind) => /^(元分析|系统综述)/.test(kind)).length} 篇证据综述`)
})