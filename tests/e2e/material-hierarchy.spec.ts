import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = [
  { id: 1, name: '原有普通素材库', categoryId: 1, parentGroupId: null, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 10, name: '课程库甲', categoryId: 1, parentGroupId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 2, aggregateEnabledCount: 2 },
  { id: 11, name: '课程甲模块一', categoryId: 1, parentGroupId: 10, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 12, name: '课程甲模块二', categoryId: 1, parentGroupId: 10, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 20, name: '课程库乙', categoryId: 1, parentGroupId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 1, aggregateEnabledCount: 1 },
  { id: 21, name: '课程乙模块一', categoryId: 1, parentGroupId: 20, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 30, name: '待录入课程库', categoryId: 1, parentGroupId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 0, availableModuleCount: 0, aggregateItemCount: 0, aggregateEnabledCount: 0 },
]

async function openHierarchy(page: Page) {
  const state = await openCategories(page, { groups })
  const draws: Array<Record<string, unknown>> = []
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const payload = route.request().postDataJSON() as Record<string, unknown>
    draws.push(payload)
    const module = payload.target === 'module'
    const nodes = [groups.find((group) => group.id === (module ? 11 : 10))!]
    await route.fulfill({ json: { nodes, meta: { target: payload.target, candidateCount: 2, seed: payload.seed, poolHash: module ? 'module-pool' : 'library-pool', rng: payload.seed ? 'seeded' : 'crypto' } } })
  })
  await page.getByRole('button', { name: '分类抽库 / 逐层随机', exact: true }).click()
  const workspace = page.getByLabel('逐层随机工作区', { exact: true })
  await expect(workspace).toBeVisible()
  return { workspace, draws, state }
}

test('ordinary libraries keep their direct path while module containers open the new hierarchy', async ({ page }, testInfo) => {
  await openCategories(page, { groups })
  const cards = page.locator('.material-library-grid [data-material-group-id]')
  await expect(cards).toHaveCount(4)
  await expect(page.locator('[data-material-group-id="11"]')).toHaveCount(0)
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
  await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await page.locator('[data-material-group-id="10"] .material-library-card-main').click()
  await expect(page.getByLabel('逐层随机工作区', { exact: true })).toBeVisible()
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await expect(page.getByLabel('模块素材库候选列表', { exact: true }).locator('[data-hierarchy-node-id]')).toHaveCount(2)
  const overflow = await page.getByLabel('逐层随机工作区', { exact: true }).evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-hierarchy-${testInfo.project.name}.png` })
})

test('selected candidates survive search and each random stage keeps its result after returning', async ({ page }) => {
  const { workspace, draws } = await openHierarchy(page)
  const candidates = workspace.getByLabel('素材库候选列表', { exact: true })
  await expect(candidates.getByRole('checkbox', { name: '选择素材库 待录入课程库', exact: true })).toBeDisabled()
  await workspace.getByRole('radio', { name: '指定候选', exact: true }).click()
  await candidates.getByRole('checkbox', { name: '选择素材库 课程库乙', exact: true }).uncheck()
  await workspace.getByRole('searchbox', { name: '查找素材库', exact: true }).fill('没有匹配')
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('library-seed')
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  await expect.poll(() => draws.length).toBe(1)
  expect(draws[0]).toMatchObject({ target: 'library', candidateIds: [10], seed: 'library-seed', source: { kind: 'category', categoryId: 1, contentMode: 'modules', includeDescendants: true } })
  const libraryResult = workspace.getByLabel('素材库抽取结果', { exact: true })
  await libraryResult.getByRole('button', { name: '进入模块', exact: true }).click()
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await workspace.getByRole('textbox', { name: '模块素材库固定种子', exact: true }).fill('module-seed')
  await workspace.getByRole('button', { name: '随机抽取模块素材库', exact: true }).click()
  await expect.poll(() => draws.length).toBe(2)
  expect(draws[1]).toMatchObject({ target: 'module', seed: 'module-seed', source: { kind: 'library', groupId: 10 } })
  const moduleResult = workspace.getByLabel('模块素材库抽取结果', { exact: true })
  await expect(moduleResult).toContainText('课程甲模块一')
  await workspace.getByRole('button', { name: '返回分类抽库', exact: true }).click()
  await expect(libraryResult).toContainText('课程库甲')
  await libraryResult.getByRole('button', { name: '进入模块', exact: true }).click()
  await expect(moduleResult).toContainText('课程甲模块一')
})

test('ordinary category sampling and empty explicit selections are separate from module sampling', async ({ page }) => {
  const { workspace, draws } = await openHierarchy(page)
  await workspace.getByRole('combobox', { name: '抽取素材库形式', exact: true }).selectOption('direct')
  await expect(workspace.getByLabel('素材库候选列表', { exact: true })).toContainText('原有普通素材库')
  await expect(workspace.getByLabel('素材库候选列表', { exact: true })).not.toContainText('课程甲模块一')
  await workspace.getByRole('radio', { name: '指定候选', exact: true }).click()
  await workspace.getByRole('button', { name: '清空候选选择', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '随机抽取素材库', exact: true })).toBeDisabled()
  expect(draws).toHaveLength(0)
  await workspace.getByRole('radio', { name: '全部可用', exact: true }).click()
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  await expect.poll(() => draws.length).toBe(1)
  expect(draws[0]).toMatchObject({ source: { contentMode: 'direct' } })
  expect(draws[0].candidateIds).toBeUndefined()
})

test('opening a sampled module applies its exact source and stage evidence to the existing generator', async ({ page }) => {
  const { workspace, state } = await openHierarchy(page)
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('library-seed')
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  await workspace.getByLabel('素材库抽取结果', { exact: true }).getByRole('button', { name: '进入模块', exact: true }).click()
  await workspace.getByRole('textbox', { name: '模块素材库固定种子', exact: true }).fill('module-seed')
  await workspace.getByRole('button', { name: '随机抽取模块素材库', exact: true }).click()
  await workspace.getByLabel('模块素材库抽取结果', { exact: true }).getByRole('button', { name: '生成素材', exact: true }).click()
  await expect(page.locator('.generator-home-heading')).toContainText('随机生成')
  await expect.poll(() => state.settingsWrites.findLast((entry) => entry.generationSourceScope)?.generationSourceScope).toMatchObject({
    kind: 'group', groupId: 11, itemSelection: { mode: 'all' }, selectionPath: {
      libraryId: 10, moduleId: 11, librarySeed: 'library-seed', moduleSeed: 'module-seed',
      librarySelection: 'random', moduleSelection: 'random', libraryDrawnIds: [10], moduleDrawnIds: [11],
    },
  })
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('课程库甲')
  if (await page.locator('.module-nav-materials').isVisible()) await page.locator('.module-nav-materials').click()
  else await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  await expect(page.getByLabel('模块素材库抽取结果', { exact: true })).toContainText('课程甲模块一')
})

test('pinned and recent parent-library shortcuts open the hierarchy without changing the writable default', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { groups, settings: { pinnedMaterialGroupIds: [10, 20, 1] } })
  const openShortcut = async (name: string) => {
    await page.getByRole('button', { name: '最近搜索与索引', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await page.locator('.module-nav-generator').click()
  await openShortcut('置顶：课程库甲')
  const workspace = page.getByLabel('逐层随机工作区', { exact: true })
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  await openShortcut('置顶：课程库乙')
  await expect(workspace.getByRole('heading', { name: '课程库乙', exact: true })).toBeVisible()
  await expect(workspace.getByLabel('模块素材库候选列表', { exact: true })).toContainText('课程乙模块一')
  await openShortcut('最近打开：课程库甲')
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '返回分类抽库', exact: true }).click()
  await openShortcut('置顶：课程库甲')
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  expect(state.settingsWrites.some((settings) => settings.defaultGroupId === 10 || settings.defaultGroupId === 20)).toBe(false)
  await openShortcut('置顶：原有普通素材库')
  await expect(page.locator('.material-library-dialog')).toBeVisible()
})