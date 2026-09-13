import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-08-11 10:00:00'
const CUSTOM_KNOWLEDGE_STORAGE_KEY = 'random-token-studio:exam-knowledge:v1'

function appData() {
  const item = {
    assetCount: 0,
    contentHash: 'exam-e2e-material',
    createdAt: FIXTURE_DATE,
    enabled: true,
    groupId: 1,
    id: 1,
    itemType: 'text',
    tags: ['E2E'],
    title: null,
    updatedAt: FIXTURE_DATE,
    value: '应试知识库独立浏览器测试素材',
    weight: 1,
  }
  return {
    activeGroupId: 1,
    categories: [{ createdAt: FIXTURE_DATE, groupCount: 1, id: 1, itemCount: 1, name: 'E2E', parentId: null, sortOrder: 0, updatedAt: FIXTURE_DATE }],
    dbConfig: { database: 'fixture', driver: 'sqlite', host: '', password: '', path: '/tmp/exam-e2e.sqlite3', port: 0, user: '' },
    groups: [{ categoryId: 1, createdAt: FIXTURE_DATE, displayConfig: null, enabledCount: 1, id: 1, itemCount: 1, name: 'E2E 素材库', sortOrder: 0, updatedAt: FIXTURE_DATE }],
    history: [],
    historyPage: { hasMore: false, limit: 100, offset: 0, total: 0 },
    items: [item],
    materialPage: { hasMore: false, limit: 120, offset: 0, total: 1 },
    memory: {
      dayCounts: [], dueReviews: [], upcomingReviews: [],
      summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 0, totalReviews: 0 },
    },
    presets: [],
    quoteGroups: [{ createdAt: FIXTURE_DATE, id: 1, itemCount: 0, name: '默认语录库', updatedAt: FIXTURE_DATE }],
    quoteItems: [],
    settings: { autoDeduplicate: true, defaultAllowRepeat: true, defaultGroupId: 1, defaultOutputFormat: 'lines', includeIndex: true, language: 'zh-CN', memoryAutoAddHistory: false, memoryDesiredRetention: 0.9, memoryEnabled: true, memoryMaxDailyReviews: 50, memoryNotifyTime: '19:00', resultDensity: 'standard', resultDisplayMode: 'auto', theme: 'light' },
    status: { message: 'exam e2e fixture', ok: true },
    tagStats: [],
  }
}

async function mockExamApp(context: BrowserContext) {
  const data = appData()
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'load_material_page') body = { ...data.materialPage, items: data.items }
    if (command === 'load_items_for_groups') body = data.items
    if (command === 'load_history_page') body = { ...data.historyPage, items: [] }
    if (command === 'list_import_sessions' || command === 'load_config_templates' || command === 'list_auto_tag_rules') body = []
    if (command === 'list_background_assets') body = { hasMore: false, items: [], limit: 80, offset: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 }, total: 0 }
    if (command === 'load_feedback_state') body = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'load_learning_overview') body = { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] } }
    if (command === 'load_search_index_status') body = {
      counts: { chunks: 0, documents: 0, embeddings: 0 },
      documentVersion: 'exam-e2e-v1',
      embedding: { allowDownload: false, dimensions: 0, model: '', provider: 'disabled' },
      enabled: false,
      generation: 0,
      indexHistory: false,
      lastError: null,
      lastSuccessAt: null,
      maximumExactVectors: 0,
      modelKey: '',
      pendingCount: 0,
      rerank: { model: '', provider: 'disabled' },
      status: 'disabled',
      updatedAt: null,
    }
    if (command === 'load_tag_center') body = { tags: [], total: 0 }
    if (command === 'load_open_capabilities') body = { settings: { webhook: { enabled: false, events: [], secret: '', url: '' } } }
    if (command === 'load_workflow_launcher_state') body = { completedAt: null, dismissedAt: null, eligibleForFirstRun: true, instances: [], mode: 'first-run', onboardingVersion: 0 }
    await route.fulfill({ body: JSON.stringify(body), contentType: 'application/json' })
  })
}

async function openExamKnowledge(page: Page) {
  await page.goto('/?workspace=exam', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: '应试知识库' })).toBeVisible()
}

async function commitSearch(page: Page, value: string) {
  const search = page.getByRole('searchbox', { name: '搜索应试知识库' })
  await search.fill(value)
  await search.press('Enter')
}

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockExamApp(context)
})

test('built-in knowledge, evidence map and paper library are independently browsable', async ({ page }) => {
  await openExamKnowledge(page)
  await page.waitForTimeout(600)
  await expect(page.getByRole('dialog', { name: '开始工作流' })).toHaveCount(0)

  await expect(page.getByText(/\d+ 个知识域 · \d+ 项内置知识/)).toBeVisible()
  const summary = await page.getByText(/\d+ 个知识域 · \d+ 项内置知识/).textContent()
  expect(Number(summary?.match(/(\d+) 项内置知识/)?.[1])).toBeGreaterThanOrEqual(107)
  await expect(page.locator('.exam-strategy-row').first()).toBeVisible()
  expect(await page.locator('.exam-strategy-row').count()).toBeLessThan(107)
  await commitSearch(page, '卡题止损')
  const stopLoss = page.locator('.exam-strategy-row').filter({ hasText: '卡题止损规则' })
  await expect(stopLoss).toHaveCount(1)
  await stopLoss.click()
  await expect(page.getByRole('heading', { name: '卡题止损规则' })).toBeVisible()

  await commitSearch(page, '')
  await page.getByRole('radio', { name: '证据图谱' }).click()
  await expect(page.getByRole('heading', { name: '证据图谱' })).toBeVisible()
  await expect(page.locator('.exam-map-node')).toHaveCount(21)

  await page.getByRole('radio', { name: '论文库' }).click()
  await expect(page.getByRole('heading', { name: '论文库' })).toBeVisible()
  expect(await page.locator('.exam-publication-row').count()).toBeGreaterThanOrEqual(34)
  await commitSearch(page, '10.1177/001316446502500304')
  await expect(page.locator('.exam-publication-row')).toHaveCount(1)
})

test('personal knowledge supports cross-tab create, persistence, search, edit, bookmark and delete', async ({ context, page }) => {
  await openExamKnowledge(page)
  const secondPage = await context.newPage()
  await openExamKnowledge(secondPage)

  await page.getByRole('button', { name: '添加知识' }).click()
  const editor = page.getByRole('dialog', { name: '添加知识条目' })
  await expect(editor).toBeVisible()
  await editor.getByRole('textbox', { name: /标题/ }).fill('我的考场证件检查表')
  await editor.getByLabel('知识分类').selectOption('simulation')
  await editor.getByLabel('考试形式').selectOption('机考')
  await editor.getByRole('textbox', { name: /摘要/ }).fill('进入考场前确认身份材料、设备和提交要求。')
  await editor.getByRole('textbox', { name: /应用要点/ }).fill('核对身份证件\n确认准考证信息\n检查允许携带的设备')
  await editor.getByRole('textbox', { name: /原理或依据/ }).fill('减少与学科能力无关的执行失分。')
  await editor.getByRole('textbox', { name: /适用边界/ }).fill('必须以本场考试的最新官方通知为准。')
  await editor.getByRole('textbox', { name: /别名/ }).fill('入场清单、证件 checklist')
  await editor.getByRole('textbox', { name: /关键词/ }).fill('证件、考场、机考')
  await editor.getByRole('textbox', { name: /来源或备注/ }).fill('学校 2026 年考务通知')
  await editor.getByRole('button', { name: '添加到知识库' }).click()

  await expect(page.getByRole('heading', { name: '我的考场证件检查表' })).toBeVisible()
  await expect(page.getByRole('article').getByText('个人扩展')).toBeVisible()
  await expect(page.getByText('学校 2026 年考务通知')).toBeVisible()
  // 手机隐藏页头统计，跨标签同步应验证实际可搜索和可打开的条目。
  await commitSearch(secondPage, '证件 checklist')
  await expect(secondPage.locator('.exam-strategy-row').filter({ hasText: '我的考场证件检查表' })).toBeVisible()

  await page.getByRole('button', { name: '收藏知识' }).click()
  await expect(page.getByRole('button', { name: /收藏 1/ })).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await commitSearch(page, '证件 checklist')
  await page.locator('.exam-strategy-row').filter({ hasText: '我的考场证件检查表' }).click()
  await expect(page.getByRole('heading', { name: '我的考场证件检查表' })).toBeVisible()

  await page.getByRole('button', { name: '编辑' }).click()
  const editDialog = page.getByRole('dialog', { name: '编辑知识条目' })
  const title = editDialog.getByRole('textbox', { name: /标题/ })
  await title.fill('我的考场入场检查表')
  await editDialog.getByRole('button', { name: '保存修改' }).click()
  await expect(page.getByRole('heading', { name: '我的考场入场检查表' })).toBeVisible()
  await expect(secondPage.locator('.exam-strategy-row').filter({ hasText: '我的考场入场检查表' })).toBeVisible()

  const storedCount = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{"items":[]}').items.length, CUSTOM_KNOWLEDGE_STORAGE_KEY)
  expect(storedCount).toBe(1)
  await page.getByRole('button', { name: '编辑' }).click()
  const deleteDialog = page.getByRole('dialog', { name: '编辑知识条目' })
  await deleteDialog.getByRole('button', { name: '删除', exact: true }).click()
  await deleteDialog.getByRole('button', { name: '再次确认删除' }).click()
  await expect(page.getByRole('heading', { name: '我的考场入场检查表' })).toHaveCount(0)
  await expect(secondPage.locator('.exam-strategy-row').filter({ hasText: '我的考场入场检查表' })).toHaveCount(0)
})

test('knowledge editor remains contained and free of serious accessibility violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openExamKnowledge(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const addKnowledge = page.getByRole('button', { name: '添加知识' })
  await expect(addKnowledge).toBeVisible()
  await expect(page.getByRole('button', { name: '收藏 0' })).toBeVisible()
  await addKnowledge.click()
  const editor = page.getByRole('dialog', { name: '添加知识条目' })
  await expect(editor).toBeVisible()

  const geometry = await page.evaluate(() => ({
    dialogWidth: document.querySelector<HTMLElement>('.exam-knowledge-dialog')?.getBoundingClientRect().width ?? 0,
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(geometry.dialogWidth).toBeLessThanOrEqual(geometry.innerWidth)
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.innerWidth + 1)

  const accessibility = await new AxeBuilder({ page }).include('.exam-knowledge-dialog').analyze()
  const serious = accessibility.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await expect(addKnowledge).toBeFocused()
})
