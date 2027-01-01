import { expect, type Page } from '@playwright/test'

type Category = { id: number; name: string; parentId: number | null; sortOrder: number; groupCount: number; itemCount: number; createdAt: string; updatedAt: string }
type FixtureGroup = { id: number; name: string; categoryId: number | null; parentGroupId?: number | null; contentMode?: 'direct' | 'modules' | 'mixed'; moduleCount?: number; availableModuleCount?: number; aggregateItemCount?: number; aggregateEnabledCount?: number; itemCount?: number; enabledCount?: number; sizeBytes?: number; lastUpdatedAt?: string; createdAt?: string; updatedAt?: string; description?: string }
type Move = { id: number; parentId: number | null; beforeCategoryId: number | null }

export async function openCategories(page: Page, options: { groups?: FixtureGroup[]; multipleGroups?: boolean; settings?: Record<string, unknown>; categoryNames?: Record<number, string> } = {}) {
  const createdAt = '2026-11-03 10:00:00'
  const category = (id: number, name: string, sortOrder: number, parentId: number | null = null): Category => ({ id, name: options.categoryNames?.[id] ?? name, sortOrder, parentId, groupCount: 1, itemCount: 1, createdAt, updatedAt: createdAt })
  const items = [{ id: 1, groupId: 1, itemType: 'text', title: null, value: '分类排序验收素材', tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, contentHash: null, createdAt, updatedAt: createdAt }]
  const data = {
    activeGroupId: 1, dbConfig: { driver: 'sqlite', database: 'category_ordering', path: '/tmp/category-ordering-fixture.sqlite3', host: '', user: '', password: '', port: 0 },
    status: { ok: true, message: '分类排序验收' },
    categories: [category(1, '工作', 0), category(2, '学习', 1), category(3, '生活', 2), category(4, '归档', 3), category(11, '项目甲', 0, 1), category(12, '项目乙', 1, 1)],
    groups: (options.groups ?? (options.multipleGroups ? ['甲库', '乙库', '丙库', '跨分类库'] : ['分类测试库'])
      .map((name, index) => ({ id: index + 1, name, categoryId: index === 3 ? 2 : 1 })))
      .map((group, index) => ({ sortOrder: index, itemCount: 1, enabledCount: 1, createdAt, updatedAt: createdAt, ...group })), items,
    materialPage: { total: 1, limit: 60, offset: 0, hasMore: false },
    history: [], historyPage: { total: 0, limit: 60, offset: 0, hasMore: false }, presets: [], tagStats: [],
    quoteGroups: [{ id: 1, name: '默认语录库', itemCount: 0, createdAt, updatedAt: createdAt }], quoteItems: [],
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { totalPlans: 0, totalReviews: 0, reviewedCount: 0, pendingCount: 0, dueCount: 0, overdueCount: 0, todayDueCount: 0, leechCount: 0, recallRate: 0, completionRate: 0, shouldNotify: false, notificationDate: '', notificationText: '' } },
    settings: { pinnedMaterialCategoryIds: [] as number[], defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, resultDisplayMode: 'auto', resultDensity: 'standard', theme: 'dark', language: 'zh-CN', memoryEnabled: false, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryMaxDailyReviews: 50, memoryDesiredRetention: 0.9, ...options.settings },
  }
  const state = { data, failNextMove: false, failNextPin: false, failNextSettings: false, settingsWrites: [] as Array<Record<string, unknown>>, moves: [] as Move[], pins: [] as number[][] }
  await page.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown>
    let response: unknown = {}
    if (command === 'access_status') response = { required: false, authenticated: true }
    if (command === 'load_app_data') response = data
    if (command === 'save_app_settings') {
      const settings = payload.settings as Partial<typeof data.settings>
      state.settingsWrites.push(settings)
      if (state.failNextSettings) {
        state.failNextSettings = false
        return route.fulfill({ status: 503, json: { error: '素材库顺序保存失败，请重试' } })
      }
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
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules', 'list_smart_views'].includes(command ?? '')) response = []
    if (command === 'load_workflow_launcher_state') response = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 }
    if (command === 'load_history_page' || command === 'load_tag_center' || command === 'load_quote_page') response = { items: [], tags: [], total: 0, hasMore: false }
    if (command === 'list_background_assets') response = { items: [], total: 0, limit: 60, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') response = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    await route.fulfill({ json: response })
  })
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await showCategoryOutline(page)
  return state
}

// 小屏默认收起目录，按实际入口展开后继续验收分类与层级操作。
export async function showCategoryOutline(page: Page) {
  const outline = page.locator('.material-category-outline')
  await outline.waitFor({ state: 'attached', timeout: 15_000 })
  const collapsed = page.locator('.material-category-heading button[aria-expanded="false"]').filter({ hasText: '大类' })
  if (await collapsed.isVisible()) await collapsed.click()
  await expect(outline).toBeVisible({ timeout: 15_000 })
}