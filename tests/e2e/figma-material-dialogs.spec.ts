import { expect, test, type Locator, type Page } from '@playwright/test'
import { resolvedCssLength } from './css-length'

const createdAt = '2026-10-26 10:00:00'

function fixture(theme: 'light' | 'dark') {
  const groups = [1, 2].map((id) => ({ id, name: id === 1 ? '学习方法与复习' : '英语词汇', description: '', categoryId: null as number | null, itemCount: id === 1 ? 2 : 0, enabledCount: id === 1 ? 2 : 0, createdAt, updatedAt: createdAt }))
  const items = [1, 2].map((id) => ({ id, groupId: 1, itemType: 'text', title: null, value: `练习素材 ${id}`, tags: [] as string[], enabled: true, weight: 1, revision: 1, assetCount: 0, contentHash: null, createdAt, updatedAt: createdAt }))
  return {
    activeGroupId: 1, dbConfig: { driver: 'sqlite', database: 'dialog_fixture', path: '/tmp/dialog-fixture.sqlite3', host: '', user: '', password: '', port: 0 },
    status: { ok: true, message: '设计验收' }, groups, items,
    categories: [{ id: 11, name: '学习分类', parentId: null, sortOrder: 0, createdAt, updatedAt: createdAt }],
    materialPage: { total: 2, limit: 60, offset: 0, hasMore: false },
    history: [], historyPage: { total: 0, limit: 60, offset: 0, hasMore: false }, presets: [], tagStats: [],
    quoteGroups: [{ id: 1, name: '默认语录库', itemCount: 0, createdAt, updatedAt: createdAt }], quoteItems: [],
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { totalPlans: 0, totalReviews: 0, reviewedCount: 0, pendingCount: 0, dueCount: 0, overdueCount: 0, todayDueCount: 0, leechCount: 0, recallRate: 0, completionRate: 0, shouldNotify: false, notificationDate: '', notificationText: '' } },
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, resultDisplayMode: 'auto', resultDensity: 'standard', theme, language: 'zh-CN', memoryEnabled: false, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryMaxDailyReviews: 50, memoryDesiredRetention: 0.9 },
  }
}

async function openApp(page: Page, theme: 'light' | 'dark') {
  const data = fixture(theme)
  const writes: Array<{ command: string; payload: Record<string, unknown> }> = []
  const queries: Array<Record<string, unknown>> = []
  await page.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop() ?? ''
    const payload = (route.request().postData() ? route.request().postDataJSON() : {}) as Record<string, unknown>
    let response: unknown = { message: '已完成', data }
    if (command === 'access_status') response = { required: false, authenticated: true }
    if (command === 'load_app_data') {
      if (typeof payload.groupId === 'number') data.activeGroupId = payload.groupId
      response = data
    }
    if (command === 'save_app_settings') {
      Object.assign(data.settings, payload.settings)
      data.activeGroupId = data.settings.defaultGroupId
      response = data
    }
    if (command === 'load_material_page') {
      queries.push(payload)
      const items = data.items.filter((item) => item.groupId === Number(payload.groupId ?? data.activeGroupId))
      response = { items, total: items.length, limit: 60, offset: 0, hasMore: false }
    }
    if (command === 'load_items_for_groups') response = data.items
    if (command === 'load_app_resources') {
      const slices: Record<string, unknown> = { materials: { activeGroupId: data.activeGroupId, groups: data.groups, categories: data.categories, items: data.items, materialPage: data.materialPage }, settings: { settings: data.settings, presets: [] }, tags: { tagStats: [] }, quotes: { quoteGroups: data.quoteGroups, quoteItems: [], quoteItemsTotal: 0, quoteItemsTruncated: false }, history: { history: [], historyPage: data.historyPage }, memory: { memory: data.memory } }
      const names = payload.resources as string[] | undefined
      response = { resources: Object.fromEntries((names ?? Object.keys(slices)).filter((name) => name in slices).map((name) => [name, slices[name]])), versions: Object.fromEntries(Object.keys(slices).map((name) => [name, 1])) }
    }
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command)) response = []
    if (command === 'load_workflow_launcher_state') response = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'first-run', onboardingVersion: 1 }
    if (command === 'load_learning_overview') response = { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: {} }
    if (command === 'load_history_page' || command === 'load_tag_center') response = { items: [], tags: [], total: 0, hasMore: false }
    if (command === 'load_quote_page') response = { items: [], total: 0, groupTotal: 0, offset: 0, limit: 100, hasMore: false, enabledCount: 0, totalWeight: 0, pinnedCount: 0, tags: [] }
    if (command === 'list_background_assets') response = { items: [], total: 0, limit: 60, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') response = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'create_group') {
      writes.push({ command, payload })
      const id = data.groups.length + 1
      data.groups.push({ id, name: String(payload.name), description: String(payload.description ?? ''), categoryId: payload.categoryId as number | null, itemCount: 0, enabledCount: 0, createdAt, updatedAt: createdAt })
      data.activeGroupId = id
    }
    if (command === 'update_item') {
      writes.push({ command, payload })
      const item = data.items.find((entry) => entry.id === payload.id)
      if (item) { item.value = String(payload.value); item.revision += 1 }
    }
    if (command === 'move_items') {
      writes.push({ command, payload })
      for (const item of data.items) if ((payload.ids as number[]).includes(item.id)) item.groupId = Number(payload.targetGroupId)
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.material-library-page')).toBeVisible()
  await page.waitForLoadState('networkidle')
  return { data, writes, queries }
}

async function checkDialog(dialog: Locator, width: number, desktopWidth: number) {
  await expect(dialog).toBeVisible()
  const metrics = await dialog.evaluate((element, controlHeight) => {
    const box = element.getBoundingClientRect()
    const header = element.querySelector<HTMLElement>('.native-dialog-header')!
    const input = element.querySelector<HTMLElement>('input, select, textarea')!
    const note = element.querySelector<HTMLElement>('.workspace-dialog-note .native-asset-icon')
    const footer = element.querySelector<HTMLElement>('.native-dialog-footer')!.getBoundingClientRect()
    return { width: box.width, height: box.height, left: box.left, right: box.right, bottom: box.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight,
      headerHeight: header.getBoundingClientRect().height,
      naturalHeaderHeight: Math.max(...[...header.children].map(child => child.getBoundingClientRect().height)) + parseFloat(getComputedStyle(header).paddingTop) + parseFloat(getComputedStyle(header).paddingBottom) + parseFloat(getComputedStyle(header).borderBottomWidth),
      bodyHeight: element.querySelector('.native-dialog-body')!.clientHeight, bodyContentHeight: element.querySelector('.native-dialog-body')!.scrollHeight,
      fieldPadding: [...element.querySelectorAll('.dialog-form-fields > label')].map(field => getComputedStyle(field).paddingBottom), titleSize: getComputedStyle(header.querySelector('h2')!).fontSize,
      inputSize: getComputedStyle(input).fontSize, inputHeight: input.getBoundingClientRect().height,
      controlHeight, footerTop: footer.top, footerBottom: footer.bottom,
      note: note ? { width: note.getBoundingClientRect().width, height: note.getBoundingClientRect().height, loaded: getComputedStyle(note).maskImage.startsWith('url('), followsText: getComputedStyle(note).backgroundColor === getComputedStyle(note.parentElement!).color } : null }
  }, await resolvedCssLength(dialog.page(), '--apple-control-height'))
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth)
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight)
  await expect(dialog.locator('.native-dialog-header')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toHaveCount(1)
  expect(metrics.footerBottom).toBeLessThanOrEqual(metrics.bottom)
  expect(metrics.footerTop).toBeGreaterThanOrEqual(0)
  if (width > 1024) {
    expect(metrics.width).toBe(desktopWidth)
    // 高度由真实字段决定；按钮紧随内容，不再保留固定表单空壳或虚构提示槽。
    expect(metrics.bottom - metrics.footerBottom).toBeLessThanOrEqual(1)
    expect(metrics.headerHeight).toBeCloseTo(metrics.naturalHeaderHeight, 0)
    expect(metrics.bodyContentHeight).toBeLessThanOrEqual(metrics.bodyHeight + 1)
    expect(metrics.fieldPadding.every(value => value === '0px')).toBe(true)
    expect(metrics.titleSize).toBe('20px')
    expect(metrics.inputHeight).toBe(metrics.controlHeight)
  } else {
    expect(metrics.width).toBe(width)
    expect(Number.parseFloat(metrics.inputSize)).toBeGreaterThanOrEqual(16)
  }
  if (metrics.note) expect(metrics.note).toEqual({ width: 14, height: 14, loaded: true, followsText: true })
}

for (const theme of ['light', 'dark'] as const) for (const width of [1440, 390]) {
  test(`Figma material forms ${theme} ${width} preserve description and dynamic bulk actions`, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    const { writes } = await openApp(page, theme)
    const screenshot = async (kind: string) => {
      if (process.env.FIGMA_IMPLEMENTATION_ARTIFACTS) await page.screenshot({ path: `${process.env.FIGMA_IMPLEMENTATION_ARTIFACTS}/${kind}-${theme}-${width}-${browserName}.png` })
    }
    await page.getByRole('button', { name: '新建素材库', exact: true }).click()
    const create = page.getByRole('dialog', { name: '创建素材库', exact: true })
    await create.getByRole('textbox', { name: '新素材库名称' }).fill('学习笔记')
    await create.getByRole('textbox', { name: '说明（可选）', exact: true }).fill('收集日常阅读与练习中的学习笔记。')
    await create.getByRole('combobox', { name: '新素材库所属分类' }).selectOption('11')
    await checkDialog(create, width, 560)
    await screenshot('create')
    await create.getByRole('button', { name: '创建并打开', exact: true }).click()
    await expect(create).toHaveCount(0)
    expect(writes.find((write) => write.command === 'create_group')?.payload).toMatchObject({ name: '学习笔记', categoryId: 11, description: '收集日常阅读与练习中的学习笔记。' })
    await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
    await expect(page.locator('[data-material-group-id="3"]')).toContainText('收集日常阅读与练习中的学习笔记。')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('[data-material-group-id="3"]')).toContainText('收集日常阅读与练习中的学习笔记。')
    await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
    await page.waitForLoadState('networkidle')
    const library = page.locator('.material-library-dialog')
    const selected = library.getByRole('checkbox', { name: '选择素材' })
    await selected.nth(0).check()
    await selected.nth(1).check()
    await library.getByRole('button', { name: '编辑标签', exact: true }).click()
    const tag = page.getByRole('dialog', { name: '批量编辑标签', exact: true })
    await tag.getByRole('textbox', { name: '要添加的标签' }).fill('学习方法、复习')
    await expect(tag.getByRole('textbox', { name: '处理方式' })).toHaveValue('添加到已有标签')
    await expect(tag).toContainText('将修改所选2条素材的标签。')
    await checkDialog(tag, width, 640)
    await screenshot('tags')
    await tag.getByRole('button', { name: '取消', exact: true }).click()
    await expect(tag).toHaveCount(0)
    expect(writes.filter((write) => write.command === 'update_item')).toHaveLength(0)
    await library.getByRole('button', { name: '移动到其他库', exact: true }).click()
    const move = page.getByRole('dialog', { name: '移动素材', exact: true })
    await move.getByRole('combobox', { name: '目标素材库' }).selectOption('2')
    await expect(move.getByRole('button', { name: '确认移动', exact: true })).toHaveText('移动2条素材')
    await checkDialog(move, width, 640)
    await screenshot('move')
    await move.getByRole('button', { name: '取消', exact: true }).click()
    await expect(selected.nth(0)).toBeChecked()
    await expect(selected.nth(1)).toBeChecked()
    expect(writes.filter((write) => write.command === 'move_items')).toHaveLength(0)
  })
}

test('Figma bulk tags persist every entered tag with one mutation per selected text', async ({ page }) => {
  const { data, writes } = await openApp(page, 'light')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.waitForLoadState('networkidle')
  const library = page.locator('.material-library-dialog')
  const selected = library.getByRole('checkbox', { name: '选择素材' })
  await selected.nth(0).check()
  await selected.nth(1).check()
  await library.getByRole('button', { name: '编辑标签', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '批量编辑标签', exact: true })
  await dialog.getByRole('textbox', { name: '要添加的标签' }).fill('学习方法、复习')
  await dialog.getByRole('button', { name: '保存标签', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes.filter((write) => write.command === 'update_item')).toHaveLength(2)
  expect(data.items.every((item) => item.value.includes('#学习方法') && item.value.includes('#复习'))).toBe(true)
})

test('Figma time range sends a real query and clear restores all time', async ({ page }) => {
  const { queries } = await openApp(page, 'light')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.waitForLoadState('networkidle')
  await page.locator('.material-library-dialog').getByRole('button', { name: /^筛选与库操作/ }).click()
  // 手机使用Sheet、桌面使用Dialog，两种容器共享同一筛选内容与查询契约。
  const filter = page.locator('.material-filter-content')
  await expect(filter.getByRole('combobox', { name: '时间范围' })).toHaveValue('all')
  await filter.getByRole('combobox', { name: '时间范围' }).selectOption('30')
  await expect.poll(() => queries.at(-1)?.createdWithinDays).toBe(30)
  await filter.getByRole('button', { name: '清空', exact: true }).click()
  await expect(filter.getByRole('combobox', { name: '时间范围' })).toHaveValue('all')
  await expect.poll(() => queries.at(-1)?.createdWithinDays).toBeUndefined()
})

test('recycle confirmation keeps scaled header and actions reachable', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { data } = await openApp(page, 'light')
  const deletes: Array<Record<string, unknown>> = []
  await page.route('**/api/batch_delete_items', async route => {
    deletes.push(route.request().postDataJSON())
    await route.fulfill({ json: { message: '已移入回收站', data } })
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog')
  await library.getByRole('checkbox', { name: '选择素材', exact: true }).first().check()
  const trigger = library.getByRole('button', { name: '移入回收站', exact: true })
  await trigger.click()
  const dialog = page.locator('.material-recycle-confirmation')
  for (const width of [320, 390]) for (const size of [16, 32]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = size === 32 ? 'dark' : 'light' }, size)
    await expect(page.locator('html')).toHaveCSS('font-size', `${size}px`)
    expect(await dialog.evaluate(root => {
      const header = root.querySelector('.native-dialog-header')!.getBoundingClientRect()
      const body = root.querySelector('.native-dialog-body')!
      return body.scrollWidth <= body.clientWidth + 1 && [...root.querySelectorAll('.native-dialog-header > *')].every(element => element.getBoundingClientRect().bottom <= header.bottom + 1)
    })).toBe(true)
    await dialog.getByRole('button', { name: '保留素材', exact: true }).click({ trial: true })
    await dialog.getByRole('button', { name: '移入回收站（1条）', exact: true }).click({ trial: true })
    await page.screenshot({ path: testInfo.outputPath(`recycle-${width}-${size}.png`) })
  }
  await dialog.getByRole('button', { name: '保留素材', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(deletes).toHaveLength(0)
  await trigger.click()
  await dialog.getByRole('button', { name: '移入回收站（1条）', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(deletes).toEqual([{ ids: [1], groupId: 1 }])
})

test('library deletion keeps ordinary confirmation footer inside the scaled dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApp(page, 'light')
  await page.locator('[data-material-group-id="1"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除素材库', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '删除素材库', exact: true })
  for (const width of [320, 390]) for (const size of [16, 32]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = size === 32 ? 'dark' : 'light' }, size)
    await expect(page.locator('html')).toHaveCSS('font-size', `${size}px`)
    expect(await dialog.evaluate(root => ['.native-dialog-header', '.native-dialog-footer'].every(selector => {
      const region = root.querySelector(selector)!
      const box = region.getBoundingClientRect()
      return [...region.querySelectorAll('button')].every(button => { const target = button.getBoundingClientRect(); return target.left >= box.left && target.right <= box.right && target.bottom <= box.bottom })
    }))).toBe(true)
    await dialog.getByRole('button', { name: '删除', exact: true }).click({ trial: true })
    await dialog.getByRole('button', { name: '取消', exact: true }).click({ trial: true })
  }
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('[data-material-group-id="1"]')).toBeVisible()
})