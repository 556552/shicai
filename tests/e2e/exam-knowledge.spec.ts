import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-08-11 10:00:00'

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

async function mockExamApp(context: BrowserContext, theme = 'light') {
  const data = appData()
  data.settings.theme = theme
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'load_timer_state') body = { activeSession: null, preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false }, recentRecords: [], serverNowMs: Date.now() }
    if (command === 'load_action_counter') body = { actionWords: ['点击'], animationEnabled: false, clickCount: 12, configRevision: 1, counterEpoch: 1, createdAtMs: 1, effectPreset: 'float', hapticEnabled: false, lastClickedAtMs: null, note: '点击计数', scopeKey: 'topbar', scopeType: 'global', updatedAtMs: 1 }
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

  // 页头不重复总数；使用目录统计验证完整知识集，保留下方虚拟列表数量检查。
  const knowledgeCount = page.locator('.exam-index > header > span')
  await expect(knowledgeCount).toHaveText(/\d+ 项知识/)
  await expect(knowledgeCount).toBeVisible()
  expect(Number((await knowledgeCount.textContent())?.match(/(\d+) 项知识/)?.[1])).toBeGreaterThanOrEqual(107)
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

test('exam chrome keeps an inset header and aligned controls across screen sizes', async ({ context, page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openExamKnowledge(page)
  const header = page.locator('.exam-page > .workspace-page-header')
  const search = page.locator('.exam-search-field')
  const views = page.getByRole('radiogroup', { name: '知识库视图' })
  const addKnowledge = page.getByRole('button', { name: '添加知识', exact: true })
  for (const width of [1440, 2560]) {
    await page.setViewportSize({ width, height: 1000 })
    const geometry = await header.evaluate((element) => {
      const title = element.querySelector('h1')!.getBoundingClientRect()
      const page = element.parentElement!.getBoundingClientRect()
      return { inset: title.left - page.left, height: element.getBoundingClientRect().height }
    })
    expect(geometry.inset).toBeGreaterThanOrEqual(20)
    expect(geometry.height).toBeLessThan(124)
    await expect(addKnowledge.locator('svg')).toBeVisible()
    expect((await search.boundingBox())!.width).toBeLessThanOrEqual(720)
    expect(Math.abs((await search.boundingBox())!.y - (await views.boundingBox())!.y)).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({ path: testInfo.outputPath(`exam-chrome-${width}.png`) })
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(addKnowledge).toBeVisible()
  await expect(views).toBeVisible()
  await expect(search).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('exam-chrome-mobile.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockExamApp(context, 'dark')
  await openExamKnowledge(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.screenshot({ path: testInfo.outputPath('exam-chrome-dark.png') })
  const accessibility = await new AxeBuilder({ page }).include('.exam-page').withRules(['color-contrast']).analyze()
  expect(accessibility.violations, JSON.stringify(accessibility.violations, null, 2)).toEqual([])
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
  await expect(page.getByRole('article').getByText('个人扩展知识', { exact: true })).toBeVisible()
  await expect(page.getByText('学校 2026 年考务通知')).toBeVisible()
  // 手机隐藏页头统计，跨标签同步应验证实际可搜索和可打开的条目。
  await commitSearch(secondPage, '证件 checklist')
  await expect(secondPage.locator('.exam-strategy-row').filter({ hasText: '我的考场证件检查表' })).toBeVisible()

  // 个人知识使用精简页头，收藏入口不依赖已隐藏的完整库工具栏。
  await page.locator('.exam-personal-heading').getByRole('button', { name: '收藏', exact: true }).click()
  await expect(page.locator('.exam-personal-heading').getByRole('button', { name: '已收藏', exact: true })).toHaveAttribute('aria-pressed', 'true')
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

  // 通过刷新验证已编辑内容真正持久化，避免把旧 localStorage 副本当成数据源。
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await commitSearch(page, '我的考场入场检查表')
  const persisted = page.locator('.exam-strategy-row').filter({ hasText: '我的考场入场检查表' })
  await expect(persisted).toHaveCount(1)
  await persisted.click()
  await expect(page.getByRole('heading', { name: '我的考场入场检查表' })).toBeVisible()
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

// 滚轮行为使用真实鼠标上下文；窄屏仍按原尺寸验证，不跳过任何浏览器引擎。
test.describe('mouse wheel propagation', () => {
  test.use({ hasTouch: false, isMobile: false })

test('short desktop exam reading forwards wheel movement at article and evidence boundaries to the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openExamKnowledge(page)
  await commitSearch(page, '卡题止损')
  await page.locator('.exam-strategy-row').filter({ hasText: '卡题止损规则' }).click()
  const outer = page.locator('.exam-page')
  const article = page.locator('.exam-article')
  const evidence = page.locator('.exam-evidence-rail')
  await expect.poll(() => outer.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100)
  await expect.poll(() => article.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100)
  await outer.evaluate((element) => { element.scrollTop = 0 })
  await article.evaluate((element) => { element.scrollTop = element.scrollHeight })
  const articlePoint = await article.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: box.left + 60, y: Math.min(box.top + 60, innerHeight - 20) }
  })
  await page.mouse.move(articlePoint.x, articlePoint.y)
  await expect.poll(async () => {
    await page.mouse.wheel(0, 700)
    return outer.evaluate((element) => element.scrollTop)
  }).toBeGreaterThan(100)
  // 证据内容恰好放得下时，鼠标停在证据区仍应可以向上滚回标题与筛选栏。
  await outer.evaluate((element) => { element.scrollTop = element.scrollHeight })
  expect(await evidence.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
  const before = await outer.evaluate((element) => element.scrollTop)
  const evidencePoint = await evidence.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: box.left + 60, y: Math.min(box.top + 60, innerHeight - 20) }
  })
  await page.mouse.move(evidencePoint.x, evidencePoint.y)
  await page.mouse.wheel(0, -700)
  await expect.poll(() => outer.evaluate((element) => element.scrollTop)).toBeLessThan(before - 100)
})

test('narrow exam reading keeps the workspace wheel-scrollable over evidence content', async ({ page }) => {
  await page.setViewportSize({ width: 384, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openExamKnowledge(page)
  await commitSearch(page, '卡题止损')
  await page.locator('.exam-strategy-row').filter({ hasText: '卡题止损规则' }).click()
  const workspace = page.locator('.workspace-module-exam .workspace')
  const evidence = page.locator('.exam-evidence-rail')
  await expect.poll(() => workspace.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100)
  await evidence.scrollIntoViewIfNeeded()
  await workspace.evaluate((element) => { element.scrollTop = element.scrollHeight })
  const before = await workspace.evaluate((element) => element.scrollTop)
  const point = await evidence.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: box.left + 40, y: Math.min(box.top + 40, innerHeight - 100) }
  })
  await page.mouse.move(point.x, point.y)
  await page.mouse.wheel(0, -600)
  await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeLessThan(before - 100)
})

})