import { expect, test, type Locator, type Page } from '@playwright/test'
import { materialHierarchySourceCandidates, resolveMaterialHierarchySelection } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroup } from '../../src/modules/appSupport'
import type { MaterialNodeDrawRequest } from '../../src/modules/materialHierarchyTypes'
import { openCategories } from './material-category-fixture'

const groups = [
  { id: 1, name: '普通资料', categoryId: 1, itemCount: 1, enabledCount: 1 },
  { id: 10, name: '工作大库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 2, aggregateEnabledCount: 2 },
  { id: 11, name: '工作小库甲', categoryId: 1, parentGroupId: 10, itemCount: 1, enabledCount: 1 },
  { id: 12, name: '工作小库乙', categoryId: 1, parentGroupId: 10, itemCount: 1, enabledCount: 1 },
  { id: 20, name: '学习大库', categoryId: 2, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 1, aggregateEnabledCount: 1 },
  { id: 21, name: '学习小库', categoryId: 2, parentGroupId: 20, itemCount: 1, enabledCount: 1 },
  { id: 30, name: '未选大库', categoryId: 2, itemCount: 1, enabledCount: 1 },
]

async function fixture(page: Page, mobile: boolean, fixtureGroups = groups) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
  const state = await openCategories(page, { groups: fixtureGroups, settings: { defaultGenerationCount: 1, generationSourceScope: { kind: 'group', groupId: 1, categoryId: 1 } } })
  const catalog = state.data.groups.map((group) => ({ ...group, displayConfig: {} })) as MaterialGroup[]
  const draws: MaterialNodeDrawRequest[] = []
  const contents: Array<{ source: { kind: string; groupId: number; selectionPath?: { libraryId: number; moduleId?: number } } }> = []
  await page.route('**/api/generate_material_node_selection', (route) => {
    const request = route.request().postDataJSON() as MaterialNodeDrawRequest
    draws.push(request)
    const candidates = resolveMaterialHierarchySelection(materialHierarchySourceCandidates(catalog, state.data.categories, request.source), request.candidateIds, request.target).nodes
    if (!candidates.length || !request.allowRepeat && request.count > candidates.length) return route.fulfill({ status: 422, json: { error: '当前候选不足' } })
    return route.fulfill({ json: { nodes: Array.from({ length: request.count }, (_, index) => candidates[index % candidates.length]), meta: { target: request.target, candidateCount: candidates.length, seed: request.seed, poolHash: 'nodes', rng: 'seeded' } } })
  })
  const item = (id: number) => ({ ...state.data.items[0], id: id * 100, groupId: id, value: `来自小库 ${id} 的素材` })
  await page.route('**/api/load_material_page', (route) => {
    const id = (route.request().postDataJSON() as { groupId: number }).groupId
    return route.fulfill({ json: { items: [item(id)], total: 1, hasMore: false, limit: 60, offset: 0 } })
  })
  await page.route('**/api/generate_random_selection', (route) => {
    const request = route.request().postDataJSON() as typeof contents[number]
    contents.push(request)
    const entry = item(request.source.groupId)
    return route.fulfill({ json: { selections: [{ id: entry.id, groupId: entry.groupId, uniqueKey: `item:${entry.id}`, value: entry.value, weight: 1, item: entry, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }], meta: { generatedAt: '2026-11-07T12:00:00Z', candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1, engine: 'server' } } })
  })
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 1 } }))
  await page.route('**/api/pick_background_asset', (route) => route.fulfill({ json: null }))
  await page.locator(mobile ? '.mobile-nav [data-mobile-tab-value="generator"]' : '.module-nav-generator').click()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const root = page.getByRole('region', { name: '分类逐层生成', exact: true })
  const card = (name: string) => picker.locator('.generator-source-group').filter({ has: page.getByText(name, { exact: true }) })
  const directory = (name: string) => picker.getByRole('tree', { name: '生成范围目录', exact: true }).getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })
  return { state, picker, root, draws, contents, card, directory }
}

async function apply(picker: Locator) { await picker.getByRole('button', { name: '应用范围', exact: true }).click(); await expect(picker).toBeHidden() }
async function generate(scope: Locator, count?: number) {
  if (count !== undefined) await scope.getByRole('spinbutton', { name: '生成数量', exact: true }).fill(String(count))
  await scope.getByTestId('generation-submit').click()
}

for (const mobile of [false, true]) {
  test(`selected categories produce categories before libraries, modules and material (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const { picker, root, draws, contents, directory } = await fixture(page, mobile)
    await expect(picker.getByRole('radio', { name: '大类', exact: true })).toHaveCount(0)
    await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
    await expect(picker.getByRole('button', { name: '应用范围', exact: true })).toBeDisabled()
    await directory('工作').click()
    await directory('学习').click()
    await expect(directory('工作')).toHaveAttribute('aria-selected', 'true')
    await expect(directory('学习')).toHaveAttribute('aria-selected', 'true')
    await apply(picker)
    await expect(root.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('100')
    await generate(root, 2)
    await expect(root.locator('[data-generation-category-id]')).toHaveCount(2)
    expect(draws[0]).toMatchObject({ source: { kind: 'categories', categoryIds: [1, 2] }, target: 'category', count: 2, allowRepeat: true })
    expect(contents).toHaveLength(0)
    await root.getByRole('button', { name: '打开 工作 的生成设置', exact: true }).click()
    const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
    await generate(stage, 1)
    await expect(stage.locator('[data-generation-library-id]')).toHaveCount(1)
    // 重新抽取指定父库，继续进入模块与素材，不能越层直接合池生成。
    const range = stage.locator('summary').filter({ hasText: /^素材库候选范围/ })
    await range.click()
    await stage.getByRole('radio', { name: '指定候选', exact: true }).click()
    await stage.getByRole('checkbox', { name: '普通资料', exact: true }).uncheck()
    await generate(stage, 1)
    await stage.getByRole('button', { name: '打开 工作大库 的生成设置', exact: true }).click()
    await generate(stage, 1)
    await stage.getByRole('button', { name: '打开 工作小库甲 的生成设置', exact: true }).click()
    await generate(stage, 1)
    await expect(stage.getByTestId('generation-results')).toContainText('来自小库 11 的素材')
    expect(contents[0].source).toMatchObject({ kind: 'group', groupId: 11, selectionPath: { libraryId: 10, moduleId: 11 } })
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await expect(stage.locator('[data-generation-module-id]')).toHaveCount(1)
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await expect(stage.locator('[data-generation-library-id]')).toHaveCount(1)
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await expect(stage).toBeHidden()
    await expect(root.locator('[data-generation-category-id]')).toHaveCount(2)
  })

  test(`explicit large and small libraries remain node results across categories (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const { picker, root, draws, contents, card, directory } = await fixture(page, mobile)
    const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
    await expect(card('普通资料')).toHaveAttribute('aria-checked', 'true')
    await card('普通资料').click()
    await card('工作大库').click()
    await card('学习大库').click()
    await picker.getByRole('button', { name: '取消', exact: true }).click()
    expect(draws).toHaveLength(0)
    await trigger.click()
    await card('普通资料').click()
    await card('工作大库').click()
    await card('学习大库').click()
    await apply(picker)
    await generate(root, 2)
    await expect(root.locator('[data-generation-library-id]')).toHaveCount(2)
    expect(draws.at(-1)).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [10, 20] }, target: 'library', count: 2 })
    expect(contents).toHaveLength(0)
    await root.getByRole('button', { name: '打开 学习大库 的生成设置', exact: true }).click()
    const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
    await generate(stage, 1)
    await expect(stage.locator('[data-generation-module-id]')).toHaveCount(1)
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await trigger.click()
    await picker.getByRole('button', { name: '展开 工作大库', exact: true }).click()
    await picker.getByRole('button', { name: '展开 学习大库', exact: true }).click()
    await directory('工作小库甲').click()
    await directory('学习小库').click()
    await expect(directory('工作大库')).toHaveAttribute('aria-selected', 'false')
    await expect(directory('工作小库甲')).toHaveAttribute('aria-selected', 'true')
    await expect(directory('学习小库')).toHaveAttribute('aria-selected', 'true')
    await apply(picker)
    await generate(root, 2)
    await expect(root.locator('[data-generation-module-id]')).toHaveCount(2)
    expect(draws.at(-1)).toMatchObject({ source: { kind: 'selection', target: 'module', groupIds: [11, 21] }, count: 2 })
    await root.getByRole('button', { name: '打开 学习小库 的生成设置', exact: true }).click()
    await generate(stage, 1)
    await expect.poll(() => contents.at(-1)?.source).toMatchObject({ kind: 'group', groupId: 21, selectionPath: { libraryId: 20, moduleId: 21 } })
    await expect(stage.getByTestId('generation-results')).toContainText('来自小库 21 的素材')
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await trigger.click()
    await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
    await card('工作小库乙').click()
    await apply(picker)
    await generate(root, 1)
    await expect(root.locator('[data-generation-module-id]')).toHaveCount(1)
    expect(draws.at(-1)).toMatchObject({ source: { kind: 'selection', target: 'module', groupIds: [12] }, count: 1 })
  })
}

test('directory categories toggle directly and remain selected while browsing or searching', async ({ page }) => {
  const { picker, root, draws, directory, contents } = await fixture(page, false)
  await expect(picker.getByRole('radio', { name: '大类', exact: true })).toHaveCount(0)
  await expect(picker.getByRole('checkbox', { name: '多选范围', exact: true })).toHaveCount(0)
  await directory('工作').click()
  await expect(picker.locator('.generator-source-summary')).toContainText('工作 · 大类')
  await directory('工作').click()
  await expect(picker.getByRole('button', { name: '应用范围', exact: true })).toBeDisabled()
  await directory('工作').click()
  await picker.getByRole('button', { name: '全部分类', exact: true }).click()
  await picker.getByRole('searchbox', { name: '查找生成范围', exact: true }).fill('学习小库')
  await expect(directory('工作')).toHaveAttribute('aria-selected', 'true')
  await expect(picker.locator('.generator-source-summary')).toContainText('工作 · 大类')
  await apply(picker)
  await generate(root, 1)
  await expect(root.locator('[data-generation-category-id]')).toHaveCount(1)
  expect(draws[0]).toMatchObject({ target: 'category', source: { kind: 'categories', categoryIds: [1] }, count: 1 })
  expect(contents).toHaveLength(0)
})

test('a narrow picker keeps multi-selection and apply reachable without a level tab', async ({ page }) => {
  const { picker, card, root, draws, directory } = await fixture(page, true)
  await page.setViewportSize({ width: 320, height: 700 })
  const search = picker.getByRole('searchbox', { name: '查找生成范围', exact: true })
  const applyButton = picker.getByRole('button', { name: '应用范围', exact: true })
  await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
  await search.fill('大库')
  await card('工作大库').click()
  await expect(card('工作大库')).toHaveAttribute('aria-checked', 'true')
  await card('学习大库').click()
  await expect(card('工作大库')).toHaveAttribute('aria-checked', 'true')
  await expect(card('学习大库')).toHaveAttribute('aria-checked', 'true')
  // 展开目录仅供浏览，不把两个大库替换为分类来源。
  await picker.getByRole('button', { name: '展开 工作大库', exact: true }).click()
  await expect(directory('工作大库')).toHaveAttribute('aria-selected', 'true')
  await expect(directory('学习大库')).toHaveAttribute('aria-selected', 'true')
  await expect(search).toBeInViewport({ ratio: 0.99 })
  await expect(applyButton).toBeInViewport({ ratio: 0.99 })
  expect(await picker.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.SOURCE_PICKER_ARTIFACTS) await picker.screenshot({ path: `${process.env.SOURCE_PICKER_ARTIFACTS}/generator-direct-multiple-${test.info().project.name}.png` })
  await apply(picker)
  await generate(root, 2)
  expect(draws[0]).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [10, 20] }, count: 2 })
})

for (const mobile of [false, true]) {
  test(`six same-level libraries including an empty library can all be selected (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const libraries = Array.from({ length: 6 }, (_, index) => ({ ...groups[0], id: index + 1, name: `验收大库 ${index + 1}`, itemCount: index === 5 ? 0 : 1, enabledCount: index === 5 ? 0 : 1 }))
    const { picker, card, root, draws } = await fixture(page, mobile, libraries)
    await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
    for (const library of libraries) {
      await expect(card(library.name)).toBeEnabled()
      await card(library.name).click()
    }
    for (const library of libraries) await expect(card(library.name)).toHaveAttribute('aria-checked', 'true')
    await expect(picker.locator('.generator-source-summary')).toContainText('已选 6 个大素材库')
    await apply(picker)
    await generate(root, 6)
    await expect(root.locator('[data-generation-library-id]')).toHaveCount(6)
    expect(draws[0]).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [1, 2, 3, 4, 5, 6] }, count: 6 })
  })
}

test('large and small libraries have separate sections and explain unavailable modules', async ({ page }) => {
  const catalog = [...groups, { ...groups[0], id: 22, name: '空小库', categoryId: 2, parentGroupId: 20, itemCount: 0, enabledCount: 0 }]
  const { picker, card } = await fixture(page, false, catalog)
  await expect(picker.getByRole('heading', { name: '大素材库', exact: true })).toHaveCount(1)
  await expect(picker.getByRole('heading', { name: '小素材库', exact: true })).toHaveCount(1)
  const levels = await picker.locator('[data-generation-node-level]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-generation-node-level')))
  expect(levels.lastIndexOf('library')).toBeLessThan(levels.indexOf('module'))
  await expect(card('空小库')).toBeDisabled()
  await expect(card('空小库')).toContainText('暂无可用素材')
  await expect(card('空小库')).toHaveAttribute('title', /学习 › 学习大库 › 空小库/)
  await card('工作大库').click()
  await expect(card('普通资料')).toHaveAttribute('aria-checked', 'true')
  await expect(card('工作大库')).toHaveAttribute('aria-checked', 'true')
  await card('工作小库甲').click()
  await expect(card('工作小库甲')).toHaveAttribute('aria-checked', 'true')
  await expect(card('普通资料')).toHaveAttribute('aria-checked', 'false')
  await expect(card('工作大库')).toHaveAttribute('aria-checked', 'false')
  await expect(picker.locator('.generator-source-summary')).toContainText('工作小库甲 · 小素材库')
})

for (const mobile of [false, true]) {
  test(`source picker keeps concise cards and a single selection summary (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const description = '这个完整说明只在查看来源详情时展示'
    const { picker, card } = await fixture(page, mobile, groups.map((group) => ({ ...group, description })))
    await expect(card('工作大库')).toContainText('2 个小库')
    await expect(card('工作小库甲')).toContainText('工作大库 · 1 条素材')
    await expect(card('工作小库甲')).not.toContainText(description)
    await expect(card('工作小库甲')).toHaveAttribute('title', new RegExp(`工作 › 工作大库 › 工作小库甲.*`))
    await expect(card('普通资料')).toContainText('1 条素材')
    await expect(picker.getByText('搜索与展开目录保留选择', { exact: false })).toHaveCount(0)
    await expect(picker.getByText('当前选择层级，可继续多选', { exact: false })).toHaveCount(0)
    await expect(picker.locator('.generator-source-summary small')).toHaveCount(0)
    await card('工作大库').click()
    await expect(picker.locator('.generator-source-summary')).toContainText('已选 2 个大素材库')
    if (process.env.SOURCE_PICKER_ARTIFACTS) await picker.screenshot({ path: `${process.env.SOURCE_PICKER_ARTIFACTS}/generator-source-refined-${mobile ? 'mobile' : 'desktop'}-${test.info().project.name}.png` })
  })
}

test('selected scopes can be reviewed across search, categories and paginated libraries', async ({ page }) => {
  const many = [...groups, ...Array.from({ length: 170 }, (_, index) => ({ ...groups[0], id: index + 100, name: `更多资料 ${index + 1}` }))]
  const { picker, card, directory } = await fixture(page, false, many)
  await expect(picker.getByRole('heading', { name: '小素材库', exact: true })).toBeVisible()
  await expect(card('工作小库甲')).toHaveCount(1)
  const search = picker.getByRole('searchbox', { name: '查找生成范围', exact: true })
  await search.fill('更多资料 170')
  await card('更多资料 170').click()
  await search.fill('完全无匹配')
  await picker.getByRole('button', { name: '查看已选 2 项', exact: true }).click()
  const selected = picker.getByRole('group', { name: '已选生成范围', exact: true })
  await expect(selected.getByRole('checkbox')).toHaveCount(2)
  await selected.getByRole('checkbox', { name: '普通资料', exact: true }).click()
  await expect(picker.locator('.generator-source-summary')).toContainText('更多资料 170')
  await picker.getByRole('button', { name: '返回目录', exact: true }).click()
  await expect(search).toHaveValue('完全无匹配')
  await picker.getByRole('button', { name: '清除搜索', exact: true }).click()
  await directory('工作').click()
  await directory('学习').click()
  await picker.getByRole('button', { name: '查看已选 2 项', exact: true }).click()
  await expect(selected.getByRole('checkbox', { name: '工作', exact: true })).toBeVisible()
  await selected.getByRole('checkbox', { name: '学习', exact: true }).click()
  await expect(picker.locator('.generator-source-summary')).toContainText('工作 · 大类')
})

test('a deleted selected library can be removed without losing the remaining scope', async ({ page }) => {
  const { state, picker, card } = await fixture(page, false)
  await card('工作大库').click()
  state.data.groups = state.data.groups.filter((group) => group.id !== 1)
  state.data.activeGroupId = 10
  await page.evaluate(async () => {
    const events = await import('../../src/serverEvents.ts')
    events.applyServerInvalidation({ eventId: 1001, command: 'archive_group', resources: [{ name: 'materials', version: 1001 }] }, true)
  })
  await expect(picker.locator('.generator-source-summary')).toContainText('所选范围已失效')
  await expect(picker.getByRole('button', { name: '应用范围', exact: true })).toBeDisabled()
  await picker.getByRole('button', { name: '查看已选 2 项', exact: true }).click()
  await picker.getByRole('checkbox', { name: '来源已失效', exact: true }).click()
  await expect(picker.getByRole('checkbox', { name: '工作大库', exact: true })).toBeChecked()
  await expect(picker.getByRole('button', { name: '应用范围', exact: true })).toBeEnabled()
  await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
  await expect(picker.getByText('尚未选择范围', { exact: true })).toBeVisible()
  await picker.getByRole('button', { name: '返回目录', exact: true }).click()
  const search = picker.getByRole('searchbox', { name: '查找生成范围', exact: true })
  await search.fill('没有这个名称')
  await picker.getByRole('button', { name: '查看全部素材库', exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(card('工作大库')).toBeVisible()
})