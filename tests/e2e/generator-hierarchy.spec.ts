import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = [
  { id: 1, name: '普通库', categoryId: 1, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 10, name: '课程库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 4, aggregateEnabledCount: 4 },
  { id: 11, name: '课程模块甲', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 12, name: '课程模块乙', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
]
const item = (groupId: number, id = groupId * 100) => ({ id, groupId, itemType: 'text', title: null, value: `来自素材库 ${groupId} 的内容 ${id}`, tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, createdAt: '2026-11-04 10:00:00', updatedAt: '2026-11-04 10:00:00' })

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
    const source = request.source as { contentMode?: string }
    const node = groups.find((entry) => entry.id === (request.target === 'module' ? 11 : source.contentMode === 'direct' ? 1 : 10))!
    await route.fulfill({ json: { nodes: [node], meta: { target: request.target, candidateCount: 2, seed: request.seed, poolHash: `${request.target}-pool`, rng: request.seed ? 'seeded' : 'crypto' } } })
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
  await page.getByRole('radio', { name: '分类逐层生成', exact: true }).click()
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await expect(workspace).toBeVisible()
  await workspace.getByRole('combobox', { name: '逐层生成素材库形式', exact: true }).selectOption('modules')
  return { workspace, draws, generations, histories, state, failContents: (value: boolean) => { failContent = value }, failModules: (value: boolean) => { failModule = value } }
}

test('generation owns each fullscreen stage and closing returns one level with results intact', async ({ page }, testInfo) => {
  const { workspace, draws, generations, histories } = await openHierarchy(page)
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('library-seed')
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  const libraries = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await expect(libraries).toBeVisible()
  const box = await libraries.boundingBox()
  expect(box!.width).toBeGreaterThan(page.viewportSize()!.width * 0.97)
  expect(box!.height).toBeGreaterThan(page.viewportSize()!.height * 0.97)
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-libraries-${testInfo.project.name}.png` })
  await libraries.getByText('模块生成设置', { exact: true }).click()
  await libraries.getByRole('textbox', { name: '模块素材库固定种子', exact: true }).fill('module-seed')
  await libraries.getByRole('button', { name: '抽取 课程库 的模块', exact: true }).click()
  const modules = page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true })
  await expect(modules).toBeVisible()
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-modules-${testInfo.project.name}.png` })
  expect(draws).toHaveLength(2)
  expect(draws[1]).toMatchObject({ target: 'module', source: { kind: 'library', groupId: 10 }, seed: 'module-seed' })
  await modules.getByRole('button', { name: '生成 课程模块甲 的素材', exact: true }).click()
  const content = page.getByRole('dialog', { name: '结果预览', exact: true })
  await expect(content).toBeVisible()
  await expect(content).toContainText('来自素材库 11 的内容')
  expect(generations).toHaveLength(1)
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 11, selectionPath: { libraryId: 10, moduleId: 11, librarySeed: 'library-seed', moduleSeed: 'module-seed', libraryDrawnIds: [10], moduleDrawnIds: [11] } } })
  expect(histories).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(content).toHaveCount(0)
  await expect(modules).toBeVisible()
  await modules.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(libraries).toBeVisible()
  await expect(libraries).toContainText('课程库')
  await libraries.getByRole('button', { name: '查看上次模块结果', exact: true }).click()
  await expect(modules).toContainText('课程模块甲')
  expect(draws).toHaveLength(2)
  await page.keyboard.press('Escape')
  await expect(libraries).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(workspace).toBeVisible()
  await expect(workspace.getByRole('textbox', { name: '素材库固定种子', exact: true })).toHaveValue('library-seed')
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-generation-hierarchy-${testInfo.project.name}.png` })
})

test('ordinary sampled libraries generate directly from explicitly selected material', async ({ page }) => {
  const { workspace, generations } = await openHierarchy(page)
  await workspace.getByRole('combobox', { name: '逐层生成素材库形式', exact: true }).selectOption('direct')
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  const libraries = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await libraries.getByRole('button', { name: '选择 普通库 的参与素材', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('checkbox').first().check()
  await picker.getByRole('button', { name: '应用素材范围', exact: true }).click()
  await libraries.getByRole('button', { name: '生成 普通库 的素材', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toBeVisible()
  expect(generations[0]).toMatchObject({ source: { kind: 'group', groupId: 1, itemSelection: { mode: 'selected', itemIds: [100] } }, rule: { filters: { itemIds: [100] } } })
  await page.keyboard.press('Escape')
  await expect(libraries).toBeVisible()
  await expect(page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true })).toHaveCount(0)
})

test('failed module draws and source saves keep the current result layer and allow retry', async ({ page }) => {
  const { workspace, generations, state, failModules, failContents } = await openHierarchy(page)
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  const libraries = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  failModules(true)
  await libraries.getByRole('button', { name: '抽取 课程库 的模块', exact: true }).click()
  await expect(libraries.getByRole('alert')).toContainText('模块抽取失败')
  await expect(page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true })).toHaveCount(0)
  failModules(false)
  await libraries.getByRole('button', { name: '抽取 课程库 的模块', exact: true }).click()
  const modules = page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true })
  state.failNextSettings = true
  await modules.getByRole('button', { name: '生成 课程模块甲 的素材', exact: true }).click()
  await expect(modules.getByRole('alert')).toContainText('素材生成未完成')
  expect(generations).toHaveLength(0)
  await modules.getByRole('button', { name: '生成 课程模块甲 的素材', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toBeVisible()
  expect(generations).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(modules).toBeVisible()
  failContents(true)
  await modules.getByRole('button', { name: '生成 课程模块甲 的素材', exact: true }).click()
  await expect(modules.getByRole('alert')).toContainText('素材生成未完成')
  await expect(page.getByRole('dialog', { name: '结果预览', exact: true })).toHaveCount(0)
  expect(generations).toHaveLength(2)
})