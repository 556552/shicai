import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const card = (page: Page, id: number) => page.locator(`.material-library-card[data-material-group-id="${id}"]`)
const names = (page: Page) => page.locator('.material-library-card .material-library-card-title-line > strong')
const sorter = (page: Page) => page.getByRole('combobox', { name: '素材库排序', exact: true })
const groups = [
  { id: 1, name: '素材10', categoryId: 1, itemCount: 8, sizeBytes: 2048, createdAt: '2026-11-01 09:00:00', updatedAt: '2026-11-01 09:00:00', lastUpdatedAt: '2026-11-04 12:00:00' },
  { id: 2, name: '素材2', categoryId: 1, itemCount: 2, sizeBytes: 10240, createdAt: '2026-11-03 09:00:00', updatedAt: '2026-11-02 09:00:00' },
  { id: 3, name: '素材1', categoryId: 1, itemCount: 10, sizeBytes: 512, createdAt: '2026-11-02 09:00:00', updatedAt: '2026-11-03 09:00:00' },
  { id: 4, name: '置顶库', categoryId: 2, itemCount: 0, sizeBytes: 0, createdAt: '2026-10-01 09:00:00', updatedAt: '2026-10-01 09:00:00' },
]

test.use({ viewport: { width: 1600, height: 1000 } })

test('library sorts use natural names, full timestamps and numeric sizes while keeping pins first', async ({ page }) => {
  const state = await openCategories(page, { groups, settings: { pinnedMaterialGroupIds: [4] } })
  const cases: Array<[string, string[]]> = [
    ['name-asc', ['素材1', '素材2', '素材10']],
    ['name-desc', ['素材10', '素材2', '素材1']],
    ['created-asc', ['素材10', '素材1', '素材2']],
    ['created-desc', ['素材2', '素材1', '素材10']],
    ['updated-desc', ['素材10', '素材1', '素材2']],
    ['updated-asc', ['素材2', '素材1', '素材10']],
    ['size-desc', ['素材2', '素材10', '素材1']],
    ['size-asc', ['素材1', '素材10', '素材2']],
    ['count-desc', ['素材1', '素材10', '素材2']],
    ['count-asc', ['素材2', '素材10', '素材1']],
  ]
  for (const [value, expected] of cases) {
    await sorter(page).selectOption(value)
    await expect(names(page)).toHaveText(['置顶库', ...expected])
  }
  await expect(page.getByRole('button', { name: /^拖动排序 素材库/ })).toHaveCount(0)
  // 切回手动排序须完整恢复原顺序，展示排序不能改写共享顺序设置。
  await sorter(page).selectOption('manual')
  await expect(names(page)).toHaveText(['置顶库', '素材10', '素材2', '素材1'])
  await expect(card(page, 1).getByRole('button', { name: '拖动排序 素材库 素材10', exact: true })).toBeVisible()
  expect(state.settingsWrites).toHaveLength(0)
})

test('material count sorting includes child library totals in both the cards and outline', async ({ page }) => {
  await openCategories(page, { groups: [
    { id: 1, name: '直接存放素材的库', categoryId: 1, itemCount: 4, enabledCount: 4 },
    { id: 10, name: '包含较多素材的父库', categoryId: 1, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 20, aggregateEnabledCount: 1 },
    { id: 11, name: '较多素材的子库', categoryId: 1, parentGroupId: 10, itemCount: 20, enabledCount: 1 },
    { id: 20, name: '包含较少素材的父库', categoryId: 1, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 },
    { id: 21, name: '较少素材的子库', categoryId: 1, parentGroupId: 20, itemCount: 2, enabledCount: 2 },
  ] })
  const outline = page.locator('.material-category-outline .category-outline-tree')
  await outline.locator('[data-category-key="category:1"]').press('ArrowRight')
  const outlineNames = outline.locator('[data-category-key^="library:"] .category-outline-label')
  const descending = ['包含较多素材的父库', '直接存放素材的库', '包含较少素材的父库']
  await sorter(page).selectOption('count-desc')
  await expect(names(page)).toHaveText(descending)
  await expect(outlineNames).toHaveText(descending)
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await sorter(page).selectOption('count-asc')
  const ascending = [...descending].reverse()
  await expect(names(page)).toHaveText(ascending)
  await expect(outlineNames).toHaveText(ascending)
})

test('list view shows metadata, remembers the chosen view and sort, and still opens a library', async ({ page }) => {
  await openCategories(page, { groups })
  if (process.env.LIBRARY_VIEW_ARTIFACTS) await page.locator('.material-library-catalog').screenshot({ path: `${process.env.LIBRARY_VIEW_ARTIFACTS}/library-grid-desktop.png` })
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await sorter(page).selectOption('size-desc')
  await expect(page.locator('.material-library-grid')).toHaveAttribute('data-view', 'list')
  const metadata = card(page, 1).locator('.material-library-row-metadata')
  await expect(metadata).toBeVisible()
  await expect(metadata).toContainText('2026-11-01')
  await expect(metadata).toContainText('2026-11-04')
  await expect(metadata).toContainText('KB')
  await page.reload()
  await expect(page.getByRole('radio', { name: '列表', exact: true })).toBeChecked()
  await expect(sorter(page)).toHaveValue('size-desc')
  await expect(names(page)).toHaveText(['素材2', '素材10', '素材1', '置顶库'])
  if (process.env.LIBRARY_VIEW_ARTIFACTS) await page.locator('.material-library-catalog').screenshot({ path: `${process.env.LIBRARY_VIEW_ARTIFACTS}/library-list-desktop.png` })
  await card(page, 1).locator('.material-library-card-main').click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
})

test('list organizing preserves selection when sort or view changes', async ({ page }) => {
  await openCategories(page, { groups })
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  await card(page, 2).locator('.material-library-card-main').click()
  await expect(card(page, 2).locator('.material-library-card-main')).toHaveAttribute('aria-pressed', 'true')
  await sorter(page).selectOption('name-asc')
  await expect(page.getByRole('group', { name: '批量整理素材库', exact: true })).toContainText('已选 1 个')
  await expect(card(page, 2).locator('.material-library-card-main')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('radio', { name: '卡片', exact: true }).click()
  await expect(page.locator('.material-library-grid')).toHaveAttribute('data-view', 'grid')
  await expect(card(page, 2).locator('.material-library-card-main')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '退出整理', exact: true }).click()
  await expect(page.getByRole('group', { name: '批量整理素材库', exact: true })).toHaveCount(0)
})

test('library search filters the complete current scope in both views and limits batch selection', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await openCategories(page, { groups: [
    ...Array.from({ length: 80 }, (_, index) => ({ id: index + 1, name: `工作库 ${index + 1}`, categoryId: 1 })),
    { id: 81, name: '直属命中库', categoryId: 1, description: '阶段归档' },
    { id: 82, name: '子分类命中库', categoryId: 11, description: '阶段归档' },
    { id: 83, name: '其他分类命中库', categoryId: 2, description: '阶段归档' },
  ] })
  await page.locator('.material-category-outline .category-outline-label').filter({ hasText: /^工作$/ }).filter({ visible: true }).click()
  await expect(names(page)).toHaveCount(80)
  const search = page.getByRole('searchbox', { name: '查找素材库', exact: true })
  await search.fill(' 阶段归档 ')
  await expect(names(page)).toHaveText(['直属命中库', '子分类命中库'])
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await expect(names(page)).toHaveText(['直属命中库', '子分类命中库'])
  await page.getByRole('button', { name: '包含子分类', exact: true }).click()
  await expect(names(page)).toHaveText(['直属命中库'])
  await page.getByRole('button', { name: '仅当前分类', exact: true }).click()
  await expect(names(page)).toHaveText(['直属命中库', '子分类命中库'])

  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  const batch = page.getByRole('group', { name: '批量整理素材库', exact: true })
  await batch.getByRole('button', { name: '全选当前', exact: true }).click()
  await expect(batch).toContainText('已选 2 个')
  await search.fill('没有结果的关键词')
  await expect(batch).toContainText('已选 0 个')
  await expect(page.getByText('没有匹配的素材库', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '清除搜索', exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(names(page)).toHaveCount(80)
  await expect(page.getByRole('radio', { name: '列表', exact: true })).toBeChecked()
})

test('list layout remains usable on a narrow screen with long names', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openCategories(page, { groups: [{ ...groups[0], name: '一个很长的素材库名称用于检查移动端横条显示是否发生横向溢出', description: '说明也需要保持在可用宽度内' }] })
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await expect(card(page, 1).locator('.material-library-card-main')).toBeVisible()
  await expect(card(page, 1).locator('.material-library-row-metadata')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  expect(await card(page, 1).evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.LIBRARY_VIEW_ARTIFACTS) await page.screenshot({ path: `${process.env.LIBRARY_VIEW_ARTIFACTS}/library-list-mobile.png` })
  await page.getByRole('radio', { name: '卡片', exact: true }).click()
  await expect(page.locator('.material-library-grid')).toHaveAttribute('data-view', 'grid')
})

test('desktop list column headings toggle sorting in both directions', async ({ page }) => {
  await openCategories(page, { groups, settings: { pinnedMaterialGroupIds: [4] } })
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  const heading = page.getByRole('button', { name: '按名称排序', exact: true })
  await heading.click()
  await expect(sorter(page)).toHaveValue('name-asc')
  await expect(heading).toHaveAttribute('aria-pressed', 'true')
  await expect(names(page)).toHaveText(['置顶库', '素材1', '素材2', '素材10'])
  await heading.click()
  await expect(sorter(page)).toHaveValue('name-desc')
  await expect(names(page)).toHaveText(['置顶库', '素材10', '素材2', '素材1'])
})

test('sorting precedes library pagination and category scope changes preserve view preferences', async ({ page }) => {
  // 素材库每页为80个；让最大的库排在原数组尾部，覆盖先分页再排序的错误实现。
  const manyGroups = Array.from({ length: 85 }, (_, index) => ({
    id: index + 1,
    name: `素材${index + 1}`,
    categoryId: index === 83 ? 2 : index === 84 || index % 2 === 1 ? 11 : 1,
    sizeBytes: index === 84 ? 1_000_000 : index + 1,
  }))
  await openCategories(page, { groups: manyGroups })
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await sorter(page).selectOption('size-desc')
  await expect(names(page)).toHaveCount(80)
  await expect(names(page).first()).toHaveText('素材85')
  await page.getByRole('button', { name: '继续显示 5 个素材库', exact: true }).click()
  await expect(names(page)).toHaveCount(85)
  await sorter(page).selectOption('name-asc')
  await expect(names(page)).toHaveCount(80)
  await expect(names(page).first()).toHaveText('素材1')
  await sorter(page).selectOption('size-desc')
  await expect(names(page)).toHaveCount(80)
  await sorter(page).selectOption('name-asc')
  await page.locator('.material-category-outline .category-outline-tree [data-category-key="category:1"] .category-outline-label').click()
  await expect(names(page)).toHaveCount(80)
  await page.getByRole('button', { name: '继续显示 4 个素材库', exact: true }).click()
  await expect(names(page)).toHaveCount(84)
  await page.getByRole('button', { name: '包含子分类', exact: true }).click()
  await expect(names(page)).toHaveCount(42)
  await page.getByRole('button', { name: '仅当前分类', exact: true }).click()
  await page.locator('.material-category-outline .category-outline-tree [data-category-key="category:2"] .category-outline-label').click()
  await expect(names(page)).toHaveText(['素材84'])
  await expect(page.locator('.material-library-grid')).toHaveAttribute('data-view', 'list')
  await expect(sorter(page)).toHaveValue('name-asc')
})