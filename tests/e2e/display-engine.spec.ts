import { expect, test, type Page } from '@playwright/test'

const fixtureValues = [
  '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
  '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
  '{"name":"demo","items":[1,2,3]}',
  '这是一段用于验证长文本展示的内容。'.repeat(20),
  '65 公共入口/页面 登录、注册、首页、主门户、SSO、第三方登录、重定向、错误页 登录、退出、跳转、进入首页',
]

function appData() {
  const items = Array.from({ length: 140 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: fixtureValues[index % fixtureValues.length],
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `fixture-${index + 1}`,
    assetCount: 0,
    createdAt: '2026-06-24 00:00:00',
    updatedAt: '2026-06-24 00:00:00',
  }))

  return {
    dbConfig: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'test' },
    status: { ok: true, message: 'fixture' },
    settings: {
      defaultGroupId: 1,
      defaultAllowRepeat: true,
      defaultOutputFormat: 'lines',
      autoDeduplicate: true,
      includeIndex: true,
      resultDisplayMode: 'auto',
      resultDensity: 'standard',
      theme: 'system',
      language: 'zh-CN',
      memoryEnabled: true,
      memoryAutoAddHistory: false,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    groups: [{
      id: 1,
      name: '展示样例库',
      displayConfig: {
        defaultMode: 'auto',
        preferReaderForLongText: true,
        forceRawWhenLowConfidence: false,
        actionWords: [],
        resultWords: [],
        fieldLabels: [],
      },
      createdAt: '2026-06-24 00:00:00',
      updatedAt: '2026-06-24 00:00:00',
      itemCount: items.length,
    }],
    activeGroupId: 1,
    items,
    history: [],
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: '2026-06-24 00:00:00', updatedAt: '2026-06-24 00:00:00', itemCount: 0 }],
    quoteItems: [],
    tagStats: [],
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
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/save_app_settings', async (route) => {
    const body = route.request().postDataJSON() as { settings?: Record<string, unknown> }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...data, settings: { ...data.settings, ...body.settings } }),
    })
  })
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
}

test('display engine renders robust result modes', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')

  await page.getByPlaceholder('留空则每次随机').fill('display-regression')
  await page.getByRole('button', { name: /生成/ }).click()

  const resultBox = page.locator('.media-result-box')
  await expect(resultBox).toBeVisible()
  await expect(resultBox.locator('.media-result-card').first()).toBeVisible()
  await expect(resultBox.locator('.display-field-list, .display-field-table').first()).toBeVisible()

  await page.locator('.result-display-mode select').first().selectOption('raw')
  await expect(resultBox.locator('.display-raw-text').first()).toBeVisible()

  const screenshot = await resultBox.screenshot({ animations: 'disabled' })
  expect(screenshot.length).toBeGreaterThan(1000)

  await page.getByTitle('全屏预览').click()
  await expect(page.locator('.result-fullscreen')).toBeVisible()
  await expect(page.locator('.result-fullscreen .media-result-card').first()).toBeVisible()
})
