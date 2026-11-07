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

async function fixture(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
  const state = await openCategories(page, { groups, settings: { defaultGenerationCount: 1, generationSourceScope: { kind: 'group', groupId: 1, categoryId: 1 } } })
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
  return { state, picker, root, draws, contents, card }
}

async function apply(picker: Locator) { await picker.getByRole('button', { name: '应用范围', exact: true }).click(); await expect(picker).toBeHidden() }
async function generate(scope: Locator, count?: number) {
  if (count !== undefined) await scope.getByRole('spinbutton', { name: '生成数量', exact: true }).fill(String(count))
  await scope.getByTestId('generation-submit').click()
}

for (const mobile of [false, true]) {
  test(`selected categories produce categories before libraries, modules and material (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const { picker, root, draws, contents, card } = await fixture(page, mobile)
    await picker.getByRole('radio', { name: '大类', exact: true }).click()
    await picker.getByRole('checkbox', { name: '多选范围', exact: true }).check()
    await expect(picker.getByRole('button', { name: '应用范围', exact: true })).toBeDisabled()
    await card('工作').click()
    await card('学习').click()
    await apply(picker)
    await expect(root.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('2')
    await generate(root)
    await expect(root.locator('[data-generation-category-id]')).toHaveCount(2)
    expect(draws[0]).toMatchObject({ source: { kind: 'categories', categoryIds: [1, 2] }, target: 'category', count: 2, allowRepeat: false })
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
    const { picker, root, draws, contents, card } = await fixture(page, mobile)
    const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
    await expect(picker.getByRole('radio', { name: '大素材库', exact: true })).toBeChecked()
    await picker.getByRole('checkbox', { name: '多选范围', exact: true }).check()
    await card('普通资料').click()
    await card('工作大库').click()
    await card('学习大库').click()
    await picker.getByRole('button', { name: '取消', exact: true }).click()
    expect(draws).toHaveLength(0)
    await trigger.click()
    await picker.getByRole('checkbox', { name: '多选范围', exact: true }).check()
    await card('普通资料').click()
    await card('工作大库').click()
    await card('学习大库').click()
    await apply(picker)
    await generate(root)
    await expect(root.locator('[data-generation-library-id]')).toHaveCount(2)
    expect(draws.at(-1)).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [10, 20] }, target: 'library', count: 2 })
    expect(contents).toHaveLength(0)
    await root.getByRole('button', { name: '打开 学习大库 的生成设置', exact: true }).click()
    const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
    await generate(stage, 1)
    await expect(stage.locator('[data-generation-module-id]')).toHaveCount(1)
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await trigger.click()
    await picker.getByRole('radio', { name: '小素材库', exact: true }).click()
    await card('工作小库甲').click()
    await card('学习小库').click()
    await apply(picker)
    await generate(root)
    await expect(root.locator('[data-generation-module-id]')).toHaveCount(2)
    expect(draws.at(-1)).toMatchObject({ source: { kind: 'selection', target: 'module', groupIds: [11, 21] }, count: 2 })
    await root.getByRole('button', { name: '打开 学习小库 的生成设置', exact: true }).click()
    await generate(stage, 1)
    await expect.poll(() => contents.at(-1)?.source).toMatchObject({ kind: 'group', groupId: 21, selectionPath: { libraryId: 20, moduleId: 21 } })
    await expect(stage.getByTestId('generation-results')).toContainText('来自小库 21 的素材')
    await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
    await trigger.click()
    await picker.getByRole('checkbox', { name: '多选范围', exact: true }).uncheck()
    await card('工作小库乙').click()
    await apply(picker)
    await generate(root)
    await expect(root.locator('[data-generation-module-id]')).toHaveCount(1)
    expect(draws.at(-1)).toMatchObject({ source: { kind: 'selection', target: 'module', groupIds: [12] }, count: 1 })
  })
}

test('one selected category stays selected across filters and generates one category', async ({ page }) => {
  const { picker, root, draws, card, contents } = await fixture(page, false)
  await picker.getByRole('radio', { name: '大类', exact: true }).click()
  await card('工作').click()
  await picker.getByRole('tree', { name: '生成范围分类', exact: true }).getByText('学习', { exact: true }).click()
  await expect(card('工作')).toHaveCount(0)
  await expect(picker.locator('.generator-source-summary')).toContainText('工作')
  await apply(picker)
  await generate(root)
  await expect(root.locator('[data-generation-category-id]')).toHaveCount(1)
  expect(draws[0]).toMatchObject({ target: 'category', source: { kind: 'categories', categoryIds: [1] }, count: 1 })
  expect(contents).toHaveLength(0)
})