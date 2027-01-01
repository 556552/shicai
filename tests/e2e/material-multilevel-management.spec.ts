import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('mixed libraries retain own materials, navigate multiple levels and expose complete child management', async ({ page }) => {
  const state = await openCategories(page, { groups: [
    { id: 1, name: '混合父库', categoryId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 2 },
    { id: 2, name: '二层混合库', categoryId: 1, parentGroupId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 1 },
    { id: 3, name: '三层素材库', categoryId: 1, parentGroupId: 2, contentMode: 'direct', itemCount: 1 },
    { id: 4, name: '整理容器', categoryId: 1, parentGroupId: 1, contentMode: 'modules', itemCount: 0, moduleCount: 0 },
  ] })
  const writes: Array<{ command: string; payload: Record<string, unknown> }> = []
  const select = (id: number) => {
    state.data.activeGroupId = id
    const group = state.data.groups.find((entry) => entry.id === id)!
    state.data.items.splice(0, state.data.items.length, { ...state.data.items[0], id: id * 10, groupId: id, value: `${group.name}的本库素材` })
  }
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') select(settings.defaultGroupId)
    await route.fulfill({ json: { message: '设置已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: state.data.items, total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.route(/\/api\/(rename_group|copy_group|archive_group|move_material_group)$/, async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()!
    const payload = route.request().postDataJSON() as Record<string, unknown>
    writes.push({ command, payload })
    const source = state.data.groups.find((group) => group.id === Number(payload.id))!
    if (command === 'rename_group') source.name = String(payload.name)
    if (command === 'copy_group') state.data.groups.push({ ...source, id: 100, name: `${source.name} 副本` })
    if (command === 'archive_group') state.data.groups = state.data.groups.filter((group) => group.id !== source.id)
    if (command === 'move_material_group') source.parentGroupId = Number(payload.parentGroupId)
    await route.fulfill({ json: { message: '管理已完成', groupId: command === 'copy_group' ? 100 : source.id, data: state.data } })
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  await expect(content.locator('.material-display-button').first()).toContainText('分类排序验收素材')
  await expect(content.getByRole('button', { name: '打开素材库 二层混合库', exact: true })).toBeVisible()
  await content.getByRole('button', { name: '打开素材库 二层混合库', exact: true }).click()
  await expect(content.locator('.material-display-button').first()).toContainText('二层混合库的本库素材')
  await expect(content.getByRole('button', { name: '打开素材库 三层素材库', exact: true })).toBeVisible()
  await content.getByRole('button', { name: '返回父库', exact: true }).click()
  await expect(content.locator('.material-display-button').first()).toContainText('混合父库的本库素材')
  await content.getByRole('button', { name: '管理素材库 二层混合库', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  const rename = page.getByRole('dialog', { name: '重命名素材库', exact: true })
  await rename.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('已改名子库')
  await rename.getByRole('button', { name: '保存', exact: true }).click()
  await expect(rename).toHaveCount(0)
  await content.getByRole('button', { name: '管理素材库 已改名子库', exact: true }).click()
  await page.getByRole('menuitem', { name: '复制素材库', exact: true }).click()
  await content.getByRole('button', { name: '管理素材库 已改名子库 副本', exact: true }).click()
  await page.getByRole('menuitem', { name: '归档素材库', exact: true }).click()
  await page.getByRole('button', { name: '确认归档', exact: true }).click()
  await expect(content.getByRole('button', { name: '打开素材库 已改名子库 副本', exact: true })).toHaveCount(0)
  await expect(content.locator('.material-display-button').first()).toContainText('混合父库的本库素材')
  await content.getByRole('button', { name: '管理素材库 已改名子库', exact: true }).click()
  await page.getByLabel('移动素材库至', { exact: true }).selectOption('4')
  await expect(content.getByRole('button', { name: '打开素材库 已改名子库', exact: true })).toHaveCount(0)
  await content.getByRole('button', { name: '打开素材库 整理容器', exact: true }).click()
  await expect(content).toHaveCount(0)
  const structure = page.getByLabel('素材库结构管理', { exact: true })
  await expect(structure.getByRole('heading', { name: '整理容器', exact: true })).toBeVisible()
  await structure.getByRole('button', { name: '打开素材库 已改名子库', exact: true }).click()
  await expect(content.getByRole('button', { name: '打开素材库 三层素材库', exact: true })).toBeVisible()
  await expect(content.locator('.material-display-button').first()).toContainText('已改名子库的本库素材')
  expect(writes).toEqual([
    { command: 'rename_group', payload: expect.objectContaining({ id: 2, name: '已改名子库' }) },
    { command: 'copy_group', payload: expect.objectContaining({ id: 2 }) },
    { command: 'archive_group', payload: expect.objectContaining({ id: 100, archived: true }) },
    { command: 'move_material_group', payload: expect.objectContaining({ id: 2, parentGroupId: 4 }) },
  ])
})

test('switching an empty mixed library to container closes material editing and mixed mode restores its content entry', async ({ page }) => {
  const state = await openCategories(page, { groups: [{ id: 1, name: '空混合库', categoryId: 1, contentMode: 'mixed', itemCount: 0, enabledCount: 0 }] })
  state.data.items.splice(0)
  const modes: Array<Record<string, unknown>> = []
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: [], total: 0, limit: 60, offset: 0, hasMore: false } }))
  await page.route('**/api/set_group_content_mode', async (route) => {
    const payload = route.request().postDataJSON() as Record<string, unknown>
    modes.push(payload)
    state.data.groups[0].contentMode = payload.contentMode as 'direct' | 'modules' | 'mixed'
    await route.fulfill({ json: { message: '形式已保存', groupId: 1, data: state.data } })
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  await content.getByRole('button', { name: '素材库形式', exact: true }).click()
  const mode = page.getByRole('dialog', { name: '素材库形式', exact: true })
  await mode.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('modules')
  await mode.getByRole('button', { name: '保存形式', exact: true }).click()
  await expect(mode).toHaveCount(0)
  await expect(content).toHaveCount(0)
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const structure = page.getByLabel('素材库结构管理', { exact: true })
  await structure.getByRole('button', { name: '管理当前素材库', exact: true }).click()
  await page.getByRole('menuitem', { name: '素材库形式', exact: true }).click()
  await mode.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('mixed')
  await mode.getByRole('button', { name: '保存形式', exact: true }).click()
  await expect(mode).toHaveCount(0)
  await structure.getByRole('button', { name: '查看本库素材与子库', exact: true }).click()
  await expect(content.getByRole('button', { name: '新建子素材库', exact: true })).toBeVisible()
  expect(modes.map(({ id, contentMode, expectedContentMode }) => ({ id, contentMode, expectedContentMode }))).toEqual([
    { id: 1, contentMode: 'modules', expectedContentMode: 'mixed' },
    { id: 1, contentMode: 'mixed', expectedContentMode: 'modules' },
  ])
  expect(modes.every((entry) => typeof entry.requestId === 'string' && entry.requestId.length > 0)).toBe(true)
})

for (const parentMode of ['modules', 'mixed'] as const) {
  test(`creating a nested container under ${parentMode} opens its receipt ID despite a same-name library elsewhere`, async ({ page }) => {
    const state = await openCategories(page, { groups: [
      { id: 1, name: '原有内容库', categoryId: 1, contentMode: 'direct' },
      { id: 10, name: '另一个父库', categoryId: 1, contentMode: 'modules', itemCount: 0 },
      { id: 11, name: '同名容器', categoryId: 1, parentGroupId: 10, contentMode: 'modules', itemCount: 0 },
      { id: 20, name: '本次父库', categoryId: 1, contentMode: parentMode, itemCount: 0 },
    ] })
    const creates: Array<Record<string, unknown>> = []
    // 打开非默认混合库时，夹具与真实设置响应一样返回新 activeGroupId。
    await page.route('**/api/save_app_settings', async (route) => {
      const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
      Object.assign(state.data.settings, settings)
      if (typeof settings.defaultGroupId === 'number') state.data.activeGroupId = settings.defaultGroupId
      await route.fulfill({ json: { message: '设置已保存', data: state.data } })
    })
    await page.route('**/api/create_group', async (route) => {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      creates.push(payload)
      state.data.groups.push({ ...state.data.groups[1], id: 100, name: String(payload.name), parentGroupId: Number(payload.parentGroupId) })
      await route.fulfill({ json: { message: '已创建', groupId: 100, data: state.data } })
    })
    await page.locator('[data-material-group-id="20"] .material-library-card-main').click()
    const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
    const structure = page.getByLabel('素材库结构管理', { exact: true })
    await (parentMode === 'mixed' ? content.getByRole('button', { name: '新建子素材库', exact: true }) : structure.getByRole('button', { name: '新建素材库', exact: true })).click()
    const creation = page.getByRole('dialog', { name: '创建素材库', exact: true })
    await creation.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('同名容器')
    await creation.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('modules')
    await creation.getByRole('button', { name: '创建并打开', exact: true }).click()
    await expect(creation).toHaveCount(0)
    await expect(content).toHaveCount(0)
    await expect(structure.getByRole('heading', { name: '同名容器', exact: true })).toBeVisible()
    await expect(structure.locator('.material-category-scope-bar')).toContainText('工作 › 本次父库 › 同名容器')
    await structure.getByRole('button', { name: '返回库列表', exact: true }).click()
    await expect(structure.getByRole('heading', { name: '本次父库', exact: true })).toBeVisible()
    expect(creates).toEqual([expect.objectContaining({ name: '同名容器', parentGroupId: 20, contentMode: 'modules' })])
    expect(state.data.groups.find((group) => group.id === 11)?.parentGroupId).toBe(10)
  })
}

test('a mixed library keeps its material reachable in a short viewport with children and expanded input', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 520 })
  await openCategories(page, { groups: [
    { id: 1, name: '混合父库', categoryId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 12 },
    ...Array.from({ length: 12 }, (_, index) => ({ id: index + 2, name: `子素材库 ${index + 1}`, categoryId: 1, parentGroupId: 1, contentMode: 'direct' as const, itemCount: 0, enabledCount: 0 })),
  ] })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  await expect(content.getByRole('button', { name: '新建子素材库', exact: true })).toBeVisible()
  await content.locator('.material-add-disclosure > summary').click()
  await expect(content.locator('.material-add-disclosure textarea').first()).toBeVisible()
  const material = content.locator('.material-display-button').first()
  await expect(material).toContainText('分类排序验收素材')
  // 正文能滚动仍不足以保证可见：flex 列表不能被子库和展开录入区挤成零高。
  expect((await content.locator('.material-list').boundingBox())?.height).toBeGreaterThan(0)
  await material.scrollIntoViewIfNeeded()
  await expect(material).toBeInViewport()
  const lastChild = content.getByRole('button', { name: '打开素材库 子素材库 12', exact: true })
  await lastChild.scrollIntoViewIfNeeded()
  await expect(lastChild).toBeInViewport()
})

test('landscape mixed library reveals the input on expansion without a manual scroll', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await openCategories(page, { groups: [
    { id: 1, name: '父库', categoryId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 1 },
    { id: 2, name: '子库', categoryId: 1, parentGroupId: 1, contentMode: 'direct', itemCount: 0 },
  ] })
  const card = page.locator('[data-material-group-id="1"] .material-library-card-main')
  await expect(card).toBeInViewport({ ratio: 1 })
  await card.click()
  const form = page.locator('.material-add-disclosure')
  await form.locator('summary').click()
  await expect(form.getByRole('textbox', { name: '按行添加素材，每行一条' })).toBeInViewport({ ratio: 1 })
  await expect(form.getByRole('button', { name: '保存素材', exact: true })).toBeInViewport({ ratio: 1 })
  await form.locator('summary').click()
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await form.locator('summary').click()
  await expect(form.getByRole('textbox', { name: '按行添加素材，每行一条' })).toBeInViewport({ ratio: 1 })
})

test('narrow mixed-library navigation wraps long-path actions and resets only a new library body', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const names = ['连续整理的混合父素材库', '第二层需要显示完整来源的混合素材库', '第三层继续新建的混合素材库', '下一层素材库']
  const state = await openCategories(page, { groups: names.map((name, index) => ({
    id: index + 1, name, categoryId: 1, parentGroupId: index ? index : null, contentMode: 'mixed' as const, itemCount: 1, moduleCount: index < names.length - 1 ? 1 : 0,
  })) })
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') {
      state.data.activeGroupId = settings.defaultGroupId
      state.data.items[0] = { ...state.data.items[0], groupId: settings.defaultGroupId, value: `${names[settings.defaultGroupId - 1]}的本库素材` }
    }
    await route.fulfill({ json: { message: '设置已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: state.data.items, total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  const body = content.locator('.material-library-dialog-body')
  // 目录异步加载完成后再滚动正文，避免滚动到仅有加载提示的空容器。
  await expect(content.locator('.material-library-children')).toBeVisible()
  await expect(content.locator('.material-library-dialog-header small')).toHaveText('1 条素材')
  const initialBody = await body.elementHandle()
  for (const index of [1, 2]) {
    await body.evaluate((element) => { element.scrollTop = 64 })
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await content.getByRole('button', { name: `打开素材库 ${names[index]}`, exact: true }).click()
    await expect(content.locator('.material-library-dialog-header strong')).toHaveText(names[index])
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0)
    await expect(content.getByRole('button', { name: '返回父库', exact: true })).toBeInViewport()
    await expect(content.getByRole('button', { name: '新建子素材库', exact: true })).toBeInViewport()
    await expect(content.locator('.material-library-children > header strong')).toHaveAttribute('title', names.slice(0, index + 1).join(' › '))
    const overflow = await content.locator('.material-library-children').evaluate((element) => {
      const actions = element.querySelector<HTMLElement>('header > .material-library-view-toolbar')!
      const style = getComputedStyle(element)
      return { actions: actions.getBoundingClientRect().width - element.clientWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight), section: element.scrollWidth - element.clientWidth }
    })
    expect(overflow.actions).toBeLessThanOrEqual(1)
    expect(overflow.section).toBeLessThanOrEqual(1)
    expect(await initialBody!.evaluate((element) => element === document.querySelector('.material-library-dialog-body'))).toBe(true)
  }
  // 同一个库内刷新设置不应归零，避免置顶后把用户拉回顶部。
  await body.evaluate((element) => { element.scrollTop = 64 })
  const scrollBeforePin = await body.evaluate((element) => element.scrollTop)
  expect(scrollBeforePin).toBeGreaterThan(0)
  await content.getByRole('button', { name: `置顶素材库 ${names[3]}`, exact: true }).click()
  await expect(content.getByRole('button', { name: `取消置顶素材库 ${names[3]}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(scrollBeforePin)
  await content.getByRole('button', { name: '返回父库', exact: true }).click()
  await expect(content.locator('.material-library-dialog-header strong')).toHaveText(names[1])
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0)
  await expect(content.getByRole('button', { name: '新建子素材库', exact: true })).toBeInViewport()
})

test('returning to a mixed parent preserves expanded children and its child-grid reading position', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const state = await openCategories(page, { groups: [
    { id: 1, name: '包含多页子库的父库', categoryId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 85 },
    ...Array.from({ length: 85 }, (_, index) => ({ id: index + 2, name: `待整理子库 ${index + 1}`, categoryId: 1, parentGroupId: 1, contentMode: 'mixed' as const, itemCount: 1, moduleCount: index === 84 ? 1 : 0 })),
    { id: 100, name: '末尾子库的下一层', categoryId: 1, parentGroupId: 86, contentMode: 'mixed', itemCount: 1 },
  ] })
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') {
      state.data.activeGroupId = settings.defaultGroupId
      state.data.items[0] = { ...state.data.items[0], groupId: settings.defaultGroupId }
    }
    await route.fulfill({ json: { message: '设置已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: state.data.items, total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  const body = content.locator('.material-library-dialog-body')
  const grid = content.getByRole('group', { name: '本库的子素材库', exact: true })
  const lastChild = content.getByRole('button', { name: '打开素材库 待整理子库 85', exact: true })
  await expect(lastChild).toHaveCount(0)
  await content.getByRole('button', { name: '继续显示子素材库', exact: true }).click()
  await expect(lastChild).toHaveCount(1)
  await lastChild.scrollIntoViewIfNeeded()
  await expect(lastChild).toBeInViewport()
  const parentScroll = await grid.evaluate((element) => element.scrollTop)
  expect(parentScroll).toBeGreaterThan(0)
  await lastChild.click()
  await expect(content.locator('.material-library-dialog-header strong')).toHaveText('待整理子库 85')
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0)
  await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBe(0)
  await content.getByRole('button', { name: '返回父库', exact: true }).click()
  await expect(content.locator('.material-library-dialog-header strong')).toHaveText('包含多页子库的父库')
  await expect(lastChild).toHaveCount(1)
  await expect(grid.locator('.material-library-card')).toHaveCount(85)
  await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBe(parentScroll)
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0)
  await expect(content.getByRole('button', { name: '新建子素材库', exact: true })).toBeInViewport()
})