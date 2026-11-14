import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

type FixtureState = Awaited<ReturnType<typeof openCategories>>
type Shape = 'flat' | 'branch' | 'preference'
const outline = (page: Page) => page.locator('.material-category-outline')
const scroller = (page: Page) => page.locator('.material-category-list')
const row = (page: Page, key: string, mobile = false) => outline(page).locator(`.category-outline-${mobile ? 'mobile-list' : 'tree'} [data-category-key="${key}"]`)

async function openLargeOutline(page: Page, shape: Shape, count = shape === 'preference' ? 2002 : 2000, lastCategoryName?: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const state = await openCategories(page)
  const categories: FixtureState['data']['categories'] = []
  const groups: FixtureState['data']['groups'] = []
  const category = (id: number, parentId: number | null) => ({ ...state.data.categories[0], id, parentId, name: `分类${String(id).padStart(4, '0')}`, sortOrder: id, groupCount: 5, itemCount: 5 })
  if (shape === 'branch') categories.push(category(1, null))
  for (let index = 0; index < count; index += 1) {
    const id = shape === 'branch' ? index + 2 : shape === 'preference' ? index * 2 + 1 : index + 1
    categories.push(category(id, shape === 'branch' ? 1 : null))
    const leafId = shape === 'preference' ? id + 1 : id
    if (shape === 'preference') categories.push(category(leafId, id))
    for (let offset = 0; offset < 5; offset += 1) groups.push({
      ...state.data.groups[0], id: groups.length + 1, name: `素材库${groups.length + 1}`, categoryId: leafId,
      parentGroupId: null, contentMode: 'direct', sortOrder: groups.length,
    })
  }
  if (lastCategoryName) categories.at(-1)!.name = lastCategoryName
  state.data.categories.splice(0, state.data.categories.length, ...categories)
  state.data.groups.splice(0, state.data.groups.length, ...groups)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(outline(page)).toBeVisible({ timeout: 30_000 })
  return state
}

async function expectBounded(page: Page) {
  // 上界只约束渲染规模，不绑定窗口或分块大小；完整范围另由末项导航验证。
  await expect.poll(() => outline(page).locator('[data-category-key]').count()).toBeLessThan(500)
}

async function measureClick(target: Locator) {
  return target.evaluate(async element => {
    const start = performance.now()
    ;(element as HTMLElement).click()
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    return performance.now() - start
  })
}

async function scrollToEnd(page: Page, target: Locator) {
  // 变高窗口在末尾挂载后会校正占位高度，再滚到底确认最后一项实际可达。
  await expect.poll(async () => {
    await scroller(page).evaluate(element => { element.scrollTop = element.scrollHeight })
    return target.isVisible()
  }).toBe(true)
  await target.scrollIntoViewIfNeeded()
  await expect(target).toBeInViewport()
}

test('ten thousand libraries keep bounded rows with complete keyboard navigation and rapid selection', async ({ page }, testInfo) => {
  const state = await openLargeOutline(page, 'flat', 2000, 'Zebra末分类')
  await expectBounded(page)
  const first = row(page, 'category:1')
  await first.focus()
  await page.keyboard.press('End')
  await expect(row(page, 'library:10000')).toBeFocused()
  await expect(row(page, 'library:10000')).toBeInViewport()
  await page.keyboard.press('Home')
  await expect(row(page, 'unclassified')).toBeFocused()
  // 唯一英文首字跨越离屏窗口定位末分类，仍能继续进入其下素材库。
  await page.keyboard.press('z')
  await expect(row(page, 'category:2000')).toBeFocused()
  await page.keyboard.press('End')
  await expect(row(page, 'library:10000')).toBeFocused()
  await page.keyboard.press('Home')
  const timings: number[] = []
  for (const id of [1, 2, 1]) timings.push(await measureClick(row(page, `category:${id}`).locator('.category-outline-label')))
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await expect(row(page, 'category:2')).toHaveAttribute('aria-selected', 'false')
  await expect(page.locator('.material-library-card')).toHaveCount(5)
  expect(state.moves).toHaveLength(0)
  await expectBounded(page)
  await testInfo.attach('selection-ms', { body: JSON.stringify(timings), contentType: 'application/json' })
})

test('large branches restore collapsed height and mobile drill-down reaches the final library', async ({ page }, testInfo) => {
  await openLargeOutline(page, 'branch')
  const root = row(page, 'category:1')
  const initialHeight = await scroller(page).evaluate(element => element.scrollHeight)
  const initialY = (await root.boundingBox())!.y
  const expandMs = await measureClick(root.locator('.category-outline-disclosure'))
  await expect(root).toHaveAttribute('aria-expanded', 'true')
  await expectBounded(page)
  await root.focus()
  await page.keyboard.press('End')
  await expect(row(page, 'library:10000')).toBeFocused()
  await page.keyboard.press('Home')
  await root.locator('.category-outline-disclosure').click()
  await expect(outline(page).getByRole('treeitem')).toHaveCount(2)
  await expect.poll(() => scroller(page).evaluate(element => element.scrollHeight)).toBe(initialHeight)
  expect(Math.abs((await root.boundingBox())!.y - initialY)).toBeLessThanOrEqual(1)
  await testInfo.attach('expand-ms', { body: String(expandMs), contentType: 'text/plain' })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(outline(page).getByRole('tree')).toHaveCount(0)
  await row(page, 'category:1', true).locator('.category-outline-mobile-enter').click()
  await expect(outline(page).locator('.category-outline-mobile-level strong')).toHaveText('分类0001')
  await expectBounded(page)
  const lastCategory = row(page, 'category:2001', true)
  await scrollToEnd(page, lastCategory)
  await lastCategory.locator('.category-outline-mobile-enter').click()
  await expect(row(page, 'library:10000', true)).toBeVisible()
  await expect(outline(page).getByRole('listitem')).toHaveCount(5)
  await outline(page).getByRole('button', { name: '返回 分类0001', exact: true }).click()
  await expect(outline(page).locator('.category-outline-mobile-level strong')).toHaveText('分类0001')
  await expectBounded(page)
  await outline(page).getByRole('button', { name: '返回 分类与素材库', exact: true }).click()
  await expect(outline(page).getByRole('listitem')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test('toggling the first of over two thousand roots preserves the last collapsed branch after reload', async ({ page }) => {
  await openLargeOutline(page, 'preference')
  const first = row(page, 'category:1')
  const last = row(page, 'category:4003')
  await first.focus()
  await page.keyboard.press('End')
  await expect(last).toBeFocused()
  await expect(last).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Home')
  await first.locator('.category-outline-disclosure').click()
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('End')
  await expect(last).toHaveAttribute('aria-expanded', 'false')
  await expect(last).toBeFocused()
  await page.reload()
  await expect(outline(page)).toBeVisible()
  await row(page, 'unclassified').focus()
  await page.keyboard.press('End')
  await expect(last).toHaveAttribute('aria-expanded', 'false')
  await expectBounded(page)
})

test('drag sources and inline edits survive scrolling across windows and sidebar resizing', async ({ page }) => {
  const state = await openLargeOutline(page, 'flat', 360)
  const source = row(page, 'category:1')
  const target = row(page, 'category:360')
  await source.hover()
  const handle = source.getByRole('button', { name: '拖动排序 分类0001', exact: true })
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12)
  await expect(source).toHaveAttribute('data-dragging', 'true')
  // 手动跨窗口滚动时把指针留在列表中部，避免同时触发边缘自动滚动令目标移出指针。
  const viewport = (await scroller(page).boundingBox())!
  await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2)
  await scrollToEnd(page, target)
  await target.evaluate(element => element.scrollIntoView({ block: 'center' }))
  await expect(source).toHaveAttribute('data-dragging', 'true')
  await expect(source).toBeAttached()
  await expect(handle).toBeFocused()
  const to = (await target.boundingBox())!
  await page.mouse.move(to.x + 70, to.y + 3)
  await expect(target).toHaveAttribute('data-drop-position', 'before')
  await page.mouse.up()
  await expect.poll(() => state.moves.at(-1)).toMatchObject({ id: 1, parentId: null, beforeCategoryId: 360 })
  await expectBounded(page)

  await target.hover()
  await target.getByRole('button', { name: '管理分类 分类0360', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  const input = target.getByRole('textbox', { name: '重命名大类 分类0360', exact: true })
  await input.fill('未提交的长名称仍保留在正在编辑的分类中')
  await scroller(page).evaluate(element => { element.scrollTop = 0 })
  await expect(input).toBeFocused()
  const separator = page.getByRole('separator', { name: '调整分类栏宽度' })
  await separator.hover({ position: { x: 2, y: 20 } })
  const resize = (await separator.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(resize.x - 80, resize.y + 20)
  await page.mouse.up()
  await expect(separator).toHaveAttribute('aria-valuenow', '220')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('未提交的长名称仍保留在正在编辑的分类中')
  await expectBounded(page)
  await input.press('Escape')
  await expect(input).toHaveCount(0)
})