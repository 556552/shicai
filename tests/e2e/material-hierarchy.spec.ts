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

async function openManagement(page: Page) {
  const state = await openCategories(page, { groups })
  const requests: string[] = []
  let nextId = 100
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname.split('/').pop() ?? ''
    if (command === 'generate_material_node_selection' || command === 'generate_random_selection') requests.push(command)
  })
  await page.route(/\/api\/(create_group|rename_group|move_material_group|copy_group|archive_group)$/, async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown>
    const source = state.data.groups.find((group) => group.id === Number(payload.id))
    let groupId = source?.id
    if (command === 'create_group') {
      groupId = nextId++
      state.data.groups.push({ ...state.data.groups[0], id: groupId, name: String(payload.name),
        categoryId: payload.categoryId == null ? null : Number(payload.categoryId),
        contentMode: payload.contentMode === 'modules' ? 'modules' : 'direct',
        parentGroupId: payload.parentGroupId == null ? null : Number(payload.parentGroupId),
        itemCount: 0, enabledCount: 0, moduleCount: 0, aggregateItemCount: 0,
      })
    } else if (source && command === 'rename_group') source.name = String(payload.name)
    else if (source && command === 'move_material_group') {
      source.parentGroupId = payload.parentGroupId == null ? null : Number(payload.parentGroupId)
      source.categoryId = state.data.groups.find((group) => group.id === source.parentGroupId)?.categoryId ?? source.categoryId
    } else if (source && command === 'copy_group') {
      groupId = nextId++
      state.data.groups.push({ ...source, id: groupId, name: `${source.name} 副本` })
    } else if (source && command === 'archive_group') state.data.groups = state.data.groups.filter((group) => group.id !== source.id && group.parentGroupId !== source.id)
    for (const parent of state.data.groups.filter((group) => group.contentMode === 'modules')) {
      const modules = state.data.groups.filter((group) => group.parentGroupId === parent.id)
      parent.moduleCount = modules.length
      parent.aggregateItemCount = modules.reduce((total, group) => total + group.itemCount, 0)
    }
    await route.fulfill({ json: { message: '管理操作已完成', groupId, data: state.data } })
  })
  await page.getByRole('button', { name: '素材库与模块管理', exact: true }).click()
  const workspace = page.getByLabel('素材库结构管理', { exact: true })
  await expect(workspace).toBeVisible()
  return { workspace, requests, state }
}

async function expectManagementOnly(workspace: ReturnType<Page['getByLabel']>) {
  await expect(workspace.getByRole('button', { name: /生成|抽取|随机/ })).toHaveCount(0)
  await expect(workspace.getByRole('textbox', { name: /种子/ })).toHaveCount(0)
  await expect(workspace.getByRole('spinbutton')).toHaveCount(0)
  await expect(workspace.getByRole('radio')).toHaveCount(0)
}

test('ordinary libraries keep their direct path and containers open management without generation controls', async ({ page }, testInfo) => {
  const state = await openCategories(page, { groups })
  await page.route('**/api/get_material_detail', (route) => route.fulfill({ json: { item: state.data.items[0], assets: [] } }))
  await page.route('**/api/load_material_versions', (route) => route.fulfill({ json: [] }))
  await expect(page.locator('.material-library-grid [data-material-group-id]')).toHaveCount(4)
  await expect(page.locator('[data-material-group-id="11"]')).toHaveCount(0)
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: '从此库生成', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /仅从已选.*素材生成/ })).toHaveCount(0)
  await page.locator('.material-display-button').first().click()
  const detail = page.locator('.material-detail-dialog')
  await expect(detail).toBeVisible()
  await expect(detail.getByRole('radio', { name: '预览', exact: true })).toBeChecked()
  await expect(detail.getByRole('radio', { name: '随机', exact: true })).toHaveCount(0)
  await expect(detail).toContainText('分类排序验收素材')
  await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await page.locator('[data-material-group-id="10"] .material-library-card-main').click()
  const workspace = page.getByLabel('素材库结构管理', { exact: true })
  await expect(workspace).toBeVisible()
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await expect(workspace.getByLabel('模块素材库列表', { exact: true }).locator('[data-hierarchy-node-id]')).toHaveCount(2)
  await expectManagementOnly(workspace)
  expect(await workspace.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-hierarchy-${testInfo.project.name}.png` })
})

test('management creates empty module containers and modules that remain editable', async ({ page }) => {
  const { workspace, requests } = await openManagement(page)
  await expectManagementOnly(workspace)
  await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
  await workspace.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('新建课程')
  await workspace.getByRole('combobox', { name: '新建素材库形式', exact: true }).selectOption('modules')
  await workspace.getByRole('button', { name: '创建', exact: true }).click()
  await workspace.getByRole('button', { name: '打开素材库 新建课程', exact: true }).click()
  await expect(workspace.getByRole('heading', { name: '新建课程', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '新建模块素材库', exact: true }).click()
  await workspace.getByRole('textbox', { name: '新模块素材库名称', exact: true }).fill('待整理模块')
  await workspace.getByRole('button', { name: '创建', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '打开模块素材库 待整理模块', exact: true })).toBeEnabled()
  await expectManagementOnly(workspace)
  expect(requests).toEqual([])
})

test('management renames and moves modules and exposes copy/archive with no random requests', async ({ page }) => {
  const { workspace, requests } = await openManagement(page)
  await workspace.getByRole('button', { name: '打开素材库 课程库甲', exact: true }).click()
  await workspace.getByRole('combobox', { name: '课程甲模块一 管理', exact: true }).selectOption('rename')
  await workspace.getByRole('textbox', { name: '编辑模块素材库名称', exact: true }).fill('修改后的模块')
  await workspace.getByRole('button', { name: '保存', exact: true }).click()
  await workspace.getByRole('combobox', { name: '修改后的模块 管理', exact: true }).selectOption('move:20')
  await expect(workspace.getByRole('button', { name: '打开模块素材库 修改后的模块', exact: true })).toHaveCount(0)
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await workspace.getByRole('button', { name: '打开素材库 课程库乙', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '打开模块素材库 修改后的模块', exact: true })).toBeVisible()
  await workspace.getByRole('combobox', { name: '修改后的模块 管理', exact: true }).selectOption('copy')
  await expect(workspace.getByRole('button', { name: '打开模块素材库 修改后的模块 副本', exact: true })).toBeVisible()
  await workspace.getByRole('combobox', { name: '课程库乙 管理', exact: true }).selectOption('archive')
  await page.getByRole('button', { name: '确认归档', exact: true }).click()
  await expect(workspace.getByText('素材库已移出或不可用', { exact: true })).toBeVisible()
  expect(requests).toEqual([])
})

test('pinned and recent parent-library shortcuts open management without changing the writable default', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { groups, settings: { pinnedMaterialGroupIds: [10, 20, 1] } })
  const openShortcut = async (name: string) => {
    await page.getByRole('button', { name: '最近搜索与索引', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  await page.locator('.module-nav-generator').click()
  await openShortcut('置顶：课程库甲')
  const workspace = page.getByLabel('素材库结构管理', { exact: true })
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  await openShortcut('置顶：课程库乙')
  await expect(workspace.getByRole('heading', { name: '课程库乙', exact: true })).toBeVisible()
  await expect(workspace.getByLabel('模块素材库列表', { exact: true })).toContainText('课程乙模块一')
  await openShortcut('最近打开：课程库甲')
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await openShortcut('置顶：课程库甲')
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  expect(state.settingsWrites.some((settings) => settings.defaultGroupId === 10 || settings.defaultGroupId === 20)).toBe(false)
  await openShortcut('置顶：原有普通素材库')
  await expect(page.locator('.material-library-dialog')).toBeVisible()
})