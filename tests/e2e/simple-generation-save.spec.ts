import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

type SavePayload = {
  groupId: number
  autoDeduplicate: boolean
  requestId: string
  entries: Array<{ clientId: string; title: string; text: string; images: Array<{ fileName: string; mimeType: string; dataBase64: string }> }>
}

const sourceDialog = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })
const saveDialog = (page: Page) => page.getByRole('dialog', { name: '保存临时素材到素材库', exact: true })
const positionDialog = (page: Page) => page.getByRole('dialog', { name: '新建保存位置', exact: true })
const positionRow = (page: Page, name: string) => saveDialog(page).getByRole('tree', { name: '保存位置', exact: true }).getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })

async function openSimple(page: Page) {
  const state = await openCategories(page, { groups: [
    { id: 1, name: '直接大库', categoryId: 1, contentMode: 'direct' },
    { id: 2, name: '分层大库', categoryId: 1, contentMode: 'modules', moduleCount: 1, availableModuleCount: 1 },
    { id: 3, name: '目标小库', categoryId: 1, parentGroupId: 2, contentMode: 'direct' },
  ] })
  const creates: Array<{ name: string; categoryId: number | null; parentGroupId: number | null; contentMode: 'direct' | 'modules' | 'mixed' }> = []
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as typeof creates[number]
    creates.push(payload)
    const id = 100 + creates.length
    state.data.groups.push({ ...state.data.groups[0], ...payload, id, itemCount: 0, enabledCount: 0 })
    await route.fulfill({ json: { message: '素材库已创建', groupId: id, data: state.data } })
  })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  await sourceDialog(page).getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = sourceDialog(page).getByRole('region', { name: '简单生成', exact: true })
  await expect(panel).toBeVisible()
  return { panel, state, creates }
}

async function addLines(panel: Locator, text: string) {
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(text)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
}

async function expand(dialog: Locator, name: string) {
  const toggle = dialog.getByRole('button', { name: `展开 ${name}`, exact: true })
  if (await toggle.count()) await toggle.click()
}

async function nameNewLibrary(page: Page) {
  await saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true }).fill('临时收藏')
}

async function choosePosition(page: Page, name: string) {
  await positionRow(page, name).click()
  await expect(positionRow(page, name)).toHaveAttribute('aria-selected', 'true')
}

function receipt(payload: SavePayload, data: unknown) {
  return {
    message: `已保存 ${payload.entries.length} 条素材`, data,
    insertedIds: payload.entries.map((_, index) => 100 + index),
    insertedValues: payload.entries.map((entry) => entry.text),
    outcomes: payload.entries.map((entry, index) => ({ clientId: entry.clientId, status: 'saved', itemId: 100 + index })),
  }
}

for (const target of [{ name: '未分类', categoryId: null, parentGroupId: null }, { name: '分层大库', categoryId: 1, parentGroupId: 2 }]) {
  test(`temporary materials create a library within ${target.name} without clearing the temporary pool`, async ({ page }) => {
    const { panel, state, creates } = await openSimple(page)
    const writes: SavePayload[] = []
    const historyWrites: string[] = []
    page.on('request', (request) => { if (request.url().endsWith('/api/save_generation_history')) historyWrites.push(request.url()) })
    await page.route('**/api/add_complex_items', async (route) => {
      const payload = route.request().postDataJSON() as SavePayload
      writes.push(payload)
      await route.fulfill({ json: receipt(payload, state.data) })
    })
    await expect(panel.getByRole('button', { name: '保存到素材库', exact: true })).toBeDisabled()
    await addLines(panel, '相同素材\n相同素材\n另一条素材')
    expect(writes).toEqual([])
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    const dialog = saveDialog(page)
    await expect(dialog.getByRole('combobox')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '根目录', exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('textbox', { name: '新目录名称', exact: true })).toHaveCount(0)
    await expect(dialog.getByText(/^保存位置：/)).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '新建', exact: true })).toBeVisible()
    await nameNewLibrary(page)
    // 填好名称不能隐式存入根目录；展开分类也不能代替明确选位置。
    const save = dialog.getByRole('button', { name: '保存', exact: true })
    await expect(save).toBeDisabled()
    await expand(dialog, '工作')
    await expect(positionRow(page, '直接大库')).toBeVisible()
    await choosePosition(page, '直接大库')
    await expect(save).toBeDisabled()
    await expect(dialog.getByRole('button', { name: '启用子库', exact: true })).toBeVisible()
    await expect(positionRow(page, '目标小库')).toHaveCount(0)
    await dialog.getByRole('button', { name: '折叠 工作', exact: true }).click()
    await expand(dialog, '工作')
    await expect(positionRow(page, '直接大库')).toHaveAttribute('aria-selected', 'true')
    await expect(save).toBeDisabled()
    await choosePosition(page, target.name)
    if (target.parentGroupId === null) {
      const deduplicate = dialog.getByRole('checkbox', { name: '保存时自动去重', exact: true })
      await expect(deduplicate).toBeInViewport()
      const checkbox = await deduplicate.boundingBox()
      expect(checkbox!.width).toBeGreaterThan(0)
      expect(checkbox!.width).toBeLessThanOrEqual(32)
      expect(checkbox!.height).toBeLessThanOrEqual(32)
    }
    await expect(save).toBeInViewport()
    await save.click()
    await expect(dialog).toHaveCount(0)
    await expect(panel).toContainText('已永久保存 3 条素材')
    await expect(panel.getByText('暂存 3 条素材', { exact: true })).toBeVisible()
    expect(creates).toHaveLength(1)
    expect(creates[0]).toMatchObject({ name: '临时收藏', categoryId: target.categoryId, parentGroupId: target.parentGroupId, contentMode: 'mixed' })
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ groupId: 101, autoDeduplicate: false })
    expect(writes[0].entries.map((entry) => entry.text)).toEqual(['相同素材', '相同素材', '另一条素材'])
    expect(historyWrites).toEqual([])
  })
}

for (const parent of [{ name: '项目甲', categoryId: 11, parentGroupId: null }, { name: '分层大库', categoryId: 1, parentGroupId: 2 }]) {
  test(`temporary materials create a destination within ${parent.name} before saving`, async ({ page }) => {
    const { panel, state } = await openSimple(page)
    const creates: Array<Record<string, unknown>> = []
    const writes: SavePayload[] = []
    await page.route('**/api/create_group', async (route) => {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      creates.push(payload)
      state.data.groups.push({ ...state.data.groups[0], id: 99, name: String(payload.name), categoryId: parent.categoryId, parentGroupId: parent.parentGroupId, contentMode: 'direct', itemCount: 0, enabledCount: 0 })
      await route.fulfill({ json: { message: '素材库已创建', groupId: 99, data: state.data } })
    })
    await page.route('**/api/add_complex_items', async (route) => {
      const payload = route.request().postDataJSON() as SavePayload
      writes.push(payload)
      if (parent.parentGroupId !== null && writes.length === 1) return route.fulfill({ status: 503, json: { error: '保存回执暂时不可用' } })
      await route.fulfill({ json: receipt(payload, state.data) })
    })
    await addLines(panel, '目录中的素材')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    await expand(saveDialog(page), '工作')
    await choosePosition(page, parent.name)
    await expect(saveDialog(page).getByRole('combobox', { name: '保存方式', exact: true })).toHaveCount(0)
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true }).fill('临时收藏')
    await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
    if (parent.parentGroupId !== null) {
      // 新库已经创建，写入回执丢失时只重试原批次，不能再次建库。
      await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
      await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
    }
    await expect(saveDialog(page)).toHaveCount(0)
    expect(creates).toHaveLength(1)
    expect(creates[0]).toMatchObject({ name: '临时收藏', categoryId: parent.categoryId, contentMode: 'mixed' })
    expect(creates[0].parentGroupId ?? null).toBe(parent.parentGroupId)
    expect(writes).toHaveLength(parent.parentGroupId === null ? 1 : 2)
    expect(writes[0].groupId).toBe(99)
    if (parent.parentGroupId !== null) {
      expect(writes[0].requestId).toBeTruthy()
      expect(writes[1]).toEqual(writes[0])
    }
  })
}

for (const nested of [false, true]) {
  test(`temporary materials create a ${nested ? 'nested directory and parent library' : 'root directory'} before saving a new library`, async ({ page }) => {
    const { panel, state } = await openSimple(page)
    const categories = [...state.data.categories]
    const groups = [...state.data.groups]
    const categoryCreates: Array<{ name: string; parentId: number | null; requestId: string }> = []
    const groupCreates: Array<{ name: string; categoryId: number | null; parentGroupId: number | null; contentMode: 'direct' | 'modules' | 'mixed' }> = []
    const writes: SavePayload[] = []
    await page.route('**/api/create_material_category', async (route) => {
      const payload = route.request().postDataJSON() as typeof categoryCreates[number]
      categoryCreates.push(payload)
      if (!nested && categoryCreates.length === 1) return route.fulfill({ status: 503, json: { error: '目录创建暂时不可用' } })
      categories.push({ ...categories[0], id: 90, name: payload.name, parentId: payload.parentId, groupCount: 0, itemCount: 0 })
      await route.fulfill({ json: { message: '目录已创建', createdCategoryId: 90, data: { ...state.data, categories, groups } } })
    })
    await page.route('**/api/create_group', async (route) => {
      const payload = route.request().postDataJSON() as typeof groupCreates[number]
      groupCreates.push(payload)
      const id = 98 + groupCreates.length
      groups.push({ ...groups[0], id, name: payload.name, categoryId: payload.parentGroupId === null ? payload.categoryId : null,
        parentGroupId: payload.parentGroupId, contentMode: payload.contentMode, itemCount: 0, enabledCount: 0, moduleCount: 0, availableModuleCount: 0 })
      await route.fulfill({ json: { message: '素材库已创建', groupId: id, data: { ...state.data, categories, groups } } })
    })
    await page.route('**/api/add_complex_items', async (route) => {
      const payload = route.request().postDataJSON() as SavePayload
      writes.push(payload)
      await route.fulfill({ json: receipt(payload, { ...state.data, categories, groups }) })
    })
    await addLines(panel, '新库里的第一条\n新库里的第二条')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    // 创建回执已经包含节点；刷新失败时仍可接着创建下一级并保存。
    await page.route('**/api/load_app_data', async (route) => {
      if (nested) return route.fulfill({ status: 503, json: { error: '目录刷新暂时不可用' } })
      await route.fulfill({ json: { ...state.data, categories, groups } })
    })
    const dialog = saveDialog(page)
    const libraryName = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
    await libraryName.fill('临时收藏内容库')
    if (nested) await choosePosition(page, '项目甲')
    await expect(libraryName).toHaveValue('临时收藏内容库')
    const parentBounds = await dialog.boundingBox()
    await dialog.getByRole('button', { name: '新建', exact: true }).click()
    const create = positionDialog(page)
    await expect(create.getByRole('radio', { name: '目录', exact: true })).toBeChecked()
    const createBounds = await create.boundingBox()
    const viewport = page.viewportSize()!
    // 创建窗按内容收紧；手机仍完整容纳两种类型与输入，避免横向滑动。
    expect(createBounds).not.toBeNull()
    if (viewport.width > 680) expect(createBounds!.width).toBeLessThan(parentBounds!.width)
    else {
      expect(createBounds!.x).toBeGreaterThanOrEqual(0)
      expect(createBounds!.x + createBounds!.width).toBeLessThanOrEqual(viewport.width)
      expect(await create.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    }
    await create.getByRole('radio', { name: '目录', exact: true }).check()
    const categoryName = create.getByRole('textbox', { name: '新目录名称', exact: true })
    await categoryName.fill('临时收藏目录')
    await create.getByRole('button', { name: '创建', exact: true }).click()
    if (!nested) {
      await expect(create.getByRole('alert')).toContainText('目录创建暂时不可用')
      await expect(categoryName).toHaveValue('临时收藏目录')
      await create.getByRole('button', { name: '创建', exact: true }).click()
    }
    await expect(create).toHaveCount(0)
    await expect(libraryName).toHaveValue('临时收藏内容库')
    await expect(dialog.locator('[aria-selected="true"]')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await choosePosition(page, '临时收藏目录')
    if (nested) {
      await dialog.getByRole('button', { name: '新建', exact: true }).click()
      await create.getByRole('radio', { name: '素材库', exact: true }).check()
      await create.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('临时收藏一级库')
      await create.getByRole('button', { name: '创建', exact: true }).click()
      await expect(create).toHaveCount(0)
      await expect(libraryName).toHaveValue('临时收藏内容库')
      await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
      await choosePosition(page, '临时收藏一级库')
    }
    await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeEnabled()
    expect(writes).toHaveLength(0)
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(categoryCreates.at(-1)).toMatchObject({ name: '临时收藏目录', parentId: nested ? 11 : null })
    expect(categoryCreates.at(-1)?.requestId).toBeTruthy()
    expect(groupCreates).toHaveLength(nested ? 2 : 1)
    if (nested) expect(groupCreates[0]).toMatchObject({ name: '临时收藏一级库', categoryId: 90, parentGroupId: null, contentMode: 'mixed' })
    expect(groupCreates.at(-1)).toMatchObject({ name: '临时收藏内容库', categoryId: 90, parentGroupId: nested ? 99 : null, contentMode: 'mixed' })
    expect(writes).toHaveLength(1)
    expect(writes[0].groupId).toBe(nested ? 100 : 99)
    expect(writes[0].entries.map((entry) => entry.text)).toEqual(['新库里的第一条', '新库里的第二条'])
    await expect(panel.getByText('暂存 2 条素材', { exact: true })).toBeVisible()
  })
}

test('a delayed directory creation cannot add its destination after a dataset change', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  let releaseCreation!: () => void
  const creationGate = new Promise<void>((resolve) => { releaseCreation = resolve })
  let creationStarted = false
  await page.route('**/api/create_material_category', async (route) => {
    creationStarted = true
    await creationGate
    const created = { ...state.data.categories[0], id: 90, name: '旧工作区目录', parentId: null }
    await route.fulfill({ json: { message: '目录已创建', createdCategoryId: 90, data: { ...state.data, categories: [...state.data.categories, created] } } })
  })
  await addLines(panel, '当前临时素材')
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  const dialog = saveDialog(page)
  await dialog.getByRole('button', { name: '新建', exact: true }).click()
  const create = positionDialog(page)
  await create.getByRole('radio', { name: '目录', exact: true }).check()
  await create.getByRole('textbox', { name: '新目录名称', exact: true }).fill('旧工作区目录')
  try {
    await create.getByRole('button', { name: '创建', exact: true }).click()
    await expect.poll(() => creationStarted).toBe(true)
    await page.evaluate(() => {
      localStorage.setItem('random-token-studio:offline-queue-dataset-generation-v1', 'temporary-create-new-dataset')
      window.dispatchEvent(new Event('random-token-studio:offline-queue-scope-changed'))
    })
    const created = page.waitForResponse((response) => response.url().endsWith('/api/create_material_category'))
    releaseCreation()
    await (await created).finished()
    await expect(create).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeEnabled()
    await expect(dialog.getByRole('treeitem').filter({ has: page.getByText('旧工作区目录', { exact: true }) })).toHaveCount(0)
    await nameNewLibrary(page)
    await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await choosePosition(page, '工作')
    await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeEnabled()
  } finally { releaseCreation() }
})

test('image and title saving retries the same request after a failed receipt', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  const writes: SavePayload[] = []
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    writes.push(payload)
    // 首次回执丢失后仍保留草稿，重试沿用请求身份，服务端可返回原有结果。
    if (writes.length === 1) return route.fulfill({ status: 503, json: { error: '保存回执暂时不可用' } })
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  await panel.getByRole('textbox', { name: '临时素材标题', exact: true }).fill('图文标题')
  await panel.getByRole('textbox', { name: '临时复杂素材内容', exact: true }).fill('第一行\n第二行')
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
  await panel.getByLabel('选择图片', { exact: true }).setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer })
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '工作')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
  await expect(saveDialog(page).getByRole('button', { name: '重新选择位置', exact: true })).toHaveCount(0)
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(writes).toHaveLength(2)
  expect(writes[0].requestId).toBeTruthy()
  expect(writes[1]).toEqual(writes[0])
  expect(writes[0].entries[0]).toMatchObject({ title: '图文标题', text: '第一行\n第二行' })
  expect(writes[0].entries[0].images).toHaveLength(1)
  expect(writes[0].entries[0].images[0]).toMatchObject({ fileName: 'pixel.png', mimeType: 'image/png' })
  expect(writes[0].entries[0].images[0].dataBase64.split(',').pop()).toBe(buffer.toString('base64'))
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
})

test('a rejected first write keeps its created library across reopening and saves corrected materials', async ({ page }) => {
  const { panel, state, creates } = await openSimple(page)
  const writes: SavePayload[] = []
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    writes.push(payload)
    if (writes.length === 1) return route.fulfill({ status: 400, json: { error: '素材字段校验失败' } })
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  await addLines(panel, '需要修改的素材')
  await sourceDialog(page).getByRole('button', { name: '使用临时素材', exact: true }).click()
  const source = page.getByRole('button', { name: '选择生成范围', exact: true })
  await source.click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await choosePosition(page, '工作')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('素材字段校验失败')
  await expect(saveDialog(page)).toContainText('素材库已创建，请检查临时素材后重试保存')
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await sourceDialog(page).getByRole('button', { name: '取消', exact: true }).click()

  // 明确拒绝的写入允许修正内容；已创建目标仍必须跨外层卸载保留。
  await source.click()
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await addLines(panel, '已经修正的素材')
  await panel.getByRole('button', { name: '继续确认保存', exact: true }).click()
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(creates).toHaveLength(1)
  expect(writes).toHaveLength(2)
  expect(writes[0].groupId).toBe(101)
  expect(writes[1].groupId).toBe(writes[0].groupId)
  expect(writes[1].requestId).not.toBe(writes[0].requestId)
  expect(writes[1].entries.map((entry) => entry.text)).toEqual(['已经修正的素材'])
  await expect(panel).toContainText('已永久保存 1 条素材')
})

test('pending saves stay reachable after clearing the pool and retry only the original snapshot', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  const writes: SavePayload[] = []
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    writes.push(payload)
    if (writes.length === 1) return route.fulfill({ status: 503, json: { error: '保存回执暂时不可用' } })
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  await addLines(panel, '上次提交的素材')
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '工作')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await expect(panel.getByText('暂存 0 条素材', { exact: true })).toBeVisible()

  // 清空的是临时池，尚未确认的写入仍需有入口继续取得原请求回执。
  const pendingSave = panel.getByRole('button', { name: '继续确认保存', exact: true })
  await expect(pendingSave).toBeEnabled()
  await pendingSave.click()
  await expect(saveDialog(page)).toContainText('正在确认上次提交的 1 条素材')
  await expect(saveDialog(page).getByRole('button', { name: '重试保存', exact: true })).toBeEnabled()
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await addLines(panel, '本次新添加的素材')
  await pendingSave.click()
  await expect(saveDialog(page)).toContainText('正在确认上次提交的 1 条素材')
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)

  expect(writes).toHaveLength(2)
  expect(writes[0].requestId).toBeTruthy()
  expect(writes[1]).toEqual(writes[0])
  expect(writes[1].entries.map((entry) => entry.text)).toEqual(['上次提交的素材'])
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
  await expect(panel.getByRole('region', { name: '临时素材', exact: true })).toContainText('本次新添加的素材')
  await expect(panel.getByRole('region', { name: '临时素材', exact: true })).not.toContainText('上次提交的素材')
  await expect(pendingSave).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '保存到素材库', exact: true })).toBeEnabled()
})

test('pending saves survive closing the source picker and resume with the original destination', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  const writes: SavePayload[] = []
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    writes.push(payload)
    if (writes.length === 1) return route.fulfill({ status: 503, json: { error: '保存回执暂时不可用' } })
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  await addLines(panel, '已经应用的临时素材')
  await sourceDialog(page).getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(sourceDialog(page)).toHaveCount(0)
  const source = page.getByRole('button', { name: '选择生成范围', exact: true })
  await source.click()
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '工作')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await sourceDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(sourceDialog(page)).toHaveCount(0)

  // 外层来源弹窗卸载后，请求快照和目标路径仍属于生成工作台的待确认保存。
  await source.click()
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: '继续确认保存', exact: true }).click()
  await expect(saveDialog(page)).toContainText('正在确认上次提交的 1 条素材')
  await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toBeDisabled()
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(writes).toHaveLength(2)
  expect(writes[0].requestId).toBeTruthy()
  expect(writes[1]).toEqual(writes[0])
  expect(writes[1].entries.map((entry) => entry.text)).toEqual(['已经应用的临时素材'])
  await expect(panel).toContainText('已永久保存 1 条素材')
  await expect(panel.getByRole('button', { name: '保存到素材库', exact: true })).toBeEnabled()
})

test('a changed dataset releases the pending save and starts a new request for the current destination', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  const writes: SavePayload[] = []
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    writes.push(payload)
    if (writes.length === 1) return route.fulfill({ status: 503, json: { error: '保存回执暂时不可用' } })
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  await addLines(panel, '当前临时素材')
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '工作')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(panel.getByRole('button', { name: '继续确认保存', exact: true })).toBeEnabled()

  // 模拟恢复备份后的数据集代际变化，旧请求不能占用新工作区的保存入口。
  await page.evaluate(() => {
    localStorage.setItem('random-token-studio:offline-queue-dataset-generation-v1', 'temporary-save-new-dataset')
    window.dispatchEvent(new Event('random-token-studio:offline-queue-scope-changed'))
  })
  await expect(panel.getByRole('button', { name: '继续确认保存', exact: true })).toHaveCount(0)
  const save = panel.getByRole('button', { name: '保存到素材库', exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  await nameNewLibrary(page)
  await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await expect(saveDialog(page).locator('[aria-selected="true"]')).toHaveCount(0)
  await expand(saveDialog(page), '工作')
  await expand(saveDialog(page), '分层大库')
  await choosePosition(page, '分层大库')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(writes).toHaveLength(2)
  expect(writes[0].groupId).toBe(101)
  expect(writes[1].groupId).toBe(102)
  expect(writes[1].requestId).toBeTruthy()
  expect(writes[1].requestId).not.toBe(writes[0].requestId)
  expect(writes[1].entries.map((entry) => entry.text)).toEqual(['当前临时素材'])
  await expect(panel).toContainText('已永久保存 1 条素材')
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
})

test('a save completed before a dataset change cannot close the new dialog after its refresh returns', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  let releaseRefresh!: () => void
  const refreshGate = new Promise<void>((resolve) => { releaseRefresh = resolve })
  let refreshStarted = false
  await page.route('**/api/load_app_data', async (route) => {
    refreshStarted = true
    await refreshGate
    await route.fulfill({ json: state.data })
  })
  await addLines(panel, '旧数据集的保存')
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '工作')
  try {
    await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
    await expect.poll(() => refreshStarted).toBe(true)
    // 写入已确认，但刷新仍在等待；此时切换工作区，旧完成通知必须失效。
    await page.evaluate(() => {
      localStorage.setItem('random-token-studio:offline-queue-dataset-generation-v1', 'temporary-save-refresh-new-dataset')
      window.dispatchEvent(new Event('random-token-studio:offline-queue-scope-changed'))
    })
    const refreshed = page.waitForResponse((response) => response.url().endsWith('/api/load_app_data'))
    releaseRefresh()
    await (await refreshed).finished()
    await expect(saveDialog(page).getByRole('button', { name: '取消', exact: true })).toBeEnabled()
    await nameNewLibrary(page)
    await expand(saveDialog(page), '工作')
    await expand(saveDialog(page), '分层大库')
    await choosePosition(page, '分层大库')
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeEnabled()
    await expect(positionRow(page, '分层大库')).toHaveAttribute('aria-selected', 'true')
    await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
    await expect(panel).not.toContainText('已永久保存')
  } finally { releaseRefresh() }
})

for (const kind of ['category', 'parent'] as const) {
  test(`a committed ${kind} creation retries its original request after a lost receipt`, async ({ page }) => {
    const { panel, state } = await openSimple(page)
    const creates: Array<{ requestId: string; name: string; parentId?: number | null; categoryId?: number | null; contentMode?: string }> = []
    const command = kind === 'category' ? 'create_material_category' : 'create_group'
    const rejected = kind === 'category' ? 2 : 0
    await page.route(`**/api/${command}`, async (route) => {
      const payload = route.request().postDataJSON() as typeof creates[number]
      creates.push(payload)
      if (creates.length <= rejected) return route.fulfill({ status: 400, json: { error: '目录名称校验失败' } })
      if (creates.length === rejected + 1) {
        // 服务端已经提交，但客户端只收到错误；重试必须找回原回执，不能用同名库猜测。
        if (kind === 'category') state.data.categories.push({ ...state.data.categories[0], id: 90, name: payload.name, parentId: 1 })
        else state.data.groups.push({ ...state.data.groups[1], id: 90, name: payload.name, categoryId: 1, moduleCount: 0 })
        return route.fulfill({ status: 503, json: { error: '创建回执丢失' } })
      }
      if (!payload.requestId || payload.requestId !== creates[rejected].requestId) return route.fulfill({ status: 400, json: { error: '同级名称已存在' } })
      if (creates.length === rejected + 2) return route.fulfill({ json: { message: '不完整回执', data: state.data } })
      await route.fulfill({ json: { message: '已恢复创建结果', createdCategoryId: 90, groupId: 90, data: state.data } })
    })
    await addLines(panel, '位置创建不应提前写入素材')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    await nameNewLibrary(page)
    await choosePosition(page, '工作')
    await saveDialog(page).getByRole('button', { name: '新建', exact: true }).click()
    const dialog = positionDialog(page)
    await dialog.getByRole('radio', { name: kind === 'category' ? '目录' : '素材库', exact: true }).check()
    const name = dialog.getByRole('textbox', { name: kind === 'category' ? '新目录名称' : '新素材库名称', exact: true })
    if (rejected) {
      await name.fill('待修正名称')
      for (let index = 0; index < rejected; index += 1) {
        await dialog.getByRole('button', { name: '创建', exact: true }).click()
        await expect(dialog.getByRole('alert')).toContainText('目录名称校验失败')
        await expect(name).toBeEnabled()
      }
    }
    await name.fill('回执恢复位置')
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('创建回执丢失')
    await expect(name).toBeDisabled()
    await expect(dialog.getByRole('radio', { name: '目录', exact: true })).toBeDisabled()
    await expect(dialog.getByRole('radio', { name: '素材库', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('创建回执不完整，请重试确认')
    await expect(name).toBeDisabled()
    await expect(dialog.getByRole('radio', { name: '目录', exact: true })).toBeDisabled()
    await expect(dialog.getByRole('radio', { name: '素材库', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(creates).toHaveLength(rejected + 3)
    expect(creates[rejected].requestId).toBeTruthy()
    expect(creates[rejected + 1]).toEqual(creates[rejected])
    expect(creates[rejected + 2]).toEqual(creates[rejected])
    if (rejected) expect(creates[rejected].requestId).not.toBe(creates[0].requestId)
    await expect(positionRow(page, '回执恢复位置')).toHaveCount(1)
    await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('临时收藏')
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await choosePosition(page, '回执恢复位置')
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeEnabled()
  })
}

for (const kind of ['category', 'parent'] as const) {
  test(`a lost ${kind} position receipt survives closing the source picker and clearing the pool`, async ({ page }) => {
    const { panel, state, creates: libraries } = await openSimple(page)
    const creates: Array<{ requestId: string; name: string; parentId?: number | null; categoryId?: number | null; parentGroupId?: number | null }> = []
    const writes: SavePayload[] = []
    const command = kind === 'category' ? 'create_material_category' : 'create_group'
    await page.route(`**/api/${command}`, async (route) => {
      const payload = route.request().postDataJSON() as typeof creates[number]
      if (payload.name !== '待确认的位置') return route.fallback()
      creates.push(payload)
      if (creates.length === 1) {
        if (kind === 'category') state.data.categories.push({ ...state.data.categories[0], id: 90, name: payload.name, parentId: payload.parentId ?? null })
        else state.data.groups.push({ ...state.data.groups[1], id: 90, name: payload.name, categoryId: payload.categoryId ?? null, parentGroupId: payload.parentGroupId ?? null, moduleCount: 0 })
        return route.fulfill({ status: 503, json: { error: '位置创建回执丢失' } })
      }
      if (payload.requestId !== creates[0].requestId) return route.fulfill({ status: 400, json: { error: '同级名称已存在' } })
      await route.fulfill({ json: { message: '已确认原位置', createdCategoryId: 90, groupId: 90, data: state.data } })
    })
    await page.route('**/api/add_complex_items', async (route) => {
      const payload = route.request().postDataJSON() as SavePayload
      writes.push(payload)
      await route.fulfill({ json: receipt(payload, state.data) })
    })
    await addLines(panel, '尚未提交的旧素材')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    await nameNewLibrary(page)
    await choosePosition(page, '工作')
    await saveDialog(page).getByRole('button', { name: '新建', exact: true }).click()
    await positionDialog(page).getByRole('radio', { name: kind === 'category' ? '目录' : '素材库', exact: true }).check()
    await positionDialog(page).getByRole('textbox', { name: kind === 'category' ? '新目录名称' : '新素材库名称', exact: true }).fill('待确认的位置')
    await positionDialog(page).getByRole('button', { name: '创建', exact: true }).click()
    await expect(positionDialog(page).getByRole('alert')).toContainText('位置创建回执丢失')
    await positionDialog(page).getByRole('button', { name: '取消', exact: true }).click()
    await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
    await sourceDialog(page).getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('button', { name: '选择生成范围', exact: true }).click()
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: '清空全部', exact: true }).click()
    await panel.getByRole('button', { name: '继续确认位置', exact: true }).click()
    await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('临时收藏')
    await saveDialog(page).getByRole('button', { name: '新建', exact: true }).click()
    await expect(positionDialog(page)).toContainText('所属位置：工作')
    await expect(positionDialog(page).getByRole('textbox', { name: kind === 'category' ? '新目录名称' : '新素材库名称', exact: true })).toHaveValue('待确认的位置')
    await positionDialog(page).getByRole('button', { name: '创建', exact: true }).click()
    await expect(positionDialog(page)).toHaveCount(0)
    expect(creates).toHaveLength(2)
    expect(creates[0].requestId).toBeTruthy()
    expect(creates[1]).toEqual(creates[0])
    expect(writes).toEqual([])
    await expect(positionRow(page, '待确认的位置')).toHaveCount(1)
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
    await addLines(panel, '确认后新添加的素材')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    await choosePosition(page, '待确认的位置')
    await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
    await expect(saveDialog(page)).toHaveCount(0)
    expect(libraries).toHaveLength(1)
    expect(libraries[0]).toMatchObject({ name: '临时收藏', categoryId: kind === 'category' ? 90 : 1, parentGroupId: kind === 'parent' ? 90 : null })
    expect(writes).toHaveLength(1)
    expect(writes[0].entries.map((entry) => entry.text)).toEqual(['确认后新添加的素材'])
  })
}

test('a lost library creation receipt survives reopening with its original destination and materials', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  const creates: Array<{ requestId: string; name: string; categoryId: number | null }> = []
  const writes: SavePayload[] = []
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as typeof creates[number]
    creates.push(payload)
    if (creates.length === 1) {
      state.data.groups.push({ ...state.data.groups[0], id: 99, name: payload.name, categoryId: payload.categoryId })
      return route.fulfill({ status: 503, json: { error: '新库创建回执丢失' } })
    }
    if (creates.length === 2) return route.fulfill({ status: 400, json: { error: '稍后重试创建结果' } })
    if (!payload.requestId || payload.requestId !== creates[0].requestId) return route.fulfill({ status: 400, json: { error: '同级素材库名称已存在' } })
    if (creates.length === 3) return route.fulfill({ json: { message: '不完整回执', data: state.data } })
    await route.fulfill({ json: { message: '已恢复创建结果', groupId: 99, data: state.data } })
  })
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as SavePayload
    writes.push(payload)
    await route.fulfill({ json: receipt(payload, state.data) })
  })
  await addLines(panel, '原来要保存的素材')
  await sourceDialog(page).getByRole('button', { name: '使用临时素材', exact: true }).click()
  const source = page.getByRole('button', { name: '选择生成范围', exact: true })
  await source.click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await choosePosition(page, '工作')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('新库创建回执丢失')
  await expect(saveDialog(page).getByRole('button', { name: '重新选择位置', exact: true })).toHaveCount(0)
  expect(writes).toHaveLength(0)
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await sourceDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await source.click()
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await addLines(panel, '后来添加的素材')
  await panel.getByRole('button', { name: '继续确认保存', exact: true }).click()
  await expect(saveDialog(page)).toContainText('正在确认新素材库的创建结果')
  await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('临时收藏')
  await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toBeDisabled()
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('稍后重试创建结果')
  await expect(saveDialog(page).getByRole('button', { name: '重新选择位置', exact: true })).toHaveCount(0)
  await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toBeDisabled()
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('创建回执不完整，请重试确认')
  await expect(saveDialog(page).getByRole('button', { name: '重新选择位置', exact: true })).toHaveCount(0)
  await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toBeDisabled()
  await saveDialog(page).getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(creates).toHaveLength(4)
  expect(creates[0].requestId).toBeTruthy()
  expect(creates[1]).toEqual(creates[0])
  expect(creates[2]).toEqual(creates[0])
  expect(creates[3]).toEqual(creates[0])
  expect(state.data.groups.filter((group) => group.name === '临时收藏')).toHaveLength(1)
  expect(writes).toHaveLength(1)
  expect(writes[0].groupId).toBe(99)
  expect(writes[0].entries.map((entry) => entry.text)).toEqual(['原来要保存的素材'])
  await expect(panel.getByRole('region', { name: '临时素材', exact: true })).toContainText('后来添加的素材')
})

for (const status of [400, 404]) {
  test(`a deleted destination rejected with ${status} can be reselected without losing temporary materials`, async ({ page }) => {
    const { panel, state, creates } = await openSimple(page)
    const writes: SavePayload[] = []
    await page.route('**/api/add_complex_items', async (route) => {
      const payload = route.request().postDataJSON() as SavePayload
      writes.push(payload)
      if (writes.length === 1) {
        state.data.groups = state.data.groups.filter((group) => group.id !== payload.groupId)
        return route.fulfill({ status, json: { error: '素材库不存在' } })
      }
      await route.fulfill({ json: receipt(payload, state.data) })
    })
    await addLines(panel, '不能丢失的临时素材')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    await nameNewLibrary(page)
    await choosePosition(page, '工作')
    await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
    await expect(saveDialog(page).getByRole('alert')).toContainText('素材库不存在')
    await saveDialog(page).getByRole('button', { name: '重新选择位置', exact: true }).click()
    await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('临时收藏')
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await choosePosition(page, '学习')
    await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
    await expect(saveDialog(page)).toHaveCount(0)
    expect(creates).toHaveLength(2)
    expect(creates[1]).toMatchObject({ name: '临时收藏', categoryId: 2 })
    expect(writes).toHaveLength(2)
    expect(writes[1].groupId).not.toBe(writes[0].groupId)
    expect(writes[1].entries.map((entry) => entry.text)).toEqual(['不能丢失的临时素材'])
    await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
  })
}

test('a destination removed while creating cannot silently fall back to unclassified', async ({ page }) => {
  const { panel, state } = await openSimple(page)
  const creates: Array<Record<string, unknown>> = []
  await page.route('**/api/create_group', async (route) => {
    creates.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({ status: 400, json: { error: '不应发出创建请求' } })
  })
  await addLines(panel, '保留位置的素材')
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await nameNewLibrary(page)
  await choosePosition(page, '分层大库')
  await saveDialog(page).getByRole('button', { name: '新建', exact: true }).click()
  const create = positionDialog(page)
  await create.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('不能落错位置的素材库')
  state.data.groups = state.data.groups.filter((group) => group.id !== 2 && group.parentGroupId !== 2)
  await page.evaluate(async () => {
    const events = await import('../../src/serverEvents.ts')
    events.applyServerInvalidation({ eventId: 1001, command: 'delete_group', resources: [{ name: 'materials', version: 1001 }] }, true)
  })
  await expect(create).toContainText('原保存位置已失效，请取消后重新选择')
  await expect(create.getByRole('button', { name: '创建', exact: true })).toBeDisabled()
  expect(creates).toHaveLength(0)
  await create.getByRole('button', { name: '取消', exact: true }).click()
  await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await choosePosition(page, '学习')
  await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeEnabled()
})