import { expect, test, type Page } from '@playwright/test'

async function openMaterialFilters(page: Page, theme: 'light' | 'dark') {
  const createdAt = '2026-10-27 10:00:00'
  const items = [{ id: 1, groupId: 1, itemType: 'text', title: null, value: '筛选回归素材', tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, contentHash: null, createdAt, updatedAt: createdAt }]
  const data = {
    activeGroupId: 1, dbConfig: { driver: 'sqlite', database: 'filter_fixture', path: '/tmp/filter-fixture.sqlite3', host: '', user: '', password: '', port: 0 },
    status: { ok: true, message: '筛选交互验收' }, categories: [] as Array<{ id: number; name: string; parentId: number | null; sortOrder: number; groupCount: number; createdAt: string; updatedAt: string }>,
    groups: [{ id: 1, name: '筛选测试库', categoryId: null, itemCount: 1, enabledCount: 1, createdAt, updatedAt: createdAt }], items,
    materialPage: { total: 1, limit: 60, offset: 0, hasMore: false },
    history: [], historyPage: { total: 0, limit: 60, offset: 0, hasMore: false }, presets: [], tagStats: [],
    quoteGroups: [{ id: 1, name: '默认语录库', itemCount: 0, createdAt, updatedAt: createdAt }], quoteItems: [],
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { totalPlans: 0, totalReviews: 0, reviewedCount: 0, pendingCount: 0, dueCount: 0, overdueCount: 0, todayDueCount: 0, leechCount: 0, recallRate: 0, completionRate: 0, shouldNotify: false, notificationDate: '', notificationText: '' } },
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, resultDisplayMode: 'auto', resultDensity: 'standard', theme, language: 'zh-CN', memoryEnabled: false, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryMaxDailyReviews: 50, memoryDesiredRetention: 0.9 },
  }
  const queries: Array<Record<string, unknown>> = []
  const categoryWrites: Array<{ command: string; payload: Record<string, unknown> }> = []
  await page.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown>
    let response: unknown = {}
    if (command === 'access_status') response = { required: false, authenticated: true }
    if (command === 'load_app_data' || command === 'save_app_settings') response = data
    if (command === 'load_app_resources') {
      const slices = { materials: { activeGroupId: 1, groups: data.groups, categories: data.categories, items, materialPage: data.materialPage }, settings: { settings: data.settings, presets: [] }, tags: { tagStats: [] }, quotes: { quoteGroups: data.quoteGroups, quoteItems: [], quoteItemsTotal: 0, quoteItemsTruncated: false }, history: { history: [], historyPage: data.historyPage }, memory: { memory: data.memory } }
      response = { resources: slices, versions: Object.fromEntries(Object.keys(slices).map((name) => [name, 1])) }
    }
    if (command === 'load_material_page') {
      queries.push(payload)
      response = { items, total: 1, limit: 60, offset: 0, hasMore: false }
    }
    if (command === 'load_items_for_groups') response = items
    if (command === 'create_material_category') {
      categoryWrites.push({ command, payload })
      const id = data.categories.length + 1
      data.categories.push({ id, name: String(payload.name), parentId: null, sortOrder: 0, groupCount: 0, createdAt, updatedAt: createdAt })
      response = { message: '大类已创建', createdCategoryId: id, data }
    }
    if (command === 'rename_material_category') {
      categoryWrites.push({ command, payload })
      const category = data.categories.find((entry) => entry.id === payload.id)
      if (category) category.name = String(payload.name)
      response = { message: '大类已重命名', data }
    }
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command ?? '')) response = []
    if (command === 'load_workflow_launcher_state') response = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 }
    if (command === 'load_history_page' || command === 'load_tag_center' || command === 'load_quote_page') response = { items: [], tags: [], total: 0, hasMore: false }
    if (command === 'list_background_assets') response = { items: [], total: 0, limit: 60, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') response = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.waitForLoadState('networkidle')
  const trigger = page.locator('.material-library-dialog').getByRole('button', { name: /^筛选与库操作/ })
  await trigger.click()
  return { queries, categoryWrites, trigger, filter: page.locator('.material-tools-sheet, .history-filter-dialog') }
}

test('Figma material categories wait for Chinese composition before creating or renaming', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { categoryWrites, filter } = await openMaterialFilters(page, 'light')
  await filter.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await page.getByRole('button', { name: '新建大类', exact: true }).click()
  const create = page.getByRole('textbox', { name: '新素材库大类名称', exact: true })
  await create.fill('学习')
  // 候选确认与 Safari 的 229 键值都不能提交或关闭正在输入的分类。
  await create.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  expect(categoryWrites).toHaveLength(0)
  await create.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', isComposing: true })
  await create.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229 })
  expect(categoryWrites).toHaveLength(0)
  await expect(create).toHaveValue('学习')
  await create.press('Enter')
  await expect.poll(() => categoryWrites).toHaveLength(1)
  await page.getByRole('button', { name: '取消新建大类', exact: true }).click()
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  // 操作工具在树行激活后显示；使用夹具中新建分类的唯一key，避免祖先行或仍隐藏的按钮。
  await page.locator('.material-category-outline [data-category-key="category:1"]').focus()
  await page.getByRole('button', { name: '管理分类 学习', exact: true }).click()
  await page.getByRole('menu', { name: '学习 分类操作', exact: true }).getByRole('menuitem', { name: '重命名', exact: true }).click()
  const rename = page.getByRole('textbox', { name: '重命名大类 学习', exact: true })
  await rename.fill('学习资料')
  await rename.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await rename.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', isComposing: true })
  await rename.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229 })
  expect(categoryWrites).toHaveLength(1)
  await expect(rename).toHaveValue('学习资料')
  await rename.press('Enter')
  await expect.poll(() => categoryWrites).toHaveLength(2)
  expect(categoryWrites.map((write) => write.payload.name)).toEqual(['学习', '学习资料'])
  await expect(rename).toHaveCount(0)
})

for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) {
  test(`Figma material filter actions ${theme} ${width} clear queries and retain search`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    const { queries, trigger, filter } = await openMaterialFilters(page, theme)
    const select = (name: string) => filter.getByRole('combobox', { name, exact: true })
    await select('时间范围').selectOption('30')
    await filter.locator('.material-filter-advanced > summary').click()
    await select('状态').selectOption('disabled')
    await select('素材类型').selectOption('text')
    await select('权重').selectOption('heavy')
    await select('排序').selectOption('weight_desc')
    await expect.poll(() => queries.at(-1)).toMatchObject({ createdWithinDays: 30, statusFilter: 'disabled', typeFilter: 'text', weightFilter: 'heavy', sortMode: 'weight_desc' })
    const clear = filter.getByRole('button', { name: '清空', exact: true })
    await expect(clear).toBeVisible()
    const bounds = await clear.boundingBox()
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(844)
    if (width === 390) {
      // 窄屏标签应保持单行，不能被选择器挤成逐字竖排。
      const labelHeights = await filter.locator('.native-select-label').evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().height))
      expect(labelHeights.every((height) => height <= 24)).toBe(true)
    }
    if (process.env.FIGMA_IMPLEMENTATION_ARTIFACTS) await page.screenshot({ path: `${process.env.FIGMA_IMPLEMENTATION_ARTIFACTS}/filters-${theme}-${width}-${test.info().project.name}.png` })
    await clear.click()
    for (const name of ['时间范围', '状态', '素材类型', '权重']) await expect(select(name)).toHaveValue('all')
    await expect(select('排序')).toHaveValue('created_desc')
    await expect.poll(() => queries.at(-1)).toMatchObject({ statusFilter: 'all', typeFilter: 'all', weightFilter: 'all', sortMode: 'created_desc' })
    await expect.poll(() => queries.at(-1)?.createdWithinDays).toBeUndefined()
    await filter.getByRole('button', { name: '应用筛选', exact: true }).click()
    await expect(filter).toHaveCount(0)
    await expect(trigger).toHaveText('筛选与库操作')
    const search = page.locator('.material-library-dialog').getByPlaceholder('搜索素材', { exact: true })
    await search.fill('练习')
    await trigger.click()
    await filter.getByRole('button', { name: '清空', exact: true }).click()
    await filter.getByRole('button', { name: '应用筛选', exact: true }).click()
    await expect(search).toHaveValue('练习')
  })
}