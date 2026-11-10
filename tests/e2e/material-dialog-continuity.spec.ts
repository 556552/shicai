import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const scrollSelectors = ['.material-library-page', '.material-category-list', '.content-pane']

function scrollOffsets(page: Page) {
  return page.evaluate((selectors) => [window.scrollX, window.scrollY, ...selectors.map((selector) => document.querySelector(selector)?.scrollTop ?? 0)], scrollSelectors)
}

function observeExit(dialog: Locator) {
  return dialog.evaluateHandle((root) => {
    let closingFrames = 0
    let animatedClosingFrames = 0
    let active = true
    const sample = () => {
      if (!active || !root.isConnected) return
      if (root.classList.contains('closing')) {
        closingFrames += 1
        if ([root, ...root.children].some((node) => getComputedStyle(node).animationName.includes('exit'))) animatedClosingFrames += 1
      }
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    return { finish: () => { active = false; return { closingFrames, animatedClosingFrames } } }
  })
}

async function openLibrary(page: Page) {
  const state = await openCategories(page)
  // 长目录能暴露关闭回焦时把目录或主页面拉回首行的问题。
  state.data.categories.push(...Array.from({ length: 32 }, (_, index) => ({ ...state.data.categories[0], id: 100 + index, name: `目录 ${index + 1}`, sortOrder: 10 + index })))
  await page.reload({ waitUntil: 'domcontentloaded' })
  const opener = page.locator('.material-library-card-main').first()
  await expect(opener).toBeVisible()
  await opener.scrollIntoViewIfNeeded()
  await page.locator('.material-category-list').evaluate((element) => { element.scrollTop = 160 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  return { ...state, opener }
}

test('material close button, Escape and backdrop preserve animated exit and directory position', async ({ page }) => {
  const { opener } = await openLibrary(page)
  // 退场时 inert 会让角色查询提前消失，这里必须等待实际 DOM 卸载。
  const dialog = page.locator('.material-library-dialog-overlay')
  for (const action of ['button', 'escape', 'backdrop']) {
    const before = await scrollOffsets(page)
    await opener.click()
    await expect(dialog.locator('.material-add-disclosure')).toBeVisible()
    expect(await scrollOffsets(page)).toEqual(before)
    const observation = await observeExit(dialog)
    if (action === 'button') await dialog.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
    else if (action === 'escape') await page.keyboard.press('Escape')
    // 手机同层铺满，没有裸露遮罩；分发到实际遮罩节点也要走同一关闭保护。
    else await dialog.dispatchEvent('mousedown')
    await expect(dialog).toHaveCount(0)
    const exit = await observation.evaluate((record) => record.finish())
    expect(exit.closingFrames, `${action} should retain the actual dialog during exit`).toBeGreaterThan(0)
    expect(exit.animatedClosingFrames, `${action} should animate rather than merely delay removal`).toBeGreaterThan(0)
    expect(await scrollOffsets(page)).toEqual(before)
    await expect(opener).toBeFocused()
  }
})

test('file Escape navigates within the library and busy saving blocks every dismissal path', async ({ page }) => {
  const { data, opener } = await openLibrary(page)
  await page.route('**/api/load_library_file_capabilities', (route) => route.fulfill({ json: { maxFileBytes: 128 * 1024 * 1024, maxResources: 1000, maxDirectories: 1000, maxTextBytes: 8 * 1024 * 1024 } }))
  await page.route('**/api/list_library_files', (route) => route.fulfill({ json: { items: [], total: 0, limit: 40, offset: 0, hasMore: false } }))
  await opener.click()
  const dialog = page.locator('.material-library-dialog-overlay')
  await dialog.locator('.material-add-disclosure > summary').click()
  const files = dialog.getByRole('button', { name: '文件保存', exact: true })
  await files.click()
  await expect(dialog.getByRole('region', { name: '文件保存中转', exact: true })).toBeVisible()
  const root = await dialog.elementHandle()
  const observation = await observeExit(dialog)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveAttribute('aria-label', '素材库内容')
  expect(await root!.evaluate((element) => element.isConnected)).toBe(true)
  expect(await observation.evaluate((record) => record.finish())).toEqual({ closingFrames: 0, animatedClosingFrames: 0 })
  await expect(files).toBeFocused()

  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/add_items', async (route) => { await pending; await route.fulfill({ json: { data, message: '已保存素材' } }) })
  await dialog.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('保存期间不能关闭')
  await dialog.getByRole('button', { name: '保存素材', exact: true }).click()
  try {
    await expect(dialog).toHaveAttribute('data-dialog-busy', 'true')
    await expect(dialog.getByRole('button', { name: '关闭素材库内容', exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await dialog.dispatchEvent('mousedown')
    await expect(dialog).not.toHaveClass(/closing/)
    expect(await root!.evaluate((element) => element.isConnected && !element.inert)).toBe(true)
  } finally { release() }
  await expect(dialog).not.toHaveAttribute('data-dialog-busy', 'true')
  await dialog.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('moving to another library and command navigation keep one dialog shell with the correct contents', async ({ page }) => {
  const { data } = await openCategories(page, { groups: [
    { id: 1, name: '原素材库', categoryId: 1, itemCount: 2 },
    { id: 2, name: '目标素材库', categoryId: 1, itemCount: 0 },
  ] })
  data.items.push({ ...data.items[0], id: 2, value: '原库保留内容' })
  data.materialPage.total = 2
  await page.route('**/api/save_app_settings', (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Partial<typeof data.settings> }
    Object.assign(data.settings, settings)
    if (settings.defaultGroupId) data.activeGroupId = settings.defaultGroupId
    const items = data.items.filter((item) => item.groupId === data.activeGroupId)
    return route.fulfill({ json: { message: '设置已保存', data: { ...data, items, materialPage: { ...data.materialPage, total: items.length } } } })
  })
  await page.route('**/api/load_material_page', (route) => {
    const { groupId } = route.request().postDataJSON() as { groupId: number }
    const items = data.items.filter((item) => item.groupId === groupId)
    return route.fulfill({ json: { items, total: items.length, limit: 60, offset: 0, hasMore: false } })
  })
  await page.route('**/api/move_items', (route) => {
    const { ids, targetGroupId } = route.request().postDataJSON() as { ids: number[]; targetGroupId: number }
    for (const item of data.items) if (ids.includes(item.id)) item.groupId = targetGroupId
    for (const group of data.groups) group.itemCount = data.items.filter((item) => item.groupId === group.id).length
    const items = data.items.filter((item) => item.groupId === 1)
    return route.fulfill({ json: { movedCount: ids.length, message: '素材已移动', data: { ...data, items, materialPage: { ...data.materialPage, total: items.length } } } })
  })
  await page.route('**/api/load_library_file_capabilities', (route) => route.fulfill({ json: { maxFileBytes: 128 * 1024 * 1024, maxResources: 1000, maxDirectories: 1000, maxTextBytes: 8 * 1024 * 1024 } }))
  await page.route('**/api/list_library_files', (route) => route.fulfill({ json: { items: [], total: 0, limit: 40, offset: 0, hasMore: false } }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog-overlay')
  await library.getByRole('checkbox', { name: '选择素材', exact: true }).first().check()
  await library.getByRole('button', { name: '移动到其他库', exact: true }).click()
  const move = page.getByRole('dialog', { name: '移动素材', exact: true })
  await move.getByRole('combobox', { name: '目标素材库', exact: true }).selectOption('2')
  await move.getByRole('button', { name: '确认移动', exact: true }).click()
  const receipt = page.getByRole('dialog', { name: '移动完成', exact: true })
  await expect(receipt).toBeVisible()
  const observation = await library.evaluateHandle((root) => {
    const panel = root.querySelector('.material-library-dialog')!
    let enters = 0
    let mixedFrames = 0
    let active = true
    const onAnimation = (event: Event) => { if ((event.target === root || event.target === panel) && (event as AnimationEvent).animationName.includes('enter')) enters += 1 }
    root.addEventListener('animationstart', onAnimation)
    const sample = () => {
      if (!active) return
      if (root.querySelector('.material-library-dialog-header strong')?.textContent === '目标素材库'
        && root.querySelector('.material-list')?.textContent?.includes('原库保留内容')) mixedFrames += 1
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    return { connected: () => root.isConnected && panel.isConnected, finish: () => { active = false; root.removeEventListener('animationstart', onAnimation); return { enters, mixedFrames } } }
  })
  await receipt.getByRole('button', { name: '查看目标素材库', exact: true }).click()
  await expect(library.locator('.material-library-dialog-header strong')).toHaveText('目标素材库')
  await expect(library.locator('.material-list')).toContainText('分类排序验收素材')
  await expect(library.locator('.material-list')).not.toContainText('原库保留内容')
  expect(await observation.evaluate((state) => state.connected()), 'changing libraries should retain the overlay and panel DOM').toBe(true)
  await expect.poll(() => library.evaluate((element) => element.contains(document.activeElement))).toBe(true)

  await library.locator('.material-add-disclosure > summary').click()
  await library.getByRole('button', { name: '文件保存', exact: true }).click()
  await expect(library.getByRole('region', { name: '文件保存中转', exact: true })).toBeVisible()
  await library.getByRole('button', { name: '更多文件工具', exact: true }).click()
  await library.getByRole('menuitem', { name: '显示搜索与文件工具', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.locator('.command-palette-dialog')
  await palette.getByRole('searchbox', { name: '搜索命令', exact: true }).fill('原素材库')
  await palette.getByRole('option', { name: '打开素材库：原素材库', exact: true }).click()
  await expect(library).toHaveAttribute('aria-label', '素材库内容')
  await expect(library.locator('.material-library-dialog-header strong')).toHaveText('原素材库')
  await expect(library.locator('.material-list')).toContainText('原库保留内容')
  await expect(library.locator('.library-files-panel')).toHaveCount(0)
  expect(await observation.evaluate((state) => state.connected())).toBe(true)
  await expect.poll(() => library.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  expect(await observation.evaluate((state) => state.finish())).toEqual({ enters: 0, mixedFrames: 0 })
})