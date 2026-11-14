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

async function openSimple(page: Page) {
  const state = await openCategories(page, { groups: [
    { id: 1, name: '直接大库', categoryId: 1, contentMode: 'direct' },
    { id: 2, name: '分层大库', categoryId: 1, contentMode: 'modules', moduleCount: 1, availableModuleCount: 1 },
    { id: 3, name: '目标小库', categoryId: 1, parentGroupId: 2, contentMode: 'direct' },
  ] })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  await sourceDialog(page).getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = sourceDialog(page).getByRole('region', { name: '简单生成', exact: true })
  await expect(panel).toBeVisible()
  return { panel, state }
}

async function addLines(panel: Locator, text: string) {
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(text)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
}

async function expand(dialog: Locator, name: string) {
  const toggle = dialog.getByRole('button', { name: `展开 ${name}`, exact: true })
  if (await toggle.count()) await toggle.click()
}

async function choosePosition(page: Page, name: string) {
  await saveDialog(page).getByRole('tree', { name: '保存位置', exact: true }).getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) }).click()
}

function receipt(payload: SavePayload, data: unknown) {
  return {
    message: `已保存 ${payload.entries.length} 条素材`, data,
    insertedIds: payload.entries.map((_, index) => 100 + index),
    insertedValues: payload.entries.map((entry) => entry.text),
    outcomes: payload.entries.map((entry, index) => ({ clientId: entry.clientId, status: 'saved', itemId: 100 + index })),
  }
}

for (const target of [{ name: '直接大库', id: 1 }, { name: '目标小库', id: 3 }]) {
  test(`temporary materials can be permanently saved to ${target.name} without clearing the temporary pool`, async ({ page }) => {
    const { panel, state } = await openSimple(page)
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
    await expand(saveDialog(page), '工作')
    if (target.id === 3) await expand(saveDialog(page), '分层大库')
    await choosePosition(page, target.name)
    if (target.id === 1) {
      const deduplicate = saveDialog(page).getByRole('checkbox', { name: '保存时自动去重', exact: true })
      await expect(deduplicate).toBeInViewport()
      const checkbox = await deduplicate.boundingBox()
      expect(checkbox!.width).toBeGreaterThan(0)
      expect(checkbox!.width).toBeLessThanOrEqual(32)
      expect(checkbox!.height).toBeLessThanOrEqual(32)
      await expect(saveDialog(page).getByText(/^保存位置：/)).toBeInViewport()
    }
    await expect(saveDialog(page).getByRole('button', { name: '永久保存', exact: true })).toBeInViewport()
    await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
    await expect(saveDialog(page)).toHaveCount(0)
    await expect(panel).toContainText('已永久保存 3 条素材')
    await expect(panel.getByText('暂存 3 条素材', { exact: true })).toBeVisible()
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ groupId: target.id, autoDeduplicate: false })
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
      await route.fulfill({ json: receipt(payload, state.data) })
    })
    await addLines(panel, '目录中的素材')
    await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
    await expand(saveDialog(page), '工作')
    await choosePosition(page, parent.name)
    await expect(saveDialog(page).getByRole('button', { name: '永久保存', exact: true })).toBeDisabled()
    await saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true }).fill('临时收藏')
    await saveDialog(page).getByRole('button', { name: '新建素材库', exact: true }).click()
    await expect(saveDialog(page).getByRole('button', { name: '永久保存', exact: true })).toBeEnabled()
    await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
    await expect(saveDialog(page)).toHaveCount(0)
    expect(creates).toHaveLength(1)
    expect(creates[0]).toMatchObject({ name: '临时收藏', categoryId: parent.categoryId, contentMode: 'direct' })
    expect(creates[0].parentGroupId ?? null).toBe(parent.parentGroupId)
    expect(writes).toHaveLength(1)
    expect(writes[0].groupId).toBe(99)
  })
}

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
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '直接大库')
  await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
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
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '直接大库')
  await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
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
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '直接大库')
  await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
  await expect(saveDialog(page).getByRole('alert')).toContainText('保存回执暂时不可用')
  await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await sourceDialog(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(sourceDialog(page)).toHaveCount(0)

  // 外层来源弹窗卸载后，请求快照和目标路径仍属于生成工作台的待确认保存。
  await source.click()
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: '继续确认保存', exact: true }).click()
  await expect(saveDialog(page)).toContainText('正在确认上次提交的 1 条素材')
  await expect(saveDialog(page).getByText('保存位置：工作 › 直接大库', { exact: true })).toBeVisible()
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
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '直接大库')
  await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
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
  await expect(saveDialog(page).getByRole('button', { name: '永久保存', exact: true })).toBeDisabled()
  await expect(saveDialog(page)).toContainText('请选择目录、大素材库或小素材库。')
  await expand(saveDialog(page), '工作')
  await expand(saveDialog(page), '分层大库')
  await choosePosition(page, '目标小库')
  await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(writes).toHaveLength(2)
  expect(writes[0].groupId).toBe(1)
  expect(writes[1].groupId).toBe(3)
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
  await expand(saveDialog(page), '工作')
  await choosePosition(page, '直接大库')
  try {
    await saveDialog(page).getByRole('button', { name: '永久保存', exact: true }).click()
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
    await expand(saveDialog(page), '工作')
    await expand(saveDialog(page), '分层大库')
    await choosePosition(page, '目标小库')
    await expect(saveDialog(page).getByRole('button', { name: '永久保存', exact: true })).toBeEnabled()
    await expect(saveDialog(page).getByText('保存位置：工作 › 分层大库 › 目标小库', { exact: true })).toBeVisible()
    await saveDialog(page).getByRole('button', { name: '取消', exact: true }).click()
    await expect(panel).not.toContainText('已永久保存')
  } finally { releaseRefresh() }
})