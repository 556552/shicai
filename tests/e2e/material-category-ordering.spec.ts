import { expect, test, type Locator, type Page } from '@playwright/test'

type Category = { id: number; name: string; parentId: number | null; sortOrder: number; groupCount: number; createdAt: string; updatedAt: string }
type Move = { id: number; parentId: number | null; beforeCategoryId: number | null }

async function openCategories(page: Page) {
  const createdAt = '2026-11-03 10:00:00'
  const category = (id: number, name: string, sortOrder: number, parentId: number | null = null): Category => ({ id, name, sortOrder, parentId, groupCount: 1, createdAt, updatedAt: createdAt })
  const items = [{ id: 1, groupId: 1, itemType: 'text', title: null, value: '分类排序验收素材', tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, contentHash: null, createdAt, updatedAt: createdAt }]
  const data = {
    activeGroupId: 1, dbConfig: { driver: 'sqlite', database: 'category_ordering', path: '/tmp/category-ordering-fixture.sqlite3', host: '', user: '', password: '', port: 0 },
    status: { ok: true, message: '分类排序验收' },
    categories: [category(1, '工作', 0), category(2, '学习', 1), category(3, '生活', 2), category(4, '归档', 3), category(11, '项目甲', 0, 1), category(12, '项目乙', 1, 1)],
    groups: [{ id: 1, name: '分类测试库', categoryId: 1, itemCount: 1, enabledCount: 1, createdAt, updatedAt: createdAt }], items,
    materialPage: { total: 1, limit: 60, offset: 0, hasMore: false },
    history: [], historyPage: { total: 0, limit: 60, offset: 0, hasMore: false }, presets: [], tagStats: [],
    quoteGroups: [{ id: 1, name: '默认语录库', itemCount: 0, createdAt, updatedAt: createdAt }], quoteItems: [],
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { totalPlans: 0, totalReviews: 0, reviewedCount: 0, pendingCount: 0, dueCount: 0, overdueCount: 0, todayDueCount: 0, leechCount: 0, recallRate: 0, completionRate: 0, shouldNotify: false, notificationDate: '', notificationText: '' } },
    settings: { pinnedMaterialCategoryIds: [] as number[], defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, resultDisplayMode: 'auto', resultDensity: 'standard', theme: 'dark', language: 'zh-CN', memoryEnabled: false, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryMaxDailyReviews: 50, memoryDesiredRetention: 0.9 },
  }
  const state = { failNextMove: false, failNextPin: false, moves: [] as Move[], pins: [] as number[][] }
  await page.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown>
    let response: unknown = {}
    if (command === 'access_status') response = { required: false, authenticated: true }
    if (command === 'load_app_data') response = data
    if (command === 'save_app_settings') {
      const settings = payload.settings as Partial<typeof data.settings>
      if (settings.pinnedMaterialCategoryIds) {
        state.pins.push(settings.pinnedMaterialCategoryIds)
        if (state.failNextPin) {
          state.failNextPin = false
          return route.fulfill({ status: 503, json: { error: '分类置顶保存失败，请重试' } })
        }
      }
      Object.assign(data.settings, settings)
      response = { message: '设置已保存', data }
    }
    if (command === 'move_material_category') {
      const move = payload as Move
      state.moves.push(move)
      if (state.failNextMove) {
        state.failNextMove = false
        return route.fulfill({ status: 503, json: { error: '分类排序保存失败，请重试' } })
      }
      const source = data.categories.find((entry) => entry.id === move.id)!
      const siblings = data.categories.filter((entry) => entry.parentId === move.parentId && entry.id !== source.id).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      const before = siblings.findIndex((entry) => entry.id === move.beforeCategoryId)
      siblings.splice(before < 0 ? siblings.length : before, 0, source)
      siblings.forEach((entry, index) => { entry.sortOrder = index })
      source.parentId = move.parentId
      response = { message: '分类排序已保存', data }
    }
    if (command === 'load_app_resources') {
      const slices = { materials: { activeGroupId: 1, groups: data.groups, categories: data.categories, items, materialPage: data.materialPage }, settings: { settings: data.settings, presets: [] }, tags: { tagStats: [] }, quotes: { quoteGroups: data.quoteGroups, quoteItems: [], quoteItemsTotal: 0, quoteItemsTruncated: false }, history: { history: [], historyPage: data.historyPage }, memory: { memory: data.memory } }
      response = { resources: slices, versions: Object.fromEntries(Object.keys(slices).map((name) => [name, 1])) }
    }
    if (command === 'load_material_page') response = { items, total: 1, limit: 60, offset: 0, hasMore: false }
    if (command === 'load_items_for_groups') response = items
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command ?? '')) response = []
    if (command === 'load_workflow_launcher_state') response = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 }
    if (command === 'load_history_page' || command === 'load_tag_center' || command === 'load_quote_page') response = { items: [], tags: [], total: 0, hasMore: false }
    if (command === 'list_background_assets') response = { items: [], total: 0, limit: 60, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') response = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    await route.fulfill({ json: response })
  })
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.material-category-outline')).toBeVisible()
  return state
}

function row(page: Page, id: number, mobile = false) {
  return page.locator(`.material-category-outline .category-outline-${mobile ? 'mobile-list' : 'tree'} [data-category-key="category:${id}"]`)
}

async function expectRoots(page: Page, names: string[], mobile = false) {
  const rows = page.locator(mobile ? '.material-category-outline .category-outline-mobile-row' : '.material-category-outline [role="treeitem"][aria-level="1"]')
  await expect(rows.locator('.category-outline-label')).toHaveText(names)
}

async function drag(source: Locator, target: Locator, after = false) {
  const box = await target.boundingBox()
  await source.dragTo(target, { sourcePosition: { x: 70, y: 12 }, targetPosition: { x: 70, y: after ? box!.height - 3 : 3 } })
}

test('category drag reorders both directions and survives reload without changing the hierarchy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  await drag(row(page, 4), row(page, 1))
  await expectRoots(page, ['归档', '工作', '学习', '生活'])
  expect(state.moves.at(-1)).toMatchObject({ id: 4, parentId: null, beforeCategoryId: 1 })
  await drag(row(page, 4), row(page, 3), true)
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  expect(state.moves.at(-1)).toMatchObject({ id: 4, parentId: null, beforeCategoryId: null })
  await page.getByRole('button', { name: '展开 工作', exact: true }).click()
  await drag(row(page, 12), row(page, 11))
  expect(state.moves.at(-1)).toMatchObject({ id: 12, parentId: 1, beforeCategoryId: 11 })
  await expect(page.locator('.material-category-outline [role="treeitem"][aria-level="2"] .category-outline-label')).toHaveText(['项目乙', '项目甲'])
  await drag(row(page, 11), row(page, 2))
  expect(state.moves).toHaveLength(3)
  await page.reload()
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  await expect(page.locator('.material-category-outline [role="treeitem"][aria-level="2"] .category-outline-label')).toHaveText(['项目乙', '项目甲'])
})

test('pins persist, preserve sibling boundaries and can be removed without losing the saved order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  await row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await expectRoots(page, ['生活', '工作', '学习', '归档'])
  expect(state.pins.at(-1)).toEqual([3])
  await drag(row(page, 2), row(page, 3))
  expect(state.moves).toHaveLength(0)
  await page.reload()
  await expectRoots(page, ['生活', '工作', '学习', '归档'])
  if (process.env.CATEGORY_ORDERING_ARTIFACTS) {
    await row(page, 3).hover()
    await page.locator('.material-library-browser').screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/category-ordering-desktop.png` })
  }
  await row(page, 3).getByRole('button', { name: '取消置顶分类 生活', exact: true }).click()
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  expect(state.pins.at(-1)).toEqual([])
  await row(page, 2).focus()
  await row(page, 2).press('Alt+ArrowUp')
  await expectRoots(page, ['学习', '工作', '生活', '归档'])
})

test('failed category writes leave the visible order and pin state unchanged and permit retry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  state.failNextMove = true
  await drag(row(page, 4), row(page, 1))
  await expect.poll(() => state.moves.length).toBe(1)
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  await expect(page.getByText('分类排序保存失败，请重试', { exact: true }).first()).toBeVisible()
  await drag(row(page, 4), row(page, 1))
  await expectRoots(page, ['归档', '工作', '学习', '生活'])
  state.failNextPin = true
  await row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await expect(page.getByText('分类置顶保存失败，请重试', { exact: true }).first()).toBeVisible()
  await expectRoots(page, ['归档', '工作', '学习', '生活'])
  await expect(row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true })).toBeEnabled()
  await row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await expectRoots(page, ['生活', '归档', '工作', '学习'])
})

test.describe('touch category ordering', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('the touch handle reorders on mobile while pin actions remain accessible', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '真实触摸拖动通过 Chromium CDP 派发')
    const state = await openCategories(page)
    const handle = row(page, 2, true).getByRole('button', { name: '拖动排序 学习', exact: true })
    // 同时露出起点与目标，落点避开列表边缘的自动滚动区。
    await row(page, 1, true).evaluate(element => {
      const list = element.closest('.material-category-list')!
      list.scrollTop += element.getBoundingClientRect().top - list.getBoundingClientRect().top - 48
    })
    await expect(handle).toBeInViewport({ ratio: 1 })
    const from = await handle.boundingBox()
    const to = await row(page, 1, true).boundingBox()
    const session = await page.context().newCDPSession(page)
    // 使用可信触摸事件，验证 pointer capture 与 touch-action，而非直接调用业务回调。
    const x = from!.x + from!.width / 2
    const y = from!.y + from!.height / 2
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 12 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
    await expect(row(page, 2, true)).not.toHaveAttribute('data-dragging', 'true')
    expect(state.moves).toHaveLength(0)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 12 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to!.x + 70, y: to!.y + to!.height / 4 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
    await expectRoots(page, ['学习', '工作', '生活', '归档'], true)
    expect(state.moves.at(-1)).toMatchObject({ id: 2, parentId: null, beforeCategoryId: 1 })
    await row(page, 4, true).getByRole('button', { name: '置顶分类 归档', exact: true }).tap()
    await expectRoots(page, ['归档', '学习', '工作', '生活'], true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    if (process.env.CATEGORY_ORDERING_ARTIFACTS) await page.screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/category-ordering-mobile.png` })
  })
})