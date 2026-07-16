import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-07-16 10:00:00'

function appData() {
  const item = {
    id: 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: '世界级体验从稳定、清晰和可访问开始。',
    tags: ['质量基线'],
    enabled: true,
    weight: 1,
    contentHash: 'quality-closure-1',
    assetCount: 0,
    createdAt: FIXTURE_DATE,
    updatedAt: FIXTURE_DATE,
  }
  return {
    dbConfig: { driver: 'sqlite', path: '/tmp/quality.sqlite3', host: '', port: 0, user: '', password: '', database: 'random_token_studio' },
    status: { ok: true, message: 'quality fixture' },
    settings: {
      defaultGroupId: 1,
      defaultAllowRepeat: true,
      defaultOutputFormat: 'lines',
      autoDeduplicate: true,
      includeIndex: true,
      resultDisplayMode: 'auto',
      resultDensity: 'standard',
      theme: 'light',
      language: 'zh-CN',
      memoryEnabled: true,
      memoryAutoAddHistory: false,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    categories: [],
    groups: [{
      id: 1,
      name: '质量基线素材库',
      displayConfig: null,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
      itemCount: 1,
      enabledCount: 1,
    }],
    activeGroupId: 1,
    items: [item],
    materialPage: { total: 1, limit: 120, offset: 0, hasMore: false },
    history: [],
    historyPage: { total: 0, limit: 100, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE, itemCount: 0 }],
    quoteItems: [],
    tagStats: [{ tag: '质量基线', count: 1 }],
    memory: {
      summary: {
        totalPlans: 0,
        totalReviews: 0,
        reviewedCount: 0,
        pendingCount: 0,
        dueCount: 0,
        overdueCount: 0,
        todayDueCount: 0,
        leechCount: 0,
        recallRate: 0,
        completionRate: 0,
        shouldNotify: false,
        notificationDate: '',
        notificationText: '',
      },
      dueReviews: [],
      upcomingReviews: [],
      dayCounts: [],
    },
  }
}

async function mockApp(page: Page) {
  const data = appData()
  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    let body: unknown = {}
    if (command === 'access_status') body = { required: false, authenticated: true }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'list_import_sessions') body = []
    if (command === 'list_background_assets') {
      body = { items: [], total: 0, limit: 80, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
}

const pages = [
  { id: 'generator', nav: /生成/, selector: '.generator-workspace-page' },
  { id: 'materials', nav: /素材库/, selector: '.material-library-page' },
  { id: 'history', nav: /历史/, selector: '.history-workspace-page' },
  { id: 'memory', nav: /记忆/, selector: '.memory-workspace-page' },
] as const

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name !== 'webkit-mobile') await page.setViewportSize({ width: 1440, height: 1000 })
  await mockApp(page)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
})

for (const pageCase of pages) {
  test(`${pageCase.id} page meets accessibility and visual baseline`, async ({ page }, testInfo) => {
    const navigation = testInfo.project.name === 'webkit-mobile'
      ? page.locator('.mobile-nav')
      : page.locator('.workspace-module-nav')
    const navigationName = testInfo.project.name === 'webkit-mobile' && pageCase.id === 'materials'
      ? /素材/
      : pageCase.nav
    await navigation.getByRole('button', { name: navigationName }).click()
    await expect(page.locator(pageCase.selector)).toBeVisible()

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    const blocking = results.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([])

    if (testInfo.project.name === 'chromium') {
      await expect(page).toHaveScreenshot(`core-${pageCase.id}.png`, {
        animations: 'disabled',
        fullPage: true,
        maxDiffPixelRatio: 0.01,
      })
    }
  })
}
