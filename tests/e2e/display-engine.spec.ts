import { expect, test, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const fixtureValues = [
  '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
  '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
  '{"name":"demo","items":[1,2,3]}',
  '这是一段用于验证长文本展示的内容。'.repeat(20),
  '65 公共入口/页面 登录、注册、首页、主门户、SSO、第三方登录、重定向、错误页 登录、退出、跳转、进入首页',
  '# 实施建议\n\n- 保留完整正文\n- 使用连续阅读\n\n```text\nnew TextValue("项目部")\n```',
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
      enabledCount: items.length,
    }],
    activeGroupId: 1,
    items,
    materialPage: { total: items.length, limit: 120, offset: 0, hasMore: true },
    history: [],
    historyPage: { total: 0, limit: 100, offset: 0, hasMore: false },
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
  // 共用应用壳接口桩，避免新增后台请求落入真实服务并使模拟会话失效。
  await mockFeedbackApp(page.context(), { data })
  const backgroundPage = {
    items: [],
    total: 0,
    limit: 80,
    offset: 0,
    hasMore: false,
    summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
  }
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/load_material_page', (route) => {
    const body = route.request().postDataJSON() as { limit?: number; offset?: number }
    const limit = Math.max(1, Number(body.limit ?? 120))
    const offset = Math.max(0, Number(body.offset ?? 0))
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: data.items.slice(offset, offset + limit),
        total: data.items.length,
        limit,
        offset,
        hasMore: offset + limit < data.items.length,
      }),
    })
  })
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  await page.route('**/api/load_history_page', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_recycle_bin', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_operation_journal', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/ops_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'fixture', startedAt: '2026-06-24 00:00:00', time: '2026-06-24 00:00:00', uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: null }) }),
  )
  await page.route('**/api/list_background_assets', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(backgroundPage) }),
  )
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }),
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
  await page.route('**/api/generate_random_selection', (route) => {
    const body = route.request().postDataJSON() as { rule?: { count?: number } }
    const count = Math.max(1, Math.min(100, Number(body.rule?.count ?? 12)))
    const selections = data.items.slice(0, count).map((item) => ({
      id: item.id,
      groupId: item.groupId,
      uniqueKey: item.contentHash,
      value: item.value,
      weight: item.weight,
      item,
      baseWeight: item.weight,
      effectiveWeight: item.weight,
      fairnessMultiplier: 1,
    }))
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        selections,
        values: selections.map((selection) => selection.value),
        itemIds: selections.map((selection) => selection.id),
        diagnostics: {
          inputCount: data.items.length,
          disabledCount: 0,
          emptyValueCount: 0,
          zeroWeightCount: 0,
          groupRatioExcludedCount: 0,
          previousExcludedCount: 0,
          fairnessExcludedCount: 0,
          effectiveCandidateCount: data.items.length,
          uniqueCandidateCount: data.items.length,
        },
        meta: {
          algorithm: 'e2e',
          generatedAt: '2026-06-24 00:00:00',
          engine: 'server',
          rng: 'seeded',
          allowRepeat: true,
          weightMode: 'item',
          fairnessMode: 'off',
          excludeScope: 'itemId',
          mixedMode: false,
          candidateCount: data.items.length,
          uniqueCandidateCount: data.items.length,
          sourceGroupCount: 1,
          seed: 'display-regression',
          poolHash: 'display-engine-pool',
          poolSnapshot: { sampleSize: 0, truncatedCount: 0, totalEffectiveWeight: data.items.length, items: [] },
        },
      }),
    })
  })
}

async function openGeneratorInspector(page: Page) {
  const inspector = page.locator('.module-inspector-generator')
  if (await inspector.isVisible()) return
  const trigger = page.getByRole('button', { name: '打开检查器', exact: true })
  if (await trigger.isVisible()) await trigger.click()
  else {
    await page.getByRole('button', { name: '更多操作', exact: true }).click()
    await page.locator('.topbar-more-menu').getByRole('button', { name: '检查器', exact: true }).click()
  }
  await expect(inspector).toBeVisible()
}

test('display engine renders robust result modes', async ({ page }, testInfo) => {
  await mockApp(page)
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'generator')
  })
  await page.goto('/')
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()

  await openGeneratorInspector(page)
  const inspector = page.locator('#workspace-inspector')
  const generatorPage = inspector.locator('.generator-page')
  const closeInspector = inspector.getByRole('button', { name: '关闭检查器' })
  await expect(generatorPage).toBeVisible()
  await page.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('6')
  const modeSelect = generatorPage.locator('.result-display-mode select')
  await closeInspector.click()
  await page.getByTestId('generation-submit').click()

  const resultBox = page.locator('.media-result-box')
  await expect(resultBox).toBeVisible()
  await expect(resultBox.locator('.media-result-card').first()).toBeVisible()
  await expect(resultBox.locator('.display-field-list, .display-field-table').first()).toBeVisible()

  await openGeneratorInspector(page)
  await modeSelect.selectOption('document')
  await closeInspector.click()
  const documentItem = resultBox.locator('.result-document-item').filter({ has: page.locator('.display-markdown') }).first()
  await expect(documentItem).toBeVisible()
  await expect(resultBox.locator('.media-result-card')).toHaveCount(0)
  await expect(resultBox.locator('.display-quality-note')).toHaveCount(0)
  await expect(resultBox.locator('.display-code-block').first()).toBeVisible()
  await expect(resultBox.locator('.display-code-lines')).toHaveCount(0)
  const documentLayout = await documentItem.evaluate((node) => {
    const markdown = node.querySelector<HTMLElement>('.display-markdown')
    const style = markdown ? getComputedStyle(markdown) : null
    return {
      width: node.getBoundingClientRect().width,
      background: getComputedStyle(node).backgroundColor,
      markdownOverflowY: style?.overflowY,
    }
  })
  expect(documentLayout.width).toBeLessThanOrEqual(761)
  expect(documentLayout.background).toBe('rgba(0, 0, 0, 0)')
  expect(documentLayout.markdownOverflowY).toBe('visible')

  await openGeneratorInspector(page)
  await modeSelect.selectOption('raw')
  await closeInspector.click()
  await expect(inspector).toBeHidden()
  await expect(resultBox.locator('.display-raw-text').first()).toBeVisible()

  const resultCardSize = await resultBox.locator('.media-result-card').first().evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const grid = node.parentElement!
    const style = getComputedStyle(grid)
    const box = node.closest('.media-result-box')!
    return { width: rect.width, height: rect.height, availableWidth: grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), gridOverflow: grid.scrollWidth - grid.clientWidth, boxOverflow: box.scrollWidth - box.clientWidth }
  })
  await testInfo.attach('raw-card-geometry.json', { body: JSON.stringify(resultCardSize), contentType: 'application/json' })
  // 窄屏扣除容器内边距后可能不足300px，仍须铺满实际内容区并保持无水平溢出。
  if (testInfo.project.use.isMobile) {
    expect(Math.abs(resultCardSize.width - resultCardSize.availableWidth)).toBeLessThanOrEqual(1)
    expect(resultCardSize.gridOverflow).toBeLessThanOrEqual(1)
    expect(resultCardSize.boxOverflow).toBeLessThanOrEqual(1)
  } else expect(resultCardSize.width).toBeGreaterThan(300)
  expect(resultCardSize.height).toBeGreaterThan(120)

  await page.getByTitle('全屏预览').first().click()
  await expect(page.locator('.result-fullscreen')).toBeVisible()
  await expect(page.locator('.result-fullscreen .media-result-card').first()).toBeVisible()
})
