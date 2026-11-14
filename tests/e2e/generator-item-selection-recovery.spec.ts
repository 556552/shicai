import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'

const item = (id: number, groupId: number, value: string) => ({ id, groupId, value, itemType: 'text', enabled: true, weight: 1,
  revision: 1, title: null, tags: [], assetCount: 0, createdAt: '2026-11-04 10:00:00', updatedAt: '2026-11-04 10:00:00' })
const picker = (page: Page) => page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
async function openPicker(page: Page) {
  await page.locator('[data-workspace-module="generator"], .mobile-nav [data-mobile-tab-value="generator"]').filter({ visible: true }).first().click()
  await dismissGenerationNavigationScope(page)
  await page.getByRole('button', { name: '素材范围：全部可用素材', exact: true }).click()
  await expect(picker(page)).toBeVisible()
}

const options = { groups: [{ id: 1, name: '第一页素材库', categoryId: 1, itemCount: 3, enabledCount: 3 }],
  settings: { generationSourceScope: { kind: 'category', categoryId: 1 } } }

test('append failure retries its cursor and a failed save retries only the selected scope', async ({ page }) => {
  const state = await openCategories(page, options)
  const reads: Array<{ offset?: number; cursor?: string }> = []
  let failAppend = true
  await page.route('**/api/load_material_page', async (route) => {
    const query = route.request().postDataJSON() as { offset?: number; cursor?: string }
    reads.push(query)
    if (query.offset && failAppend) return route.fulfill({ status: 409, json: { error: '追加候选暂时不可用' } })
    await route.fulfill({ json: { items: query.offset ? [item(103, 1, '追加页候选')] : [item(101, 1, '第一页候选'), item(102, 1, '保留候选')],
      total: 3, limit: 2, offset: query.offset ?? 0, hasMore: !query.offset, nextCursor: query.offset ? null : 'candidate-page-two' } })
  })
  await openPicker(page)
  const dialog = picker(page)
  await dialog.getByRole('checkbox', { name: /第一页候选/ }).check()
  await dialog.getByRole('button', { name: /继续加载候选/ }).click()
  await expect(dialog.getByRole('alert')).toContainText('追加候选暂时不可用')
  await expect(dialog.getByRole('checkbox', { name: /第一页候选/ })).toBeChecked()
  failAppend = false
  await dialog.getByRole('button', { name: '重试读取', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: /追加页候选/ })).toBeVisible()
  expect(reads.map((query) => query.offset ?? 0)).toEqual([0, 2, 2])
  expect(reads.slice(1).map((query) => query.cursor)).toEqual(['candidate-page-two', 'candidate-page-two'])
  let failSave = true
  let saveAttempts = 0
  await page.route('**/api/save_app_settings', async (route) => {
    const payload = route.request().postDataJSON() as { settings?: { generationSourceScope?: { itemSelection?: { mode: string } } } }
    if (payload.settings?.generationSourceScope?.itemSelection?.mode === 'selected') {
      saveAttempts++
      if (failSave) return route.fulfill({ status: 409, json: { error: '范围暂时无法保存' } })
    }
    await route.fallback()
  })
  await dialog.getByRole('button', { name: '应用素材范围', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '重试保存', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '重试读取', exact: true })).toHaveCount(0)
  failSave = false
  await dialog.getByRole('button', { name: '重试保存', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(reads).toHaveLength(3)
  expect(saveAttempts).toBe(2)
  expect(state.settingsWrites.at(-1)?.generationSourceScope).toMatchObject({ itemSelection: { mode: 'selected', itemIds: [101] } })
})

test('initial page failure retries the first page without changing an explicit selection', async ({ page }) => {
  await openCategories(page, { ...options, settings: { generationSourceScope: { kind: 'category', categoryId: 1, itemSelection: { mode: 'selected', itemIds: [101] } } } })
  let failRead = true
  const offsets: number[] = []
  await page.route('**/api/load_material_page', async (route) => {
    const query = route.request().postDataJSON() as { offset?: number }
    offsets.push(query.offset ?? 0)
    if (failRead) return route.fulfill({ status: 409, json: { error: '初次候选读取失败' } })
    await route.fulfill({ json: { items: [item(101, 1, '初始已选候选')], total: 1, limit: 200, offset: 0, hasMore: false } })
  })
  await page.locator('[data-workspace-module="generator"], .mobile-nav [data-mobile-tab-value="generator"]').filter({ visible: true }).first().click()
  await dismissGenerationNavigationScope(page)
  await page.getByRole('button', { name: '仅指定 1 条素材', exact: true }).click()
  const dialog = picker(page)
  await expect(dialog.getByRole('alert')).toContainText('初次候选读取失败')
  failRead = false
  await dialog.getByRole('button', { name: '重试读取', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: /初始已选候选/ })).toBeChecked()
  expect(offsets).toEqual([0, 0])
  await expect(dialog.getByRole('button', { name: '仅指定素材', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('live catalog changes hide the old page immediately and keep selected material IDs', async ({ page }) => {
  const state = await openCategories(page, { ...options, groups: [...options.groups, { id: 2, name: '后续有效库', categoryId: 1, itemCount: 1, enabledCount: 1 }] })
  let releaseSecond = () => {}
  const secondPage = new Promise<void>((resolve) => { releaseSecond = resolve })
  const reads: number[] = []
  await page.route('**/api/load_material_page', async (route) => {
    const query = route.request().postDataJSON() as { groupId: number }
    reads.push(query.groupId)
    if (query.groupId === 2) await secondPage
    await route.fulfill({ json: { items: [item(query.groupId === 1 ? 101 : 201, query.groupId, query.groupId === 1 ? '旧库候选' : '新库候选')], total: 1, limit: 200, offset: 0, hasMore: false } })
  })
  await openPicker(page)
  const dialog = picker(page)
  await dialog.getByRole('checkbox', { name: /旧库候选/ }).check()
  state.data.groups = state.data.groups.filter((group) => group.id === 2)
  state.data.activeGroupId = 2
  await page.evaluate(async () => {
    const events = await import('../../src/serverEvents.ts')
    events.applyServerInvalidation({ eventId: 1001, command: 'archive_group', resources: [{ name: 'materials', version: 1001 }] }, true)
  })
  await expect(dialog.getByRole('combobox', { name: '浏览候选素材库', exact: true })).toHaveValue('2')
  await expect(dialog.getByLabel('可选素材', { exact: true }).getByRole('checkbox')).toHaveCount(0)
  await expect(dialog.getByRole('status').filter({ hasText: '正在读取候选素材' })).toBeVisible()
  await dialog.getByRole('button', { name: '查看已选 1 条', exact: true }).click()
  await expect(dialog.getByLabel('已选素材', { exact: true }).getByRole('checkbox', { name: /旧库候选/ })).toBeChecked()
  await dialog.getByRole('button', { name: '返回候选', exact: true }).click()
  releaseSecond()
  await expect(dialog.getByRole('checkbox', { name: /新库候选/ })).toBeVisible()
  state.data.groups = []
  await page.evaluate(async () => {
    const events = await import('../../src/serverEvents.ts')
    events.applyServerInvalidation({ eventId: 1002, command: 'archive_group', resources: [{ name: 'materials', version: 1002 }] }, true)
  })
  await expect(dialog.getByRole('combobox', { name: '浏览候选素材库', exact: true }).locator('option')).toHaveCount(0)
  await expect(dialog.getByLabel('可选素材', { exact: true }).getByRole('checkbox')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '仅指定素材', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(reads).toEqual([1, 2])
})