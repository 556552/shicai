import { expect, test, type Locator, type Page, type Route } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import type { GenerationHistory } from '../../src/modules/appSupport'
import { createMaterialCategoryIndex } from '../../src/materialLibraryCategories'

const groups = [
  { id: 1, name: '普通库', categoryId: 1, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 10, name: '课程库', categoryId: 1, description: '课程库说明', contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 4, aggregateEnabledCount: 4 },
  { id: 11, name: '课程模块甲', categoryId: 1, parentGroupId: 10, description: '课程模块说明', contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 12, name: '课程模块乙', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
]
const item = (groupId: number, id = groupId * 100) => ({ id, groupId, itemType: 'text', title: null, value: `来自素材库 ${groupId} 的内容 ${id}`, tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, createdAt: '2026-11-04 10:00:00', updatedAt: '2026-11-04 10:00:00' })

async function chooseCategory(page: Page, name = '工作', checkPicker?: (picker: Locator) => Promise<void>) {
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(picker.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  await picker.locator('.category-outline-label').filter({ hasText: new RegExp(`^${name}$`) }).filter({ visible: true }).click()
  await checkPicker?.(picker)
  await picker.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(picker).toBeHidden()
}

async function openHierarchy(page: Page, options: { catalog?: NonNullable<Parameters<typeof openCategories>[1]>['groups']; checkCategoryPicker?: (picker: Locator) => Promise<void>; useDefaultCount?: boolean } = {}) {
  const state = await openCategories(page, { groups: options.catalog ?? groups })
  const categories = createMaterialCategoryIndex(state.data.categories)
  const draws: Array<Record<string, unknown>> = []
  const generations: Array<Record<string, unknown>> = []
  const histories: Array<Record<string, unknown>> = []
  let failModule = false
  let failContent = false
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const request = route.request().postDataJSON() as Record<string, unknown>
    draws.push(request)
    if (request.target === 'module' && failModule) return route.fulfill({ status: 422, json: { error: '模块抽取失败，请重试' } })
    const source = request.source as { kind?: string; categoryIds?: number[]; groupIds?: number[]; categoryId?: number | null; groupId?: number; contentMode?: string; includeDescendants?: boolean }
    if (request.target === 'category') return route.fulfill({ json: { nodes: state.data.categories.filter((category) => source.categoryIds?.includes(category.id)).map((category) => ({ ...category, nodeKind: 'category' })), meta: { target: 'category', candidateCount: source.categoryIds?.length ?? 0, rng: 'crypto' } } })
    const categoryIds: ReadonlySet<number | null> = source.categoryId != null && source.includeDescendants !== false
      ? categories.descendantIds(source.categoryId) : new Set([source.categoryId ?? null])
    const candidateIds = request.candidateIds as number[] | undefined
    const candidates = state.data.groups.filter((group) => request.target === 'module'
      ? group.parentGroupId === source.groupId
      : group.parentGroupId == null && (source.kind === 'selection' ? source.groupIds?.includes(group.id) : categoryIds.has(group.categoryId)) && (!source.contentMode || source.contentMode === 'all' || group.contentMode === source.contentMode))
      .filter((group) => candidateIds === undefined || candidateIds.includes(group.id))
      .sort((left, right) => Number(right.contentMode === 'modules') - Number(left.contentMode === 'modules') || left.id - right.id)
    const count = Number(request.count)
    if (!candidates.length || !request.allowRepeat && count > candidates.length) return route.fulfill({ status: 422, json: { error: '当前候选不足，请调整生成范围或数量' } })
    const nodes = Array.from({ length: count }, (_, index) => candidates[index % candidates.length])
    await route.fulfill({ json: { nodes, meta: { target: request.target, candidateCount: candidates.length, seed: request.seed, poolHash: `${request.target}-pool`, rng: request.seed ? 'seeded' : 'crypto' } } })
  })
  await page.route('**/api/pick_background_asset', (route) => route.fulfill({ json: null }))
  await page.route('**/api/load_material_page', async (route) => {
    const request = route.request().postDataJSON() as { groupId: number }
    await route.fulfill({ json: { items: [item(request.groupId), item(request.groupId, request.groupId * 100 + 1)], total: 2, limit: 200, offset: 0, hasMore: false } })
  })
  await page.route('**/api/generate_random_selection', async (route) => {
    const request = route.request().postDataJSON() as { source?: { groupId?: number }; rule?: { filters?: { itemIds?: number[] } } }
    generations.push(request)
    if (failContent) return route.fulfill({ status: 409, json: { error: '生成来源已变化，请重新抽取' } })
    const entry = item(request.source?.groupId ?? -1, request.rule?.filters?.itemIds?.[0])
    await route.fulfill({ json: { selections: [{ id: entry.id, groupId: entry.groupId, uniqueKey: `item:${entry.id}`, value: entry.value, weight: 1, item: entry, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }], meta: { generatedAt: '2026-11-04T10:00:00Z', engine: 'server', candidateCount: 2, uniqueCandidateCount: 2, sourceGroupCount: 1 } } })
  })
  await page.route('**/api/save_generation_history', async (route) => {
    histories.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({ json: { historyId: histories.length } })
  })
  if (await page.locator('.module-nav-generator').isVisible()) await page.locator('.module-nav-generator').click()
  else await page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }).click()
  await expect(page.getByRole('radio', { name: '分类逐层生成', exact: true })).toHaveCount(0)
  const scopeWrites = () => state.settingsWrites.filter((settings) => Object.hasOwn(settings, 'generationSourceScope')).length
  const previousScopeWrites = scopeWrites()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await picker.locator('.category-outline-label').filter({ hasText: /^工作$/ }).filter({ visible: true }).click()
  await options.checkCategoryPicker?.(picker)
  await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
  // 此组回归从所选大库进入；分类先抽自身的完整路径由节点来源回归覆盖。
  for (const group of state.data.groups.filter((group) => group.parentGroupId == null && group.categoryId != null && categories.hasDescendant(1, group.categoryId))) {
    await picker.locator('.generator-source-group').filter({ has: page.getByText(group.name, { exact: true }) }).click()
  }
  await picker.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(picker).toBeHidden()
  expect(scopeWrites()).toBe(previousScopeWrites)
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await expect(workspace).toBeVisible()
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill(options.useDefaultCount ? '100' : '1')
  await workspace.getByRole('checkbox', { name: '允许重复', exact: true }).check()
  expect(draws).toHaveLength(0)
  expect(generations).toHaveLength(0)
  return { workspace, draws, generations, histories, state, failContents: (value: boolean) => { failContent = value }, failModules: (value: boolean) => { failModule = value } }
}

test('the library directory shows the hierarchy and draws only selected top-level libraries', async ({ page }) => {
  const { workspace, draws, generations, histories } = await openHierarchy(page, {
    catalog: [...groups,
      { id: 20, name: '空普通库', categoryId: 1, contentMode: 'direct', itemCount: 0, enabledCount: 0 },
      { id: 30, name: '空父库', categoryId: 1, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 0, availableModuleCount: 0, aggregateItemCount: 0, aggregateEnabledCount: 0 },
      { id: 40, name: '项目直属库', categoryId: 11, contentMode: 'direct', itemCount: 2, enabledCount: 2 },
      { id: 50, name: '未归类课程库', categoryId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 },
      { id: 51, name: '未归类课程模块', categoryId: null, parentGroupId: 50, contentMode: 'direct', itemCount: 2, enabledCount: 2 },
    ],
    checkCategoryPicker: async (picker) => {
      const tree = picker.getByRole('tree', { name: '生成范围目录', exact: true })
      const row = (name: string) => tree.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })
      await expect(tree).toBeVisible()
      await expect(picker.locator('.generator-source-groups')).toBeVisible()
      await expect(row('工作')).toHaveAttribute('aria-selected', 'true')
      await expect(row('项目甲')).toHaveAttribute('aria-level', '2')
      await expect(row('项目直属库')).toHaveAttribute('aria-level', '3')
      await expect(row('课程库')).toHaveAttribute('aria-level', '2')
      await expect(row('未分类')).toHaveAttribute('aria-level', '1')
      await expect(row('未归类课程库')).toHaveAttribute('aria-level', '2')
      await row('未归类课程库').getByRole('button', { name: '展开 未归类课程库', exact: true }).click()
      await expect(row('未归类课程模块')).toHaveAttribute('aria-level', '3')
      await expect(row('工作')).toHaveAttribute('aria-selected', 'true')

      await row('课程库').getByText('课程库', { exact: true }).click()
      await row('课程库').getByRole('button', { name: '展开 课程库', exact: true }).click()
      await expect(row('课程库')).toHaveAttribute('aria-selected', 'true')
      await expect(row('课程模块甲')).toHaveAttribute('aria-level', '3')
      await row('课程模块甲').getByText('课程模块甲', { exact: true }).click()
      await expect(row('课程模块甲')).toHaveAttribute('aria-selected', 'true')
      await row('课程库').getByRole('button', { name: '折叠 课程库', exact: true }).click()
      await expect(row('课程模块甲')).toBeHidden()
      await expect(row('项目直属库')).toBeVisible()
      await expect(row('未归类课程模块')).toBeVisible()
      await row('课程库').getByRole('button', { name: '展开 课程库', exact: true }).click()
      await expect(row('课程模块甲')).toBeVisible()
      await row('未分类').getByRole('button', { name: '折叠 未分类', exact: true }).click()
      await expect(row('未归类课程库')).toBeHidden()
      await expect(row('未归类课程模块')).toBeHidden()
      await expect(row('课程模块甲')).toBeVisible()
      await row('未分类').getByRole('button', { name: '展开 未分类', exact: true }).click()

      await row('工作').getByText('工作', { exact: true }).click()
      await expect(row('工作')).toHaveAttribute('aria-selected', 'true')
      await expect(picker.locator('.generator-source-summary')).toContainText('工作 · 大类')
    },
  })
  const generate = workspace.getByTestId('generation-submit')
  const count = workspace.getByRole('spinbutton', { name: '生成数量', exact: true })
  await workspace.getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await count.fill('6')
  await expect(generate).toBeDisabled()
  await count.fill('5')
  await expect(generate).toBeEnabled()
  await generate.click()

  const cards = workspace.locator('[data-generation-library-id]')
  await expect(cards).toHaveCount(5)
  await expect(cards.filter({ hasText: /条(?:可用)?素材/ })).toHaveCount(0)
  expect(await cards.evaluateAll((entries) => entries.map((entry) => Number(entry.getAttribute('data-generation-library-id'))).sort((a, b) => a - b))).toEqual([1, 10, 20, 30, 40])
  expect(draws).toEqual([expect.objectContaining({ source: expect.objectContaining({ kind: 'selection', target: 'library', groupIds: [1, 10, 20, 30, 40] }), target: 'library', count: 5, allowRepeat: false })])
  expect(draws[0]).not.toHaveProperty('candidateIds')

  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await workspace.getByRole('button', { name: '打开 空普通库 的生成设置', exact: true }).click()
  await expect(stage.getByText('当前素材库没有可用素材', { exact: true })).toBeVisible()
  await expect(stage.getByTestId('generation-submit')).toBeDisabled()
  await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await workspace.getByRole('button', { name: '打开 空父库 的生成设置', exact: true }).click()
  await expect(stage.getByText('当前没有可用素材库', { exact: true })).toBeVisible()
  await expect(stage.getByTestId('generation-submit')).toBeDisabled()
  expect(draws).toHaveLength(1)
  expect(generations).toHaveLength(0)
  expect(histories).toHaveLength(0)
})

test('one generation workspace previews each stage and closing returns one level with results intact', async ({ page }, testInfo) => {
  const { workspace, draws, generations, histories } = await openHierarchy(page)
  await workspace.getByText('高级随机设置', { exact: true }).click()
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('library-seed')
  await workspace.getByTestId('generation-submit').click()
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(1)
  expect(draws).toHaveLength(1)
  await expect(page.getByRole('dialog', { name: '素材库抽取结果', exact: true })).toHaveCount(0)

  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const libraries = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await expect(libraries).toBeVisible()
  const box = await libraries.boundingBox()
  expect(box!.width).toBeGreaterThan(page.viewportSize()!.width * 0.97)
  expect(box!.height).toBeGreaterThan(page.viewportSize()!.height * 0.97)
  expect(draws).toHaveLength(1)
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-libraries-${testInfo.project.name}.png` })
  await libraries.getByRole('button', { name: '返回当前生成设置', exact: true }).click()
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(1)

  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  await libraries.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await expect(stage.locator('.generator-home-settings h2')).toHaveText('生成设置')
  await expect(stage.getByTestId('generation-submit')).toBeVisible()
  expect(draws).toHaveLength(1)
  await expect(stage.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('100')
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await stage.getByText('高级随机设置', { exact: true }).click()
  await stage.getByRole('textbox', { name: '模块素材库固定种子', exact: true }).fill('module-seed')
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-settings-${testInfo.project.name}.png` })
  await stage.getByTestId('generation-submit').click()
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(2)
  await expect(stage.locator('[data-generation-module-id="11"]')).toHaveText(/^1\s*课程模块甲$/)
  expect(draws).toHaveLength(2)
  expect(draws[1]).toMatchObject({ target: 'module', source: { kind: 'library', groupId: 10 }, count: 2, seed: 'module-seed' })
  await stage.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const modules = page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true })
  await expect(modules).toBeVisible()
  await expect(modules.locator('[data-generation-module-id="11"]')).toHaveText(/^1\s*课程模块甲$/)
  expect(draws).toHaveLength(2)
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-modules-${testInfo.project.name}.png` })
  await modules.getByRole('button', { name: '返回当前生成设置', exact: true }).click()
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(2)

  await stage.getByRole('button', { name: '打开 课程模块甲 的生成设置', exact: true }).click()
  await expect(stage.getByLabel('当前生成路径', { exact: true })).toContainText('课程模块甲')
  expect(generations).toHaveLength(0)
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await stage.getByTestId('generation-submit').click()
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toHaveCount(0)
  expect(generations).toHaveLength(1)
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 11, selectionPath: { libraryId: 10, moduleId: 11, librarySeed: 'library-seed', moduleSeed: 'module-seed', libraryDrawnIds: [10], moduleDrawnIds: [11, 12] } }, rule: { count: 1 } })
  await expect.poll(() => histories.length).toBe(1)
  await stage.getByTestId('generation-fullscreen').click()
  const content = page.getByRole('dialog', { name: '结果预览', exact: true })
  await expect(content).toContainText('来自素材库 11 的内容')
  expect(generations).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(content).toHaveCount(0)
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
  await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(2)
  await expect(stage.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('2')
  await stage.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(stage).toHaveCount(0)
  await expect(libraries).toBeVisible()
  await expect(libraries.locator('[data-generation-library-id]')).toHaveCount(1)
  await libraries.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(2)
  expect(draws).toHaveLength(2)
  await page.keyboard.press('Escape')
  await expect(stage).toHaveCount(0)
  await expect(libraries).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(libraries).toHaveCount(0)
  await expect(workspace.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('1')
  await expect(workspace.getByRole('textbox', { name: '素材库固定种子', exact: true })).toHaveValue('library-seed')
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-hierarchy-${testInfo.project.name}.png` })
})

test('ordinary sampled libraries use their content settings and explicitly selected material', async ({ page }) => {
  const { workspace, draws, generations } = await openHierarchy(page, { useDefaultCount: true })
  await expect(workspace.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('100')
  await workspace.locator('summary').filter({ hasText: /^素材库候选范围/ }).click()
  await workspace.getByRole('radio', { name: '指定候选', exact: true }).click()
  await workspace.getByRole('checkbox', { name: '普通库', exact: true }).uncheck()
  await workspace.getByRole('checkbox', { name: '课程库', exact: true }).uncheck()
  await expect(workspace.getByTestId('generation-submit')).toBeDisabled()
  expect(draws).toHaveLength(0)
  await workspace.getByRole('checkbox', { name: '普通库', exact: true }).check()
  await workspace.getByTestId('generation-submit').click()
  await expect.poll(() => draws.length).toBe(1)
  expect(draws[0]).toMatchObject({ target: 'library', count: 100, candidateIds: [1] })
  await expect(workspace.getByText(/^已显示 \d+ \/ 100 个$/)).toBeVisible()
  const resultGrid = workspace.getByRole('group', { name: '素材库结果卡片', exact: true })
  expect(await resultGrid.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  await workspace.getByRole('button', { name: '打开 普通库 的生成设置（结果 1）', exact: true }).getByText('1', { exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  expect(generations).toHaveLength(0)
  await expect(stage.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('100')
  await stage.getByRole('button', { name: '选择 普通库 的参与素材', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('checkbox').first().check()
  await picker.getByRole('button', { name: '应用素材范围', exact: true }).click()
  await stage.getByTestId('generation-submit').click()
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 1 的内容')
  expect(draws).toHaveLength(1)
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 1, itemSelection: { mode: 'selected', itemIds: [100] } }, rule: { count: 100, filters: { itemIds: [100] } } })
  await stage.getByTestId('generation-fullscreen').click()
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 1 的内容')
  await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await expect(stage).toHaveCount(0)
  await expect(workspace.getByTestId('generation-node-results').getByText('100 个', { exact: true })).toBeVisible()
})

test('the mouse wheel reaches the last fullscreen library result without moving the footer or page', async ({ page }, testInfo) => {
  test.skip(Boolean(testInfo.project.use.isMobile), 'A desktop mouse wheel is required')
  const { workspace } = await openHierarchy(page, { useDefaultCount: true })
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await expect(dialog.getByText('100 个', { exact: true })).toBeVisible()
  const body = dialog.locator('.native-dialog-body')
  const cards = dialog.locator('[data-generation-library-id]')
  const first = cards.first().getByRole('button')
  const firstBatchEnd = cards.nth((await cards.count()) - 1).getByRole('button')
  const footer = dialog.getByRole('button', { name: '返回当前生成设置', exact: true })
  await expect(first).toBeInViewport()
  await expect(firstBatchEnd).not.toBeInViewport()
  await expect(footer).toBeInViewport({ ratio: 0.99 })
  const footerTop = (await footer.boundingBox())!.y
  const pageTop = await page.evaluate(() => window.scrollY)

  // 从结果卡片上发送真实滚轮事件，避免用脚本直接滚动而掩盖布局问题。
  await first.hover()
  await page.mouse.wheel(0, 10_000)
  await expect(firstBatchEnd).toBeInViewport({ ratio: 0.9 })
  expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(first).not.toBeInViewport()
  const loadMore = dialog.getByRole('button', { name: '继续显示结果卡片', exact: true })
  await expect(loadMore).toBeInViewport()
  await loadMore.click()
  await expect(cards).toHaveCount(100)
  const last = cards.last().getByRole('button')
  await firstBatchEnd.hover()
  await page.mouse.wheel(0, 10_000)
  await expect(last).toBeInViewport({ ratio: 0.99 })
  await expect(footer).toBeInViewport({ ratio: 0.99 })
  expect((await footer.boundingBox())!.y).toBeCloseTo(footerTop, 0)
  expect(await page.evaluate(() => window.scrollY)).toBe(pageTop)

  const bodyTop = await body.evaluate((element) => element.scrollTop)
  await last.click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.99 })
  expect(await body.evaluate((element) => element.scrollTop)).toBeCloseTo(bodyTop, 0)
})

test('failed module draws and source saves keep the current settings and allow retry', async ({ page }) => {
  const { workspace, draws, generations, histories, state, failModules, failContents } = await openHierarchy(page)
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  failModules(true)
  await stage.getByTestId('generation-submit').click()
  await expect(stage.getByRole('alert')).toContainText('模块抽取失败')
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(0)
  failModules(false)
  await stage.getByRole('button', { name: '重试本次操作', exact: true }).click()
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(1)
  expect(draws).toHaveLength(3)
  await stage.getByRole('button', { name: '打开 课程模块甲 的生成设置', exact: true }).click()
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  state.failNextSettings = true
  await stage.getByTestId('generation-submit').click()
  await expect(stage.getByRole('alert')).toContainText('素材库顺序保存失败，请重试')
  expect(generations).toHaveLength(0)
  await stage.getByRole('button', { name: '重试本次操作', exact: true }).click()
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
  expect(generations).toHaveLength(1)
  failContents(true)
  await stage.getByTestId('generation-submit').click()
  await expect(stage.getByRole('alert')).toContainText('生成来源已变化，请重新抽取')
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toHaveCount(0)
  expect(generations).toHaveLength(2)
  failContents(false)
  await stage.getByRole('button', { name: '重试本次操作', exact: true }).click()
  await expect.poll(() => generations.length).toBe(3)
  await expect.poll(() => histories.length).toBe(2)
  await expect(stage.getByTestId('generation-submit')).toBeEnabled()
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
})

test('an empty category explains the next step and returns from material management with its settings', async ({ page }) => {
  await openCategories(page, { groups })
  const navigate = async (module: 'generator' | 'materials') => {
    if (await page.locator(`.module-nav-${module}`).isVisible()) await page.locator(`.module-nav-${module}`).click()
    else await page.locator('.mobile-nav').getByRole('button', { name: module === 'generator' ? '生成' : '素材', exact: true }).click()
  }
  await navigate('generator')
  await page.route('**/api/generate_material_node_selection', (route) => route.fulfill({ json: { nodes: [{ nodeKind: 'category', id: 2, name: '学习', parentId: null }], meta: { target: 'category', candidateCount: 1, rng: 'crypto' } } }))
  await chooseCategory(page, '学习')
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 学习 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('3')
  await expect(stage.getByTestId('generation-submit')).toBeDisabled()
  await expect(stage.getByText('当前没有可用素材库', { exact: true })).toBeVisible()
  await stage.getByRole('button', { name: '前往素材库', exact: true }).click()
  await expect(page.locator('.material-library-page')).toBeVisible()
  await expect(workspace).toBeHidden()
  await navigate('generator')
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await picker.getByRole('button', { name: '取消', exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(workspace.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('学习')
  await expect(stage.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('3')
})

test('empty generated libraries lead directly to their own material management', async ({ page }) => {
  const { workspace } = await openHierarchy(page, { catalog: [
    { ...groups[0], itemCount: 0, enabledCount: 0 },
    { ...groups[1], moduleCount: 0, availableModuleCount: 0, aggregateItemCount: 0, aggregateEnabledCount: 0 },
  ] })
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await expect(stage.getByTestId('generation-submit')).toBeDisabled()
  await stage.getByRole('button', { name: '前往素材库', exact: true }).click()
  const management = page.getByLabel('素材库结构管理', { exact: true })
  await expect(management.getByRole('heading', { name: '课程库', exact: true })).toBeVisible()
  await expect(management.getByRole('button', { name: '新建第一个素材库', exact: true })).toBeVisible()
  if (await page.locator('.module-nav-generator').isVisible()) await page.locator('.module-nav-generator').click()
  else await page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await picker.getByRole('button', { name: '取消', exact: true }).click()
  await expect(stage.getByLabel('当前生成路径', { exact: true })).toContainText('课程库')
  await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(2)
})

test('rerolling uses current settings while repeated library results remain distinct', async ({ page }) => {
  const { workspace } = await openHierarchy(page)
  const requests: Array<Record<string, unknown>> = []
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const request = route.request().postDataJSON() as Record<string, unknown>
    requests.push(request)
    await route.fulfill({ json: { nodes: Array.from({ length: Number(request.count) }, () => groups[1]), meta: { target: 'library', candidateCount: 1, seed: request.seed, poolHash: 'repeat-pool', rng: 'seeded' } } })
  })
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await workspace.getByRole('checkbox', { name: '允许重复', exact: true }).check()
  await workspace.getByText('高级随机设置', { exact: true }).click()
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('original-seed')
  await workspace.getByTestId('generation-submit').click()
  const cards = workspace.locator('[data-generation-library-id]')
  await expect(cards).toHaveText([/^1\s*1\/2\s*课程库$/, /^2\s*2\/2\s*课程库$/])
  await expect(cards.nth(1).getByText('2', { exact: true })).toBeVisible()
  await expect(cards.nth(1).getByText('2/2', { exact: true })).toBeVisible()
  await expect(cards.getByRole('button', { name: /^打开 课程库 的生成设置（结果 [12]）$/ })).toHaveCount(2)
  await workspace.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await expect(cards).toHaveText([/^1\/2\s*课程库$/, /^2\/2\s*课程库$/])
  await workspace.getByRole('checkbox', { name: '带序号', exact: true }).check()
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('edited-seed')
  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const result = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await expect(result.locator('[data-generation-library-id]')).toHaveText([/^1\s*1\/2\s*课程库$/, /^2\s*2\/2\s*课程库$/])
  await result.getByRole('button', { name: '重新抽取素材库', exact: true }).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[0]).toMatchObject({ count: 2, allowRepeat: true, seed: 'original-seed' })
  expect(requests[1]).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [1, 10] }, count: 1, allowRepeat: true, seed: 'edited-seed' })
  await expect(result.locator('[data-generation-library-id]')).toHaveCount(1)
})

test('content generation can be cancelled from its current layer and started again', async ({ page }) => {
  const { workspace, histories } = await openHierarchy(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const stalledRequest = async (route: Route) => {
    await gate
    // 用户取消后请求可能已被浏览器终止，不把预期中止当作 fixture 错误。
    await route.fulfill({ json: { selections: [] } }).catch(() => undefined)
  }
  await page.route('**/api/generate_random_selection', stalledRequest)
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await stage.getByTestId('generation-submit').click()
  await stage.getByRole('button', { name: '打开 课程模块甲 的生成设置', exact: true }).click()
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  const generate = stage.getByTestId('generation-submit')
  await generate.click()
  await expect(stage.getByText('正在执行随机规则', { exact: false })).toBeVisible()
  await stage.getByRole('button', { name: '取消生成', exact: true }).click()
  release()
  await expect(stage.getByText('已取消生成，当前范围与上级结果已保留。', { exact: true })).toBeVisible()
  await expect(generate).toBeEnabled()
  await expect(stage.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toHaveCount(0)
  expect(histories).toHaveLength(0)
  await page.unroute('**/api/generate_random_selection', stalledRequest)
  await generate.click()
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
  await expect.poll(() => histories.length).toBe(1)
})

test('cancelling delayed history saving keeps produced content visible without opening fullscreen', async ({ page }) => {
  const { workspace, histories } = await openHierarchy(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/save_generation_history', async (route) => {
    histories.push(route.request().postDataJSON() as Record<string, unknown>)
    await gate
    await route.fulfill({ json: { historyId: histories.length } }).catch(() => undefined)
  })
  try {
    await workspace.getByTestId('generation-submit').click()
    await workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
    const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
    await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
    await stage.getByTestId('generation-submit').click()
    await stage.getByRole('button', { name: '打开 课程模块甲 的生成设置', exact: true }).click()
    await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
    await stage.getByTestId('generation-submit').click()
    await expect.poll(() => histories.length).toBe(1)
    await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
    await stage.getByRole('button', { name: '取消生成', exact: true }).click()
    await expect(stage.getByTestId('generation-submit')).toBeEnabled()
    await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
    await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toHaveCount(0)
    await expect(stage.getByRole('alert')).toHaveCount(0)
  } finally { release() }
})

test('strict keyboard generation follows the active node frame and never widens an empty candidate selection', async ({ page }) => {
  const { workspace, draws, generations } = await openHierarchy(page)
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await workspace.getByText('高级随机设置', { exact: true }).click()
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('keyboard-category')
  await workspace.locator('[data-workspace-page-title]').click()
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => draws.length).toBe(1)
  expect(generations).toHaveLength(0)
  expect(draws[0]).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [1, 10] }, target: 'library', count: 2, seed: 'keyboard-category' })

  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('keyboard-fullscreen')
  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const full = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await full.getByRole('button', { name: '返回当前生成设置', exact: true }).focus()
  await page.keyboard.press('Meta+Enter')
  await expect.poll(() => draws.length).toBe(2)
  expect(draws[1]).toMatchObject({ source: { kind: 'selection', target: 'library', groupIds: [1, 10] }, target: 'library', count: 1, seed: 'keyboard-fullscreen' })
  expect(generations).toHaveLength(0)

  await full.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await stage.getByText('高级随机设置', { exact: true }).click()
  await stage.getByRole('textbox', { name: '模块素材库固定种子', exact: true }).fill('keyboard-module')
  await stage.getByRole('button', { name: '返回上一级', exact: true }).focus()
  await page.keyboard.press('Control+Enter')
  await expect.poll(() => draws.length).toBe(3)
  expect(draws[2]).toMatchObject({ source: { kind: 'library', groupId: 10 }, target: 'module', count: 2, seed: 'keyboard-module' })
  expect(generations).toHaveLength(0)

  await stage.locator('summary').filter({ hasText: /^模块素材库候选范围/ }).click()
  await stage.getByRole('radio', { name: '指定候选', exact: true }).click()
  await stage.getByRole('checkbox', { name: '课程模块甲', exact: true }).uncheck()
  await stage.getByRole('checkbox', { name: '课程模块乙', exact: true }).uncheck()
  await expect(stage.getByTestId('generation-submit')).toBeDisabled()
  await stage.getByRole('button', { name: '返回上一级', exact: true }).focus()
  await page.keyboard.press('Meta+Enter')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  expect(draws).toHaveLength(3)
  expect(generations).toHaveLength(0)
})

test('history content rules replace the node workspace and generate from the restored content scope', async ({ page }) => {
  const { state, workspace, draws, generations, histories } = await openHierarchy(page)
  const entry: GenerationHistory = {
    id: 91, revision: 1, groupId: 1, groupName: '普通库', sourceLabel: '普通库', countRequested: 2,
    allowRepeat: true, outputFormat: 'template', includeIndex: false, hasMedia: false,
    resultPreview: '历史规则恢复素材', resultLength: 8, createdAt: '2026-11-05 10:00:00',
    ruleSnapshot: { countRequested: 2, allowRepeat: true, outputFormat: 'template', outputTemplate: '历史:{内容}', includeIndex: false,
      useMixedGroups: false, groupRatios: {}, randomSeed: 'history-content-seed', randomWeightMode: 'equal',
      excludePreviousResult: false, activeMixedGroupIds: [], groupId: 1, sourceLabel: '普通库',
      sourceScope: { kind: 'group', categoryId: 1, groupId: 1 } },
  }
  // 历史初始摘要与分页均返回合法快照；复用规则无需打开历史结果或触发抽样。
  ;(state.data.history as GenerationHistory[]).push(entry)
  state.data.historyPage.total = 1
  await page.route('**/api/load_history_page', (route) => route.fulfill({ json: { items: [entry], total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.route('**/api/load_history_detail', (route) => route.fulfill({ json: { text: entry.resultPreview, payload: null, assets: [] } }))
  await page.reload()
  await expect(page.locator('.material-library-page')).toBeVisible()
  if (await page.locator('.module-nav-generator').isVisible()) await page.locator('.module-nav-generator').click()
  else await page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }).click()
  await chooseCategory(page)
  await expect(workspace).toBeVisible()
  if (await page.locator('.mobile-nav').isVisible()) {
    await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
    await page.locator('[data-mobile-more-module="history"]').click()
  } else {
    const historyNavigation = page.locator('[data-workspace-module="history"]')
    if (!(await historyNavigation.count())) await page.locator('.module-nav-more-toggle').click()
    await historyNavigation.click()
  }
  await page.locator('[data-history-id="91"]').getByRole('button', { name: '更多历史操作', exact: true }).click()
  await page.getByRole('menuitem', { name: '复用规则', exact: true }).click()
  await expect(workspace).toBeHidden()
  await expect(page.getByRole('dialog', { name: '选择生成范围', exact: true })).toHaveCount(0)
  const settings = page.locator('.generator-home-settings').filter({ visible: true })
  await expect(settings.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('普通库')
  await expect(settings.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('2')
  await expect(settings.getByRole('textbox', { name: '输出模板', exact: true })).toHaveValue('历史:{内容}')
  expect(draws).toHaveLength(0)
  expect(generations).toHaveLength(0)
  await settings.getByTestId('generation-submit').click()
  await expect.poll(() => generations.length).toBe(1)
  expect(draws).toHaveLength(0)
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 1 }, rule: { count: 2, seed: 'history-content-seed' } })
  await expect.poll(() => histories.length).toBe(1)
  expect(histories[0]).toMatchObject({ groupId: 1, countRequested: 2, outputFormat: 'template', ruleSnapshot: { sourceScope: { kind: 'group', groupId: 1 }, randomSeed: 'history-content-seed' } })
})

test('leaf advanced rules prepare the current library scope before generation and apply its edited seed', async ({ page }) => {
  const { workspace, state, generations } = await openHierarchy(page)
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await stage.getByTestId('generation-submit').click()
  await stage.getByRole('button', { name: '打开 课程模块甲 的生成设置', exact: true }).click()
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('0')
  const moreRules = stage.getByRole('region', { name: '生成设置', exact: true }).getByRole('button', { name: '更多规则', exact: true })
  await moreRules.focus()
  await expect(stage.getByTestId('generation-submit')).toBeDisabled()
  await page.keyboard.press('Control+Enter')
  expect(generations).toHaveLength(0)
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await moreRules.click()
  const rules = page.getByRole('dialog', { name: '当前素材库生成规则', exact: true })
  await expect(rules).toBeVisible()
  await expect(rules.getByTestId('generation-fixed-seed')).toBeEditable()
  await expect.poll(() => state.settingsWrites.findLast((settings) => settings.generationSourceScope)?.generationSourceScope).toMatchObject({ kind: 'group', groupId: 11, selectionPath: { libraryId: 10, moduleId: 11 } })
  expect(generations).toHaveLength(0)
  await rules.getByTestId('generation-fixed-seed').fill('leaf-local-rules-seed')
  await rules.getByRole('button', { name: '返回生成设置', exact: true }).click()
  await expect(rules).toBeHidden()
  await stage.getByTestId('generation-submit').click()
  await expect.poll(() => generations.length).toBe(1)
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 11 }, rule: { seed: 'leaf-local-rules-seed' } })
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 11 的内容')
})

test('a sampled ordinary library moved under a parent becomes unavailable to its button and keyboard command', async ({ page }) => {
  const { workspace, state, draws, generations } = await openHierarchy(page)
  await workspace.locator('summary').filter({ hasText: /^素材库候选范围/ }).click()
  await workspace.getByRole('radio', { name: '指定候选', exact: true }).click()
  await workspace.getByRole('checkbox', { name: '课程库', exact: true }).uncheck()
  await workspace.getByTestId('generation-submit').click()
  expect(draws[0]).toMatchObject({ candidateIds: [1] })
  await workspace.getByRole('button', { name: '打开 普通库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  const ordinary = state.data.groups.find((group) => group.id === 1)!
  ordinary.parentGroupId = 10
  // 使用真实设置响应刷新目录，模拟此库在另一入口迁入同分类父库后返回最新 AppData。
  await stage.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await expect.poll(() => state.settingsWrites.at(-1)?.includeIndex).toBe(false)
  const generate = stage.getByTestId('generation-submit')
  await expect(generate).toBeDisabled()
  await expect(stage.getByRole('button', { name: '返回上一级', exact: true })).toBeEnabled()
  await generate.evaluate((button: HTMLButtonElement) => button.click())
  await stage.getByRole('button', { name: '返回上一级', exact: true }).focus()
  await page.keyboard.press('Control+Enter')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  expect(generations).toHaveLength(0)
  expect(draws).toHaveLength(1)
})

test('material generation keeps the current path visible and fits the settings and results layout', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 848 })
  const { workspace } = await openHierarchy(page)
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await stage.getByTestId('generation-submit').click()
  await stage.getByRole('button', { name: '打开 课程模块甲 的生成设置', exact: true }).click()

  const path = stage.locator('.native-dialog-header').getByText('工作 › 课程库 › 课程模块甲', { exact: true })
  const settings = stage.getByRole('region', { name: '生成设置', exact: true })
  const results = stage.locator('.generator-home-results')
  await expect(path).toBeVisible()
  await expect(stage.getByText('准备好，开始生成', { exact: true })).toBeVisible()
  await expect.poll(() => stage.locator('.native-dialog-body').evaluate((body) => body.scrollHeight - body.clientHeight)).toBeLessThanOrEqual(1)
  const settingsBox = (await settings.boundingBox())!
  const resultBox = (await results.boundingBox())!
  expect(Math.abs(settingsBox.y - resultBox.y)).toBeLessThanOrEqual(1)
  expect(resultBox.x).toBeGreaterThanOrEqual(settingsBox.x + settingsBox.width)

  const buttonBox = (await settings.getByTestId('generation-submit').boundingBox())!
  for (const field of [settings.locator('.form-grid > label').first(), settings.locator('.option-grid .native-toggle').first()]) {
    expect(Math.abs((await field.boundingBox())!.x - buttonBox.x)).toBeLessThanOrEqual(1)
  }
  const hintBox = (await settings.locator('.generator-home-persistence').boundingBox())!
  expect(settingsBox.y + settingsBox.height - hintBox.y - hintBox.height).toBeLessThan(48)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(path).toBeVisible()
  await expect.poll(async () => {
    const [left, right] = await Promise.all([settings.boundingBox(), results.boundingBox()])
    return right!.y >= left!.y + left!.height && Math.abs(right!.x - left!.x) <= 1
  }).toBe(true)
  await expect.poll(() => stage.locator('.native-dialog-body').evaluate((body) => body.scrollWidth - body.clientWidth)).toBeLessThanOrEqual(1)
})