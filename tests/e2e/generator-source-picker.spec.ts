import { expect, test, type Locator, type Page } from '@playwright/test'
import type { SmartView, SmartViewDraft } from '../../src/modules/smartViews'
import { openCategories } from './material-category-fixture'

const groups = Array.from({ length: 96 }, (_, index) => ({
  id: index + 1, name: `资料库 ${index + 1}`, categoryId: index % 2 === 0 ? 11 : 2,
  itemCount: index === 2 ? 0 : 1, enabledCount: index === 2 ? 0 : 1,
}))

test('smart collection scope can create the first collection and apply it without changing tabs implicitly', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await openCategories(page)
  const collections: SmartView[] = []
  await page.route('**/api/list_smart_views', (route) => route.fulfill({ json: collections }))
  await page.route('**/api/save_smart_view', (route) => {
    const draft = route.request().postDataJSON() as SmartViewDraft
    const timestamp = '2026-11-04 10:00:00'
    const saved = { ...draft, id: 31, itemCount: 1, createdAt: timestamp, updatedAt: timestamp }
    collections.push(saved)
    return route.fulfill({ json: saved })
  })
  const item = { ...state.data.items[0], value: '来自智能集合的内容' }
  await page.route('**/api/generate_random_selection', (route) => route.fulfill({ json: {
    selections: [{ id: item.id, groupId: item.groupId, uniqueKey: `item:${item.id}`, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }],
    meta: { generatedAt: '2026-11-04T10:00:00Z', engine: 'server', candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1 },
  } }))
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 1 } }))
  // 冷启动由范围测试的公共夹具负责，重载后应用收到本用例的真实空集合响应。
  const listed = page.waitForResponse('**/api/list_smart_views')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await listed
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const mode = dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true })
  const smart = mode.getByRole('radio', { name: '智能集合', exact: true })
  const apply = dialog.getByRole('button', { name: '应用范围', exact: true })
  await expect(libraryTab(dialog)).toBeChecked()
  await smart.click()
  await expect(smart).toBeChecked()
  await expect(apply).toBeDisabled()
  await dialog.getByRole('button', { name: '创建第一个集合', exact: true }).click()
  await dialog.getByRole('textbox', { name: '智能集合名称', exact: true }).fill('最近加入的复习素材')
  await dialog.getByRole('button', { name: '保存集合', exact: true }).click()
  const saved = dialog.getByRole('radiogroup', { name: '智能集合', exact: true }).getByRole('radio', { name: /最近加入的复习素材/ })
  await expect(saved).toBeChecked()
  await mode.getByRole('radio', { name: '素材库', exact: true }).click()
  await smart.click()
  await expect(saved).toBeChecked()
  await expect(apply).toBeEnabled()
  expect(state.settingsWrites.filter((settings) => Object.hasOwn(settings, 'generationSourceScope'))).toHaveLength(0)
  await apply.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('最近加入的复习素材')
  expect(state.settingsWrites.at(-1)).toMatchObject({ generationSourceScope: { kind: 'smartView', smartViewId: 31 } })
  const generation = page.waitForRequest('**/api/generate_random_selection')
  await page.getByTestId('generation-submit').click()
  expect((await generation).postDataJSON()).toMatchObject({ source: { kind: 'smartView', smartViewId: 31 } })
  await expect(page.getByTestId('generation-results')).toContainText(item.value)
})

function libraryTab(dialog: Locator) {
  return dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true }).getByRole('radio', { name: '素材库', exact: true })
}

async function openPicker(page: Page, mobile = false, advanced = false) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
  // 当前库排到手动顺序末尾，避免首行天然在屏内掩盖打开时的定位问题。
  const state = await openCategories(page, { groups, settings: {
    pinnedMaterialGroupIds: [4, 2], materialGroupOrderIds: [...groups.slice(1).map(group => group.id), 1],
    generationSourceScope: { kind: 'group', categoryId: 11, groupId: 1 },
  } })
  await (mobile ? page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }) : page.locator('.module-nav-generator')).click()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(libraryTab(dialog)).toBeChecked()
  if (advanced) await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  const search = dialog.getByRole('searchbox', { name: '查找生成范围', exact: true })
  if (advanced) await search.fill('资料库')
  const rows = dialog.locator('.generator-source-group')
  const row = (id: number) => rows.filter({ has: page.getByText(`资料库 ${id}`, { exact: true }) })
  const footer = dialog.locator('footer')
  const apply = footer.getByRole('button', { name: /^应用范围/ })
  const cancel = footer.getByRole('button', { name: '取消', exact: true })
  return { apply, cancel, dialog, footer, row, rows, search, state, trigger }
}

test('a saved smart collection still opens the library tab by default', async ({ page }) => {
  await openCategories(page, { settings: { generationSourceScope: { kind: 'smartView', smartViewId: 31 } } })
  const collection = {
    id: 31, name: '复习集合', description: '', rule: { version: 1, match: 'all', groupIds: [1], conditions: [] },
    itemCount: 1, createdAt: '2026-11-05 10:00:00', updatedAt: '2026-11-05 10:00:00',
  }
  await page.route('**/api/list_smart_views', (route) => route.fulfill({ json: [collection] }))
  const listed = page.waitForResponse('**/api/list_smart_views')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await listed
  // 同一定位器等待实际可见的入口，避免重载时把尚未出现的桌面导航误判成手机。
  await page.locator('[data-workspace-module="generator"], .mobile-nav [data-mobile-tab-value="generator"]').filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(libraryTab(dialog)).toBeChecked()
  const smartTab = dialog.getByRole('radio', { name: '智能集合', exact: true })
  await smartTab.click()
  await expect(dialog.getByRole('radio', { name: /复习集合/ })).toBeChecked()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  await expect(trigger).toContainText('复习集合')
  await trigger.click()
  await expect(libraryTab(dialog)).toBeChecked()
})

async function expectReachable(...controls: Locator[]) {
  for (const control of controls) await expect(control).toBeInViewport({ ratio: 0.99 })
}

test('the category directory keeps long names and selection controls readable at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  const categoryName = '项目资料整理与归档验收'.repeat(6)
  const libraryName = 'ReleaseDocumentationAndAcceptanceChecklist'.repeat(2)
  const moduleName = '按来源整理长期保存的项目资料'.repeat(5)
  await openCategories(page, { categoryNames: { 11: categoryName }, groups: [
    { id: 1, name: '初始素材库', categoryId: 1 },
    { id: 10, name: libraryName, categoryId: 11, contentMode: 'modules' },
    { id: 12, name: moduleName, categoryId: 11, parentGroupId: 10 },
  ] })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const tree = dialog.getByRole('tree', { name: '生成范围目录', exact: true })
  const row = (name: string) => tree.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })
  await expect(row('工作')).toHaveAttribute('aria-expanded', 'true')
  await row(categoryName).getByText(categoryName, { exact: true }).click()
  await expect(row(categoryName)).toHaveAttribute('aria-selected', 'true')
  await expect(row(libraryName)).toHaveAttribute('aria-level', '3')
  await row(libraryName).getByRole('button', { name: `展开 ${libraryName}`, exact: true }).click()
  await expect(row(moduleName)).toHaveAttribute('aria-level', '4')
  await expect(row(categoryName)).toHaveAttribute('aria-selected', 'true')
  for (const name of [categoryName, libraryName, moduleName]) {
    const label = row(name).locator('.category-outline-label')
    expect(await label.evaluate((node) => ({
      wraps: node.clientHeight > parseFloat(getComputedStyle(node).lineHeight),
      fits: node.scrollWidth <= node.clientWidth + 1,
    }))).toEqual({ wraps: true, fits: true })
  }
  const summary = dialog.locator('.generator-source-summary strong')
  await expect(summary).toHaveText(`${categoryName} · 大类`)
  await expect(summary).toHaveAttribute('title', `${categoryName} · 大类`)
  await expect(dialog.locator('[data-generation-node-level="library"]')).toHaveCount(1)
  await expectReachable(dialog.getByRole('button', { name: '取消', exact: true }), dialog.getByRole('button', { name: '应用范围', exact: true }))
})

for (const mobile of [false, true]) {
  test(`generation navigation opens the library tab and allows a fresh choice after cancel at ${mobile ? 390 : 1366}px`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
    const state = await openCategories(page, { groups: [
      { id: 1, name: '初始素材库', categoryId: 1 },
      { id: 2, name: '学习素材库', categoryId: 2 },
    ], settings: { generationSourceScope: { kind: 'group', categoryId: 1, groupId: 1 } } })
    let generationRequests = 0
    page.on('request', (request) => {
      if (/\/api\/generate_(?:material_node|random)_selection$/.test(new URL(request.url()).pathname)) generationRequests += 1
    })
    const navigation = page.locator(mobile ? '.mobile-nav [data-mobile-tab-value="generator"]' : '[data-workspace-module="generator"]')
    const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    const modes = dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true })
    const learning = dialog.getByRole('treeitem', { name: /学习/ }).getByText('学习', { exact: true })
    const summary = dialog.locator('.generator-source-summary strong')
    const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })

    await navigation.click()
    await expect(dialog).toHaveCount(1)
    await expect(libraryTab(dialog)).toBeChecked()
    await expect(modes.getByRole('radio')).toHaveCount(3)
    await expect(modes.getByRole('radio', { name: '分类', exact: true })).toHaveCount(0)
    await learning.click()
    await expect(summary).toContainText('学习')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(navigation).toHaveAttribute('aria-current', 'page')
    await expect(trigger).toContainText('初始素材库')
    expect(state.settingsWrites.filter((settings) => Object.hasOwn(settings, 'generationSourceScope'))).toHaveLength(0)
    expect(generationRequests).toBe(0)

    await navigation.click()
    await expect(dialog).toHaveCount(1)
    await expect(libraryTab(dialog)).toBeChecked()
    await expect(summary).toContainText('初始素材库')
    await learning.click()
    await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('region', { name: '分类逐层生成', exact: true })).toBeVisible()
    await expect(trigger).toContainText('学习')
    expect(generationRequests).toBe(0)
  })

  test(`long source lists reveal the selection and keep search, cancel and apply reachable at ${mobile ? 390 : 1366}px`, async ({ page }) => {
    const { apply, cancel, dialog, footer, row, rows, search, state, trigger } = await openPicker(page, mobile, true)
    await dialog.getByRole('radio', { name: '列表', exact: true }).click()
    const learningCategory = dialog.getByRole('treeitem', { name: /学习/ })
    await learningCategory.scrollIntoViewIfNeeded()
    await expect(learningCategory).toBeInViewport()
    const hideEmpty = dialog.getByRole('checkbox', { name: '隐藏空库', exact: true })
    await expect(hideEmpty).toBeChecked()
    await expect(rows).toHaveCount(groups.length - 1)
    await expect(row(1)).toHaveAttribute('aria-checked', 'true')
    await expect(row(1)).toBeInViewport({ ratio: 0.9 })
    await expect(footer).toContainText('资料库 1')
    await expect(row(1)).toContainText('项目甲')
    // 选择态由卡片边框与 aria-checked 表达，不依赖已移除的装饰图标。
    await expect(row(1).locator('..')).toHaveClass(/selected/)
    // 长列表的库名、路径和统计不能压到下一行（桌面与窄屏都检查实际排版）。
    const gap = await rows.evaluateAll(elements => {
      const firstBottom = Math.max(...Array.from(elements[0].querySelectorAll('strong, small'), label => label.getBoundingClientRect().bottom))
      return elements[1].querySelector('strong')!.getBoundingClientRect().top - firstBottom
    })
    expect(gap).toBeGreaterThanOrEqual(-1)
    await expectReachable(search, cancel, apply)
    if (process.env.SOURCE_PICKER_ARTIFACTS) await dialog.screenshot({ path: `${process.env.SOURCE_PICKER_ARTIFACTS}/generator-source-${mobile ? 'mobile' : 'desktop'}.png` })
    const initial = await Promise.all([search.boundingBox(), footer.boundingBox()])
    await rows.first().scrollIntoViewIfNeeded()
    await expectReachable(search, cancel, apply)
    const afterScroll = await Promise.all([search.boundingBox(), footer.boundingBox()])
    afterScroll.forEach((bounds, i) => expect(Math.abs(bounds!.y - initial[i]!.y)).toBeLessThanOrEqual(1))
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)

    await row(4).click()
    await expect(row(4)).toHaveAttribute('aria-checked', 'true')
    await expect(footer).toContainText('资料库 4')
    await hideEmpty.uncheck()
    await expect(row(3)).toBeDisabled()
    await cancel.click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toContainText('资料库 1')
    expect(state.settingsWrites.filter(write => write.generationSourceScope)).toHaveLength(0)
    await trigger.click()
    await expect(libraryTab(dialog)).toBeChecked()
    await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
    await search.fill('资料库')
    await dialog.getByRole('radio', { name: '列表', exact: true }).click()
    await expect(row(1)).toHaveAttribute('aria-checked', 'true')
    await expect(hideEmpty).toBeChecked()
    await expect(row(3)).toHaveCount(0)
    await row(4).click()
    await apply.click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toContainText('资料库 4')
    await expect.poll(() => state.settingsWrites.at(-1)?.generationSourceScope).toMatchObject({ kind: 'group', groupId: 4 })
    await trigger.click()
    await expect(libraryTab(dialog)).toBeChecked()
    await expect(row(4)).toHaveAttribute('aria-checked', 'true')
    const catalog = dialog.locator('.generator-source-groups')
    await catalog.evaluate((list) => { list.scrollTop = list.scrollHeight })
    await expect.poll(() => catalog.evaluate((list) => list.scrollTop)).toBeGreaterThan(0)
    await learningCategory.click()
    await expect(learningCategory).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => catalog.evaluate((list) => list.scrollTop)).toBe(0)
    await expect(row(4)).toHaveAttribute('aria-checked', 'false')
    await expect(footer).toContainText('学习')
  })
}

test('a category selected in the library tab applies even when its libraries are empty', async ({ page }) => {
  await openCategories(page, { categoryNames: { 2: '222' }, groups: [
    { id: 1, name: '111', categoryId: null },
    { id: 2, name: '555', categoryId: 2, itemCount: 0, enabledCount: 0 },
  ], settings: { generationSourceScope: { kind: 'group', categoryId: null, groupId: 1 } } })
  await page.locator('[data-workspace-module="generator"], .mobile-nav [data-mobile-tab-value="generator"]').filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(libraryTab(dialog)).toBeChecked()
  const summary = dialog.locator('.generator-source-summary')
  const category = dialog.getByRole('treeitem', { name: /222/ })
  await expect(category).toHaveAttribute('aria-expanded', 'true')
  await expect(summary).toContainText('111')
  await category.getByText('222', { exact: true }).click()
  await expect(libraryTab(dialog)).toBeChecked()
  await expect(dialog.locator('.generator-source-group').filter({ has: page.getByText('555', { exact: true }) })).toBeVisible()
  await expect(summary.locator('strong')).toHaveText('222 · 大类')
  await expect(dialog.locator('[data-generation-node-level="library"]')).toHaveCount(1)
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: '分类逐层生成', exact: true })).toBeVisible()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  await expect(trigger).toContainText('222')
  await trigger.click()
  await expect(libraryTab(dialog)).toBeChecked()
  await expect(category).toHaveAttribute('aria-selected', 'true')
  await expect(summary.locator('strong')).toHaveText('222 · 大类')
})

test('library cards fill the available columns without scrolling an already visible selection', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 })
  await openCategories(page, { groups: [
    { id: 1, name: '独立库', categoryId: 1 },
    { id: 2, name: '父库', categoryId: 1, contentMode: 'modules', availableModuleCount: 2, aggregateEnabledCount: 2 },
    { id: 3, name: '子库一', categoryId: 1, parentGroupId: 2 },
    { id: 4, name: '子库二', categoryId: 1, parentGroupId: 2 },
    ...Array.from({ length: 20 }, (_, i) => ({ id: i + 5, name: `其他库 ${i + 5}`, categoryId: 1 })),
  ], settings: { generationSourceScope: { kind: 'group', categoryId: 1, groupId: 5 } } })
  await page.locator('[data-workspace-module="generator"], .mobile-nav [data-mobile-tab-value="generator"]').filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const grid = dialog.locator('.generator-source-groups')
  const cards = grid.locator('.material-library-card')
  await expect(cards).toHaveCount(24)
  // 等待打开弹窗时的选中定位，再读取第一排和下排的实际排版。
  const layout = await grid.evaluate(async (node) => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    return { scrollTop: node.scrollTop, overflows: node.scrollHeight > node.clientHeight }
  })
  expect(layout).toEqual({ scrollTop: 0, overflows: true })
  // 列数由实际可用宽度决定；每个层级应填满自己的第一排，不跨层强排固定三列。
  const columns = await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length)
  expect(columns).toBeGreaterThanOrEqual(2)
  const libraries = grid.locator('[data-generation-node-level="library"]')
  const firstRow = await Promise.all(Array.from({ length: columns }, (_, index) => libraries.nth(index).boundingBox()))
  expect(firstRow[0]!.height).toBeLessThan(80)
  for (let index = 1; index < columns; index++) {
    expect(firstRow[index]!.y).toBeCloseTo(firstRow[0]!.y)
    expect(firstRow[index]!.x).toBeGreaterThan(firstRow[index - 1]!.x)
  }
  expect((await libraries.nth(columns).boundingBox())!.y).toBeGreaterThan(firstRow[0]!.y)
  await expect(cards.first()).toBeInViewport({ ratio: 0.99 })

  await page.setViewportSize({ width: 390, height: 700 })
  await expect.poll(() => grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(1)
  await expect(dialog.getByRole('button', { name: '应用范围', exact: true })).toBeInViewport()
})

test('library sources display modules under their parent and keep filtered modules selectable', async ({ page }) => {
  const state = await openCategories(page, { groups: [
    { id: 3, name: '普通模块', categoryId: 1, parentGroupId: 2 },
    { id: 1, name: '独立素材库', categoryId: 1 },
    { id: 2, name: '父素材库', categoryId: 1, contentMode: 'modules', availableModuleCount: 2, aggregateEnabledCount: 2 },
    { id: 4, name: '置顶模块', categoryId: 1, parentGroupId: 2 },
    { id: 5, name: '学习空库', categoryId: 2, itemCount: 0, enabledCount: 0 },
  ], settings: { pinnedMaterialGroupIds: [4], materialGroupOrderIds: [3, 1, 2, 4] } })
  await page.locator('[data-workspace-module="generator"], .mobile-nav [data-mobile-tab-value="generator"]').filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(libraryTab(dialog)).toBeChecked()
  const rows = dialog.locator('.generator-source-group')
  const catalog = dialog.locator('.material-library-grid')
  await expect(catalog).toHaveAttribute('data-view', 'grid')
  const names = () => rows.locator('strong').evaluateAll((nodes) => nodes.map((node) => node.textContent!.trim()))
  await expect.poll(names).toEqual(['独立素材库', '父素材库', '学习空库', '置顶模块', '普通模块'])
  await expect(dialog.locator('[data-generation-node-level="module"]')).toHaveCount(2)
  for (const name of ['置顶模块', '普通模块']) await expect(rows.filter({ has: page.getByText(name, { exact: true }) })).toContainText('父素材库')
  const sidebar = dialog.getByRole('tree', { name: '生成范围目录', exact: true })
  const treeRow = (name: string) => sidebar.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })
  await treeRow('工作').getByText('工作', { exact: true }).click()
  await expect(rows).toHaveCount(4)
  await treeRow('学习').getByText('学习', { exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toHaveAccessibleName('学习 › 学习空库 0 条可用 / 0 条素材')
  // 空的大库本身仍是可抽取节点；内容层的可用性另由进入后的空态负责。
  await rows.check()
  await expect(rows).toBeChecked()
  await expect(dialog.getByRole('button', { name: '应用范围', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '全部分类', exact: true }).click()
  await expect(rows).toHaveCount(5)
  const search = dialog.getByRole('searchbox', { name: '查找生成范围', exact: true })
  await search.fill('父素材库')
  await expect.poll(names).toEqual(['父素材库', '置顶模块', '普通模块'])
  const selectedModule = rows.filter({ has: page.getByText('置顶模块', { exact: true }) })
  await selectedModule.check()
  await expect(selectedModule).toHaveAttribute('aria-description', '工作 › 父素材库 › 置顶模块')
  const parent = treeRow('父素材库')
  await parent.getByRole('button', { name: '展开 父素材库', exact: true }).click()
  await expect(treeRow('置顶模块')).toHaveAttribute('aria-selected', 'true')
  await parent.getByRole('button', { name: '折叠 父素材库', exact: true }).click()
  await expect(parent).toHaveAttribute('aria-expanded', 'false')
  await expect(dialog.locator('.generator-source-summary')).toContainText('置顶模块 · 小素材库')

  // 列表、排序与仅看置顶属于高级目录，仍验证筛选后选中的真实模块及父库上下文。
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  const advancedTree = dialog.getByRole('tree', { name: '生成范围分类', exact: true })
  await advancedTree.getByRole('treeitem').filter({ has: page.getByText('学习', { exact: true }) }).click()
  await expect(rows).toHaveCount(0)
  await expect(dialog.getByText('当前匹配的素材库均为空库', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '显示空库', exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '隐藏空库', exact: true }).check()
  const work = advancedTree.getByRole('treeitem').filter({ has: page.getByText('工作', { exact: true }) })
  await work.click()
  await dialog.getByRole('button', { name: /使用整个大类/ }).click()
  const descendants = dialog.getByRole('checkbox', { name: '包含子分类', exact: true })
  await descendants.uncheck()
  await work.click()
  await expect(descendants).not.toBeChecked()
  await dialog.getByRole('radio', { name: '智能集合', exact: true }).click()
  await libraryTab(dialog).click()
  await expect(descendants).not.toBeChecked()
  await dialog.getByRole('radio', { name: '列表', exact: true }).click()
  await expect(catalog).toHaveAttribute('data-view', 'list')
  await dialog.getByRole('combobox', { name: '素材库排序', exact: true }).selectOption('name-desc')
  await search.fill('父素材库')
  await expect.poll(names).toEqual(['置顶模块', '普通模块'])
  await dialog.getByRole('checkbox', { name: '仅看置顶', exact: true }).check()
  await expect.poll(names).toEqual(['置顶模块'])
  await expect(rows).toContainText('工作 › 父素材库')
  await rows.check()
  await expect(rows).toBeChecked()
  expect(state.settingsWrites.filter((write) => write.generationSourceScope)).toHaveLength(0)
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect.poll(() => state.settingsWrites.at(-1)?.generationSourceScope).toMatchObject({ kind: 'group', groupId: 4 })
})

test('a short mobile viewport keeps scoped library cards reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  const state = await openCategories(page, { groups: [
    { id: 1, name: '工作素材库', categoryId: 1 },
    { id: 2, name: '学习素材库', categoryId: 2 },
    { id: 3, name: '项目素材库', categoryId: 11 },
  ] })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const mode = dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true })
  await expect(libraryTab(dialog)).toBeChecked()
  const sidebar = dialog.getByRole('tree', { name: '生成范围目录', exact: true })
  const work = sidebar.getByRole('treeitem', { name: /工作/ }).filter({ has: page.getByText('工作', { exact: true }) })
  await work.getByText('工作', { exact: true }).click()
  const project = sidebar.getByRole('treeitem', { name: /项目甲/ })
  await project.getByText('项目甲', { exact: true }).click()
  await work.getByRole('button', { name: '折叠 工作', exact: true }).click()
  await expect(work).toHaveAttribute('aria-expanded', 'false')
  await expect(project).toHaveCount(0)

  await sidebar.getByRole('treeitem', { name: /学习/ }).getByText('学习', { exact: true }).click()
  await expect(sidebar.getByRole('treeitem').filter({ has: page.getByText('学习', { exact: true }) })).toHaveAttribute('aria-selected', 'true')
  await mode.getByRole('radio', { name: '智能集合', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '应用范围', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '创建第一个集合', exact: true }).click()
  const saveCollection = dialog.getByRole('button', { name: '保存集合', exact: true })
  await saveCollection.scrollIntoViewIfNeeded()
  await expect(saveCollection).toBeInViewport()
  await mode.getByRole('radio', { name: '素材库', exact: true }).click()
  const learning = dialog.getByRole('checkbox').filter({ has: page.getByText('学习素材库', { exact: true }) })
  await learning.click()
  await expect(learning).toBeChecked()
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: '分类逐层生成', exact: true })).toBeVisible()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  await expect(trigger).toContainText('学习素材库')
  await trigger.click()
  await expect(learning).toBeChecked()
  expect(state.settingsWrites.filter(write => write.generationSourceScope)).toHaveLength(0)
})

test('custom source drafts survive category, pin and empty filters and search across categories in saved order', async ({ page }) => {
  const { apply, dialog, row, rows, search, state, trigger } = await openPicker(page)
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  const pinned = dialog.getByRole('checkbox', { name: '仅看置顶', exact: true })
  const hideEmpty = dialog.getByRole('checkbox', { name: '隐藏空库', exact: true })
  await expect(pinned).not.toBeChecked()
  await expect(hideEmpty).toBeChecked()
  await expect(row(3)).toHaveCount(0)
  await hideEmpty.uncheck()
  await expect(row(3)).toBeDisabled()

  await dialog.getByRole('treeitem', { name: /学习/ }).getByText('学习', { exact: true }).click()
  await expect(dialog.locator('.material-category-scope-bar')).toContainText('学习')
  await search.fill('资料库')
  await expect(row(1)).toBeVisible()
  await dialog.getByRole('treeitem', { name: /工作/ }).getByText('工作', { exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(row(4)).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: '多选素材库', exact: true }).check()
  await expect(row(1)).toHaveAttribute('aria-checked', 'true')
  await expect(row(4)).toHaveCount(0)
  await search.fill('资料库')
  await pinned.check()
  await expect(rows.locator('strong')).toHaveText(['资料库 4', '资料库 2'])
  const bulk = dialog.getByRole('group', { name: '当前结果批量选择', exact: true })
  await bulk.getByRole('button', { name: '全选', exact: true }).click()
  await expect(row(2)).toHaveAttribute('aria-checked', 'true')
  await expect(row(4)).toHaveAttribute('aria-checked', 'true')
  await bulk.getByRole('button', { name: '清空', exact: true }).click()
  await expect(row(2)).toHaveAttribute('aria-checked', 'false')
  await row(4).click()
  await search.fill('无匹配项')
  await expect(rows).toHaveCount(0)
  await expect(apply).toBeEnabled()
  await pinned.uncheck()
  await search.fill('项目甲')
  await expect(row(1)).toHaveAttribute('aria-checked', 'true')
  await expect(row(4)).toHaveCount(0)
  await apply.click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => state.settingsWrites.at(-1)?.generationSourceScope).toEqual({ kind: 'custom', groupIds: [1, 4] })
  await trigger.click()
  await expect(libraryTab(dialog)).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: '多选素材库', exact: true })).toBeChecked()
  await expect(row(4)).toHaveRole('checkbox')
  await expect(row(4)).toHaveAttribute('aria-checked', 'true')
})

test('applying waits for the single save and retains the draft after an error for retry', async ({ page }) => {
  const { apply, dialog, row, state, trigger } = await openPicker(page, false, true)
  await row(2).click()
  state.failNextSettings = true
  // 延迟首次 HTTP 回包，使同一轮事件中的重复提交也必须经过保护。
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let requests = 0
  await page.route('**/api/save_app_settings', async route => { requests++; await gate; await route.fallback() })
  await apply.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  try {
    await expect.poll(() => requests).toBe(1)
    await expect(apply).toBeDisabled()
  } finally { release() }
  await expect(dialog).toContainText('范围未保存，请重试')
  await expect(row(2)).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.generator-source-trigger')).toContainText('资料库 1')
  await expect(apply).toBeEnabled()
  expect(requests).toBe(1)
  await apply.click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toContainText('资料库 2')
  expect(requests).toBe(2)
})

test('short catalog keeps search visible and restores focus after empty actions', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await openCategories(page, { groups: [
    ...Array.from({ length: 24 }, (_, index) => ({ id: index + 1, name: `工作资料 ${index + 1}`, categoryId: 1 })),
    { id: 25, name: '学习空库', categoryId: 2, itemCount: 0, enabledCount: 0 },
  ], settings: { generationSourceScope: { kind: 'group', categoryId: 1, groupId: 24 } } })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const library = dialog.getByRole('radio', { name: '素材库', exact: true })
  if (!await library.isChecked()) await library.click()
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  const search = dialog.getByRole('searchbox', { name: '查找生成范围', exact: true })
  await expect(search).toBeFocused()
  // 等自动定位执行后，确认短屏上的搜索仍在可视区。
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(search).toBeInViewport({ ratio: 0.99 })

  await search.fill('无匹配资料')
  await dialog.getByRole('button', { name: '清除搜索与筛选', exact: true }).press('Enter')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()

  const hideEmpty = dialog.getByRole('checkbox', { name: '隐藏空库', exact: true })
  await hideEmpty.check()
  await dialog.getByRole('treeitem', { name: /学习/ }).getByText('学习', { exact: true }).click()
  await dialog.getByRole('button', { name: '显示空库', exact: true }).press('Enter')
  await expect(hideEmpty).not.toBeChecked()
  await expect(hideEmpty).toBeFocused()
})
