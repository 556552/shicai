import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { projectMaterialGroupHierarchy } from '../../shared/materialHierarchy.mjs'

function libraryName(level: number) {
  // 不分词英文与中文交替，覆盖任意合法名称，不能依赖空格或固定层数换行。
  const text = level % 2 ? '长期资料分类创作灵感研究收藏'.repeat(8) : 'UnbrokenLibraryResearchCollection'.repeat(4)
  return `第${level}层${text}`.slice(0, 78)
}

async function fixture(page: Page, mode: 'modules' | 'mixed') {
  await page.setViewportSize({ width: 390, height: 844 })
  const groups = [
    { id: 1, name: '原有内容库', categoryId: 1, contentMode: 'direct' as const, itemCount: 1, enabledCount: 1 },
    ...Array.from({ length: 12 }, (_, index) => ({ id: index + 10, name: libraryName(index + 1), categoryId: 1,
      parentGroupId: index ? index + 9 : null, contentMode: mode, itemCount: 0, enabledCount: 0 })),
  ]
  const state = await openCategories(page, { groups: projectMaterialGroupHierarchy(groups) })
  const creations: string[] = []
  page.on('request', (request) => {
    if (/\/api\/create_(group|material_category)$/.test(new URL(request.url()).pathname)) creations.push(request.url())
  })
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') {
      state.data.activeGroupId = settings.defaultGroupId
      if (settings.defaultGroupId >= 10) state.data.items.splice(0)
    }
    await route.fulfill({ json: { message: '已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: {
    items: state.data.items, total: state.data.items.length, limit: 60, offset: 0, hasMore: false,
  } }))
  return { creations, path: groups.slice(1).map(({ name }) => name).join(' › ') }
}

async function verifyCreation(dialog: Locator, submitName: string, path: string) {
  const input = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
  const submit = dialog.getByRole('button', { name: submitName, exact: true })
  await expect(input).toBeInViewport({ ratio: 1 })
  await expect(submit).toBeInViewport({ ratio: 1 })
  const body = dialog.locator('.native-dialog-body')
  expect((await body.boundingBox())!.height).toBeGreaterThan((await input.boundingBox())!.height)
  expect(await body.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await expect(body).toContainText(path)
  const description = await dialog.evaluate((element) => (element.getAttribute('aria-describedby') ?? '').split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
  expect(description).toContain(path)
  await input.fill('深层路径下的新素材库')
  await expect(input).toHaveValue('深层路径下的新素材库')
  await expect(submit).toBeEnabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('long library paths keep temporary-save position creation usable in container mode', async ({ page }) => {
  const { creations, path } = await fixture(page, 'modules')
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await source.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = source.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('待保存的临时素材')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  const save = page.getByRole('dialog', { name: '保存临时素材到素材库', exact: true })
  for (let level = 1; level < 12; level++) await save.getByRole('button', { name: `展开 ${libraryName(level)}`, exact: true }).click()
  await save.getByRole('treeitem').filter({ has: page.getByText(libraryName(12), { exact: true }) }).click()
  await save.getByRole('button', { name: '新建', exact: true }).click()
  await verifyCreation(page.getByRole('dialog', { name: '新建保存位置', exact: true }), '创建', path)
  await expect(save).toBeVisible()
  expect(creations).toEqual([])
})

test('long library paths keep child-library creation usable in mixed mode', async ({ page }) => {
  const { creations, path } = await fixture(page, 'mixed')
  await page.locator('[data-material-group-id="10"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  for (let level = 2; level <= 12; level++) await content.getByRole('button', { name: `打开素材库 ${libraryName(level)}`, exact: true }).click()
  await content.getByRole('button', { name: '新建子素材库', exact: true }).click()
  await verifyCreation(page.getByRole('dialog', { name: '创建素材库', exact: true }), '创建并打开', path)
  await expect(content).toBeVisible()
  expect(creations).toEqual([])
})