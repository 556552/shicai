import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'

const groups = [
  { id: 1, name: '原有普通素材库', categoryId: 1, parentGroupId: null, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 10, name: '课程库甲', categoryId: 1, parentGroupId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 2, aggregateEnabledCount: 2 },
  { id: 11, name: '课程甲模块一', categoryId: 1, parentGroupId: 10, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 12, name: '课程甲模块二', categoryId: 1, parentGroupId: 10, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 20, name: '课程库乙', categoryId: 1, parentGroupId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 1, aggregateEnabledCount: 1 },
  { id: 21, name: '课程乙模块一', categoryId: 1, parentGroupId: 20, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  { id: 30, name: '待录入课程库', categoryId: 1, parentGroupId: null, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 0, availableModuleCount: 0, aggregateItemCount: 0, aggregateEnabledCount: 0 },
] satisfies NonNullable<Parameters<typeof openCategories>[1]>['groups']

async function openManagement(page: Page, fixtureGroups = groups) {
  const state = await openCategories(page, { groups: fixtureGroups })
  const requests: string[] = []
  const creates: Array<Record<string, unknown>> = []
  const creation = { failNext: false, waitFor: undefined as Promise<void> | undefined }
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
      creates.push(payload)
      if (creation.waitFor) await creation.waitFor
      if (creation.failNext) {
        creation.failNext = false
        return route.fulfill({ status: 422, json: { error: '素材库创建失败，请重试' } })
      }
      groupId = nextId++
      state.data.groups.push({ ...state.data.groups[0], id: groupId, name: String(payload.name), description: String(payload.description ?? ''),
        categoryId: payload.categoryId == null ? null : Number(payload.categoryId),
        contentMode: payload.contentMode === 'modules' ? 'modules' : payload.contentMode === 'mixed' ? 'mixed' : 'direct',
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
  // 真实设置写入会按默认库返回 AppData；局部夹具也需保持这个导航契约。
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    state.settingsWrites.push(settings)
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') state.data.activeGroupId = settings.defaultGroupId
    await route.fulfill({ json: { message: '设置已保存', data: state.data } })
  })
  await page.getByRole('button', { name: '素材库与模块管理', exact: true }).click()
  const workspace = page.getByLabel('素材库结构管理', { exact: true })
  await expect(workspace).toBeVisible()
  return { workspace, requests, state, creates, creation }
}

async function expectManagementOnly(workspace: ReturnType<Page['getByLabel']>) {
  await expect(workspace.getByRole('button', { name: /生成|抽取|随机/ })).toHaveCount(0)
  await expect(workspace.getByRole('textbox', { name: /种子/ })).toHaveCount(0)
  await expect(workspace.getByRole('spinbutton')).toHaveCount(0)
  await expect(workspace.getByRole('radiogroup', { name: /生成|抽取|随机/ })).toHaveCount(0)
  await expect(workspace.getByRole('radiogroup', { name: '素材库显示方式', exact: true })).toBeVisible()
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
  await expect(workspace.getByLabel('素材库列表', { exact: true }).locator('[data-hierarchy-node-id]')).toHaveCount(2)
  await expectManagementOnly(workspace)
  expect(await workspace.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.HIERARCHY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-hierarchy-${testInfo.project.name}.png` })
})

test('management creates empty module containers and modules that remain editable', async ({ page }) => {
  const { workspace, requests, creates } = await openManagement(page)
  await expectManagementOnly(workspace)
  const librarySearch = workspace.getByRole('searchbox', { name: '查找素材库', exact: true })
  await librarySearch.fill('不存在的旧搜索')
  await expect(workspace.getByText('没有匹配的素材库', { exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '清除搜索', exact: true }).click()
  await expect(librarySearch).toHaveValue('')
  await librarySearch.fill('另一个旧搜索')
  await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
  // 创建表单通过 Portal 展示，根库与子库都从同一个对话框完成。
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  await expect(dialog.getByRole('combobox', { name: '素材库形式', exact: true })).toHaveValue('mixed')
  await dialog.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('modules')
  await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('新建课程')
  await dialog.getByRole('combobox', { name: '新素材库所属分类', exact: true }).selectOption('2')
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(workspace.getByRole('heading', { name: '新建课程', exact: true })).toBeVisible()
  await expect(librarySearch).toHaveValue('')
  await expect(workspace).toContainText('可新建素材库后录入素材，也可迁入已有素材库')
  await workspace.getByRole('button', { name: '新建第一个素材库', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: '所属素材库', exact: true })).toHaveValue('新建课程')
  await expect(dialog.getByRole('textbox', { name: '所属素材库', exact: true })).toHaveAttribute('readonly', '')
  await expect(dialog.getByRole('combobox', { name: '素材库形式', exact: true })).toHaveValue('mixed')
  await dialog.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('direct')
  await expect(dialog.getByRole('combobox', { name: '新素材库所属分类', exact: true })).toHaveCount(0)
  await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('待整理模块')
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.material-library-dialog')).toContainText('待整理模块')
  await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await expect(librarySearch).toHaveValue('')
  await expect(workspace.getByRole('button', { name: '打开素材库 待整理模块', exact: true })).toBeEnabled()
  await expectManagementOnly(workspace)
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
  await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('新建普通库')
  await dialog.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('direct')
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.material-library-dialog')).toContainText('新建普通库')
  expect(creates).toEqual([
    expect.objectContaining({ name: '新建课程', categoryId: 2, contentMode: 'modules', parentGroupId: null }),
    expect.objectContaining({ name: '待整理模块', categoryId: 2, contentMode: 'direct', parentGroupId: 100 }),
    expect.objectContaining({ name: '新建普通库', categoryId: 2, contentMode: 'direct', parentGroupId: null }),
  ])
  expect(requests).toEqual([])
})

test('management creation dialogs cancel without writes and preserve failed input before retry', async ({ page }, testInfo) => {
  const { workspace, creates, creation, state } = await openManagement(page)
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const name = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
  const description = dialog.getByRole('textbox', { name: '说明（可选）', exact: true })
  const submit = dialog.getByRole('button', { name: /^创建并打开/ })
  const trigger = workspace.getByRole('button', { name: '新建素材库', exact: true })
  for (const child of [false, true]) {
    const libraryName = child ? '重试小素材库' : '重试大素材库'
    const note = child ? '失败后仍保留小库说明' : '失败后仍保留大库说明'
    const before = creates.length
    if (child) await workspace.getByRole('searchbox', { name: '查找素材库', exact: true }).fill('旧模块搜索')
    const open = async () => {
      await trigger.click()
      await expect(name).toBeFocused()
      await dialog.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption(child ? 'direct' : 'modules')
      await name.fill(libraryName)
      await description.fill(note)
      if (!child) await dialog.getByRole('combobox', { name: '新素材库所属分类', exact: true }).selectOption('2')
    }
    await open()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    expect(creates).toHaveLength(before)
    await open()
    const bounds = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return { overflow: element.scrollWidth - element.clientWidth, left: rect.left, right: rect.right, viewportWidth: innerWidth }
    })
    expect(bounds.overflow).toBeLessThanOrEqual(1)
    expect(bounds.left).toBeGreaterThanOrEqual(-1)
    expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth + 1)
    if (process.env.HIERARCHY_VISUAL_CHECK) await dialog.screenshot({ path: testInfo.outputPath(`create-${child ? 'child' : 'parent'}-library.png`) })
    let release = () => {}
    creation.waitFor = new Promise<void>((resolve) => { release = resolve })
    creation.failNext = true
    try {
      await submit.click()
      await expect.poll(() => creates.length).toBe(before + 1)
      await expect(submit).toBeDisabled()
      await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeDisabled()
      // 等待中的表单不能因键盘连发而重复写入。
      await name.dispatchEvent('keydown', { key: 'Enter', bubbles: true })
    } finally {
      release()
      creation.waitFor = undefined
    }
    await expect(submit).toBeEnabled()
    await expect(name).toHaveValue(libraryName)
    await expect(description).toHaveValue(note)
    expect(creates).toHaveLength(before + 1)
    expect(state.data.groups.filter((group) => group.name === libraryName)).toHaveLength(0)
    await submit.click()
    await expect(dialog).toHaveCount(0)
    expect(creates.slice(before)).toEqual([
      expect.objectContaining({ name: libraryName, description: note, categoryId: 2, contentMode: child ? 'direct' : 'modules', parentGroupId: child ? 100 : null }),
      expect.objectContaining({ name: libraryName, description: note, categoryId: 2, contentMode: child ? 'direct' : 'modules', parentGroupId: child ? 100 : null }),
    ])
    expect(state.data.groups.filter((group) => group.name === libraryName)).toHaveLength(1)
    if (child) {
      await expect(page.locator('.material-library-dialog')).toContainText(libraryName)
      await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
      await expect(workspace.getByRole('searchbox', { name: '查找素材库', exact: true })).toHaveValue('')
    } else await expect(workspace.getByRole('heading', { name: libraryName, exact: true })).toBeVisible()
  }
})

test('management renames and moves modules and exposes copy/archive with no random requests', async ({ page }) => {
  const { workspace, requests } = await openManagement(page)
  await workspace.getByRole('button', { name: '打开素材库 课程库甲', exact: true }).click()
  await workspace.getByRole('button', { name: '管理素材库 课程甲模块一', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  await workspace.getByRole('textbox', { name: '编辑素材库名称', exact: true }).fill('修改后的模块')
  await workspace.getByRole('button', { name: '保存', exact: true }).click()
  await workspace.getByRole('button', { name: '管理素材库 修改后的模块', exact: true }).click()
  await page.getByLabel('移动素材库至', { exact: true }).selectOption('20')
  await expect(workspace.getByRole('button', { name: '打开素材库 修改后的模块', exact: true })).toHaveCount(0)
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await workspace.getByRole('button', { name: '打开素材库 课程库乙', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '打开素材库 修改后的模块', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '管理素材库 修改后的模块', exact: true }).click()
  await page.getByRole('menuitem', { name: '复制素材库', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '打开素材库 修改后的模块 副本', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '管理当前素材库', exact: true }).click()
  await page.getByRole('menuitem', { name: '归档素材库', exact: true }).click()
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
  await dismissGenerationNavigationScope(page)
  await openShortcut('置顶：课程库甲')
  const workspace = page.getByLabel('素材库结构管理', { exact: true })
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  await openShortcut('置顶：课程库乙')
  await expect(workspace.getByRole('heading', { name: '课程库乙', exact: true })).toBeVisible()
  await expect(workspace.getByLabel('素材库列表', { exact: true })).toContainText('课程乙模块一')
  await openShortcut('最近打开：课程库甲')
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await openShortcut('置顶：课程库甲')
  await expect(workspace.getByRole('heading', { name: '课程库甲', exact: true })).toBeVisible()
  expect(state.settingsWrites.some((settings) => settings.defaultGroupId === 10 || settings.defaultGroupId === 20)).toBe(false)
  await openShortcut('置顶：原有普通素材库')
  await expect(page.locator('.material-library-dialog')).toBeVisible()
})

test('management preserves each library search and identifies same-name modules by their source path', async ({ page }) => {
  const { workspace, requests } = await openManagement(page, [...groups,
    { id: 41, name: '同名模块', categoryId: 1, parentGroupId: 10, contentMode: 'direct', itemCount: 0, enabledCount: 0 },
    { id: 42, name: '同名模块', categoryId: 1, parentGroupId: 20, contentMode: 'direct', itemCount: 0, enabledCount: 0 },
  ])
  const librarySearch = workspace.getByRole('searchbox', { name: '查找素材库', exact: true })
  const moduleSearch = workspace.getByRole('searchbox', { name: '查找素材库', exact: true })
  await librarySearch.fill('课程库')
  await workspace.getByRole('button', { name: '打开素材库 课程库甲', exact: true }).click()
  await moduleSearch.fill('课程甲')
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await expect(librarySearch).toHaveValue('课程库')
  await workspace.getByRole('button', { name: '打开素材库 课程库乙', exact: true }).click()
  await expect(moduleSearch).toHaveValue('')
  await moduleSearch.fill('课程乙')
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await workspace.getByRole('button', { name: '打开素材库 课程库甲', exact: true }).click()
  await expect(moduleSearch).toHaveValue('课程甲')
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await workspace.getByRole('button', { name: '打开素材库 待录入课程库', exact: true }).click()
  await workspace.getByRole('button', { name: '迁入素材库', exact: true }).click()
  const source = workspace.getByRole('combobox', { name: '选择迁入的已有素材库', exact: true })
  await expect(source.locator('option[value="41"]')).toHaveText('工作 › 课程库甲 › 同名模块')
  await expect(source.locator('option[value="42"]')).toHaveText('工作 › 课程库乙 › 同名模块')
  await source.selectOption('41')
  await workspace.getByRole('button', { name: '确认迁入', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '打开素材库 同名模块', exact: true })).toBeVisible()
  expect(requests).toEqual([])
})

test('an empty classification offers creation and returns to the new library classification', async ({ page }, testInfo) => {
  const { workspace } = await openManagement(page)
  await workspace.getByRole('button', { name: '返回素材库', exact: true }).click()
  const category = page.locator(`.material-category-outline .category-outline-${testInfo.project.use.isMobile ? 'mobile-list' : 'tree'} [data-category-key="category:3"]`)
  await category.locator('.category-outline-label').click()
  await expect(page.getByText('当前大类还没有素材库', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '在当前大类新建素材库', exact: true }).click()
  await page.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('其他分类的新父库')
  await page.getByRole('combobox', { name: '新素材库所属分类', exact: true }).selectOption('2')
  await page.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('modules')
  await page.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(workspace.getByRole('heading', { name: '其他分类的新父库', exact: true })).toBeVisible()
  await expect(workspace.getByRole('button', { name: '新建第一个素材库', exact: true })).toBeVisible()
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await workspace.getByRole('button', { name: '返回素材库', exact: true }).click()
  await expect(page.locator('.material-library-card-main').filter({ hasText: '其他分类的新父库' })).toBeVisible()
  await expect(page.locator('.material-library-card-main').filter({ hasText: '原有普通素材库' })).toHaveCount(0)
})

test('creation keeps later shortcut requests focused on their requested parent libraries', async ({ page }) => {
  const { workspace, requests } = await openManagement(page)
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const openShortcut = async (name: string) => {
    await page.keyboard.press('ControlOrMeta+k')
    const palette = page.getByRole('dialog', { name: /^命令面板/ })
    await palette.getByRole('searchbox', { name: '搜索命令', exact: true }).fill(name)
    await palette.getByRole('option', { name: `打开素材库：${name}`, exact: true }).click()
    await expect(palette).toHaveCount(0)
    await expect(workspace.getByRole('heading', { name, exact: true })).toBeVisible()
  }

  await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
  await dialog.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('modules')
  await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('快捷跳转前的新大库')
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(workspace.getByRole('heading', { name: '快捷跳转前的新大库', exact: true })).toBeVisible()
  // 本地创建与外部快捷请求各自递增，不能碰巧同号就沿用上一个父库的状态。
  await openShortcut('课程库甲')
  await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
  await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('快捷跳转前的新小库')
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(page.locator('.material-library-dialog')).toContainText('快捷跳转前的新小库')
  await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await openShortcut('课程库乙')
  expect(requests).toEqual([])
})

test('creating a child while its parent changes classification returns to the current classification', async ({ page }) => {
  const { workspace, state } = await openManagement(page)
  await workspace.getByRole('button', { name: '打开素材库 课程库甲', exact: true }).click()
  let submittedCategoryId: unknown
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as Record<string, unknown>
    submittedCategoryId = payload.categoryId
    const parent = state.data.groups.find((group) => group.id === Number(payload.parentGroupId))!
    // 模拟另一设备在请求返回前移动父库；真实后端按父库当前分类投影子库。
    parent.categoryId = 2
    const children = state.data.groups.filter((group) => group.parentGroupId === parent.id)
    for (const child of children) child.categoryId = parent.categoryId
    const groupId = 100
    state.data.groups.push({ ...state.data.groups[0], id: groupId, name: String(payload.name),
      categoryId: parent.categoryId, parentGroupId: parent.id, contentMode: 'direct', itemCount: 0, enabledCount: 0 })
    parent.moduleCount = children.length + 1
    await route.fulfill({ json: { message: '已创建素材库', groupId, data: state.data } })
  })
  await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('迁移分类中的新小库')
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(page.locator('.material-library-dialog')).toContainText('迁移分类中的新小库')
  expect(submittedCategoryId).toBe(1)
  await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await expect(workspace.getByRole('button', { name: '打开素材库 课程库甲', exact: true })).toBeVisible()
})