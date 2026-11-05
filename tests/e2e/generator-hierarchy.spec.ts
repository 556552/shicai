import { expect, test, type Page, type Route } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = [
  { id: 1, name: '普通库', categoryId: 1, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 10, name: '课程库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 4, aggregateEnabledCount: 4 },
  { id: 11, name: '课程模块甲', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 12, name: '课程模块乙', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
]
const item = (groupId: number, id = groupId * 100) => ({ id, groupId, itemType: 'text', title: null, value: `来自素材库 ${groupId} 的内容 ${id}`, tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, createdAt: '2026-11-04 10:00:00', updatedAt: '2026-11-04 10:00:00' })

async function chooseCategory(page: Page, name = '工作') {
  await page.getByRole('button', { name: '选择生成范围', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await picker.getByRole('radio', { name: '分类', exact: true }).click()
  await picker.locator('.category-outline-label').filter({ hasText: new RegExp(`^${name}$`) }).filter({ visible: true }).click()
  await picker.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(picker).toBeHidden()
}

async function openHierarchy(page: Page) {
  const state = await openCategories(page, { groups })
  const draws: Array<Record<string, unknown>> = []
  const generations: Array<Record<string, unknown>> = []
  const histories: Array<Record<string, unknown>> = []
  let failModule = false
  let failContent = false
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const request = route.request().postDataJSON() as Record<string, unknown>
    draws.push(request)
    if (request.target === 'module' && failModule) return route.fulfill({ status: 422, json: { error: '模块抽取失败，请重试' } })
    const source = request.source as { categoryId?: number | null; groupId?: number; contentMode?: string }
    const candidateIds = request.candidateIds as number[] | undefined
    const candidates = state.data.groups.filter((group) => request.target === 'module'
      ? group.parentGroupId === source.groupId
      : group.parentGroupId == null && group.categoryId === source.categoryId && (!source.contentMode || source.contentMode === 'all' || group.contentMode === source.contentMode))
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
  await chooseCategory(page)
  expect(scopeWrites()).toBe(previousScopeWrites)
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await expect(workspace).toBeVisible()
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  expect(draws).toHaveLength(0)
  expect(generations).toHaveLength(0)
  return { workspace, draws, generations, histories, state, failContents: (value: boolean) => { failContent = value }, failModules: (value: boolean) => { failModule = value } }
}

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
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await stage.getByText('高级随机设置', { exact: true }).click()
  await stage.getByRole('textbox', { name: '模块素材库固定种子', exact: true }).fill('module-seed')
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-settings-${testInfo.project.name}.png` })
  await stage.getByTestId('generation-submit').click()
  await expect(stage.locator('[data-generation-module-id]')).toHaveCount(2)
  expect(draws).toHaveLength(2)
  expect(draws[1]).toMatchObject({ target: 'module', source: { kind: 'library', groupId: 10 }, count: 2, seed: 'module-seed' })
  await stage.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const modules = page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true })
  await expect(modules).toBeVisible()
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
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 11, selectionPath: { libraryId: 10, moduleId: 11, librarySeed: 'library-seed', moduleSeed: 'module-seed', libraryDrawnIds: [10], moduleDrawnIds: [11, 12] } } })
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
  const { workspace, draws, generations } = await openHierarchy(page)
  await workspace.locator('summary').filter({ hasText: /^素材库候选范围/ }).click()
  await workspace.getByRole('radio', { name: '指定候选', exact: true }).click()
  await workspace.getByRole('checkbox', { name: '普通库', exact: true }).uncheck()
  await workspace.getByRole('checkbox', { name: '课程库', exact: true }).uncheck()
  await expect(workspace.getByTestId('generation-submit')).toBeDisabled()
  expect(draws).toHaveLength(0)
  await workspace.getByRole('checkbox', { name: '普通库', exact: true }).check()
  await workspace.getByTestId('generation-submit').click()
  await expect.poll(() => draws.length).toBe(1)
  expect(draws[0]).toMatchObject({ target: 'library', count: 1, candidateIds: [1] })
  await workspace.getByRole('button', { name: '打开 普通库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  expect(generations).toHaveLength(0)
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await stage.getByRole('button', { name: '选择 普通库 的参与素材', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('checkbox').first().check()
  await picker.getByRole('button', { name: '应用素材范围', exact: true }).click()
  await stage.getByTestId('generation-submit').click()
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 1 的内容')
  expect(draws).toHaveLength(1)
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 1, itemSelection: { mode: 'selected', itemIds: [100] } }, rule: { filters: { itemIds: [100] } } })
  await stage.getByTestId('generation-fullscreen').click()
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(stage.getByTestId('generation-results')).toContainText('来自素材库 1 的内容')
  await stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await expect(stage).toHaveCount(0)
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(1)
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
  await chooseCategory(page, '学习')
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('3')
  await expect(workspace.getByTestId('generation-submit')).toBeDisabled()
  await expect(workspace.getByText('当前没有可用素材库', { exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '前往素材库', exact: true }).click()
  await expect(page.locator('.material-library-page')).toBeVisible()
  await expect(workspace).toBeHidden()
  await navigate('generator')
  await expect(workspace.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('学习')
  await expect(workspace.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('3')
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
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(2)
  await expect(workspace).toContainText('同一素材库第 2 / 2 次抽中')
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('edited-seed')
  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const result = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await result.getByRole('button', { name: '重新抽取素材库', exact: true }).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[0]).toMatchObject({ count: 2, allowRepeat: true, seed: 'original-seed' })
  expect(requests[1]).toMatchObject({ source: { categoryId: 1, contentMode: 'all' }, count: 1, allowRepeat: true, seed: 'edited-seed' })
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