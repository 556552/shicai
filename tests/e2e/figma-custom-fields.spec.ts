import { expect, test, type Page } from '@playwright/test'
import { resolvedCssLength } from './css-length'
import type { MaterialFieldSchema } from '../../src/customFields'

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

async function openApp(page: Page, theme: 'light' | 'dark', fieldSchema?: MaterialFieldSchema) {
  const data = fixture(theme)
  if (fieldSchema) {
    Object.assign(data.groups[0], { fieldSchema })
    data.items[0].itemType = 'mixed'
  }
  const writes: Array<{ command: string; payload: Record<string, unknown> }> = []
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
      const items = data.items.filter((item) => item.groupId === Number(payload.groupId ?? data.activeGroupId))
      response = { items, total: items.length, limit: 60, offset: 0, hasMore: false }
    }
    if (command === 'load_items_for_groups') response = data.items
    if (command === 'get_material_detail') response = { item: data.items[0], assets: [] }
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
    if (['save_group_field_schema', 'add_items_with_fields', 'update_complex_item'].includes(command)) writes.push({ command, payload })
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.material-library-page')).toBeVisible()
  await page.waitForLoadState('networkidle')
  return { writes }
}


for (const { width, theme } of [{ width: 1440, theme: 'light' }, { width: 390, theme: 'dark' }] as const) {
  test(`Figma custom fields ${theme} ${width} preserve editable drafts and save all fields`, async ({ page, hasTouch }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    const { writes } = await openApp(page, theme)
    await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
    await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
    await page.locator('.material-filter-advanced > summary').click()
    await page.getByRole('button', { name: '自定义字段', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '学习方法与复习 自定义字段', exact: true })
    const form = dialog.locator('.custom-fields-dialog')
    await expect(dialog).toBeVisible()
    const geometry = await form.evaluate((element) => {
      const box = element.getBoundingClientRect()
      return { width: box.width, height: box.height, left: box.left, right: box.right,
        header: element.querySelector('.native-dialog-header')!.getBoundingClientRect().height,
        footer: element.querySelector('.native-dialog-footer')!.getBoundingClientRect().height }
    })
    // 触屏即使采用桌面宽度，44px 操作加两侧 16px 留白仍须保留。
    expect(geometry).toMatchObject(width === 1440 ? { width: 960, height: 820, header: 83, footer: hasTouch ? 76 : 68 } : { width, height: 1000 })
    expect(geometry.left).toBeGreaterThanOrEqual(0)
    expect(geometry.right).toBeLessThanOrEqual(width)
    const emptyIcon = dialog.locator('.custom-field-empty-icon')
    await expect(emptyIcon).toBeVisible()
    expect(await emptyIcon.evaluate((element) => ({ width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height, mask: getComputedStyle(element).maskImage }))).toMatchObject({ width: 24, height: 24, mask: expect.stringMatching(/^url\(/) })
    await dialog.locator('.custom-fields-toolbar').getByRole('button', { name: '添加字段', exact: true }).click()
    await dialog.locator('.custom-fields-toolbar').getByRole('button', { name: '添加字段', exact: true }).click()
    const fields = dialog.locator('.custom-field-card')
    await expect(fields).toHaveCount(2)
    const firstName = fields.nth(0).getByRole('textbox', { name: '字段名', exact: true })
    await firstName.fill('')
    await expect(fields).toHaveCount(2)
    await expect(firstName).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByRole('button', { name: '保存字段配置', exact: true })).toBeDisabled()
    await firstName.fill('难度')
    await fields.nth(1).getByRole('textbox', { name: '字段名', exact: true }).fill('难度')
    await expect(fields).toHaveCount(2)
    await expect(dialog.getByRole('alert')).toContainText('字段名不能为空或重复')
    await fields.nth(1).getByRole('textbox', { name: '字段名', exact: true }).fill('预计时长')
    await fields.nth(0).getByRole('combobox', { name: '类型', exact: true }).selectOption('single_select')
    const options = fields.nth(0).getByRole('textbox', { name: '选项（逗号分隔）', exact: true })
    await options.pressSequentially('简单, 普通, 困难')
    await expect(options).toHaveValue('简单, 普通, 困难')
    const aliases = fields.nth(0).getByRole('textbox', { name: '导入别名（逗号分隔）', exact: true })
    await aliases.pressSequentially('难度等级, level')
    await expect(aliases).toHaveValue('难度等级, level')
    await fields.nth(1).getByRole('combobox', { name: '类型', exact: true }).selectOption('formula')
    const formula = fields.nth(1).getByRole('textbox', { name: '公式（用 {字段名} 引用）', exact: true })
    await formula.pressSequentially('{数量} * {单次时长} ')
    await expect(formula).toHaveValue('{数量} * {单次时长} ')
    const template = dialog.getByRole('textbox', { name: '展示模板', exact: true })
    await template.fill('{内容} ')
    await expect(template).toHaveValue('{内容} ')
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await dialog.locator('.custom-fields-scroll').evaluate((element) => { element.scrollTop = 0 })
    if (process.env.FIGMA_IMPLEMENTATION_ARTIFACTS) await page.screenshot({ path: `${process.env.FIGMA_IMPLEMENTATION_ARTIFACTS}/custom-fields-${theme}-${width}.png` })
    const inputGeometry = await firstName.evaluate((element, controlHeight) => ({ height: element.getBoundingClientRect().height, controlHeight }), await resolvedCssLength(page, '--apple-control-height'))
    expect(inputGeometry.height).toBe(width === 1440 ? inputGeometry.controlHeight : 44)
    await dialog.getByRole('button', { name: '保存字段配置', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    const schema = writes.find((write) => write.command === 'save_group_field_schema')?.payload.fieldSchema as { fields: Array<Record<string, unknown>>; displayTemplate: string }
    expect(schema.fields).toHaveLength(2)
    expect(schema.fields[0]).toMatchObject({ name: '难度', type: 'single_select', options: ['简单', '普通', '困难'], importAliases: ['难度等级', 'level'] })
    expect(schema.fields[1]).toMatchObject({ name: '预计时长', type: 'formula', formula: '{数量} * {单次时长}' })
    expect(schema.fields[0]).not.toHaveProperty('optionsText')
    expect(schema.displayTemplate).toBe('{内容}')
  })
}

test('Figma custom field mapping survives import failure and retries the same file', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { writes } = await openApp(page, 'light')
  let attempts = 0
  await page.route('**/api/add_items_with_fields', async (route) => {
    attempts += 1
    if (attempts === 1) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '导入暂时失败，请重试' }) })
    await route.fallback()
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
  await page.locator('.material-filter-advanced > summary').click()
  await page.getByRole('button', { name: '自定义字段', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '学习方法与复习 自定义字段', exact: true })
  await dialog.locator('input[type=file]').setInputFiles({ name: '空清单.csv', mimeType: 'text/csv', buffer: Buffer.from('题目,标题') })
  await expect(dialog.getByRole('alert')).toHaveText('文件中没有可导入的数据')
  await dialog.locator('input[type=file]').setInputFiles({ name: '学习清单.csv', mimeType: 'text/csv', buffer: Buffer.from('题目,标题,分值\n主动回忆,复习,2') })
  const mapping = dialog.locator('.custom-field-import-panel')
  await expect(mapping).toContainText('学习清单.csv · 1 行')
  const contentMapping = mapping.getByRole('combobox', { name: '题目', exact: true })
  await contentMapping.selectOption('value')
  await mapping.getByRole('combobox', { name: '标题', exact: true }).selectOption('title')
  await mapping.getByRole('combobox', { name: '分值', exact: true }).selectOption('weight')
  if (process.env.FIGMA_IMPLEMENTATION_ARTIFACTS) await page.screenshot({ path: `${process.env.FIGMA_IMPLEMENTATION_ARTIFACTS}/custom-fields-mapping.png` })
  await mapping.getByRole('button', { name: '导入 1 行', exact: true }).click()
  await expect.poll(() => attempts).toBe(1)
  await expect(mapping).toBeVisible()
  await expect(contentMapping).toHaveValue('value')
  await expect(mapping.getByRole('button', { name: '导入 1 行', exact: true })).toBeEnabled()
  await mapping.getByRole('button', { name: '导入 1 行', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(attempts).toBe(2)
  expect(writes.find((write) => write.command === 'add_items_with_fields')?.payload.entries).toEqual([expect.objectContaining({ value: '主动回忆', title: '复习', weight: 2 })])
})

test('custom field file parsing keeps the dialog and draft when Escape is pressed', async ({ page }) => {
  await openApp(page, 'light')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
  await page.locator('.material-filter-advanced > summary').click()
  await page.getByRole('button', { name: '自定义字段', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '学习方法与复习 自定义字段', exact: true })
  await dialog.locator('.custom-fields-toolbar').getByRole('button', { name: '添加字段', exact: true }).click()
  await dialog.getByRole('textbox', { name: '字段名', exact: true }).fill('保留字段')
  await page.evaluate(() => {
    const readText = File.prototype.text
    File.prototype.text = async function () {
      if (this.name === '延迟清单.csv') await new Promise<void>((resolve) => {
        Object.assign(window, { releaseCustomFieldFile: resolve })
      })
      return readText.call(this)
    }
  })
  await dialog.locator('input[type=file]').setInputFiles({ name: '延迟清单.csv', mimeType: 'text/csv', buffer: Buffer.from('内容\n主动回忆') })
  await expect(dialog).toHaveAttribute('data-dialog-busy', 'true')
  await expect(dialog.getByRole('textbox', { name: '字段名', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(dialog).not.toHaveClass(/closing/)
  await page.evaluate(() => (window as Window & { releaseCustomFieldFile: () => void }).releaseCustomFieldFile())
  await expect(dialog.locator('.custom-field-import-panel')).toContainText('延迟清单.csv · 1 行')
  await expect(dialog).toHaveAttribute('aria-busy', 'false')
  await expect(dialog.getByRole('textbox', { name: '字段名', exact: true })).toHaveValue('保留字段')
})

// 标题与固定操作区域必须容纳放大的内容，表单继续独立滚动和保存。
test('custom fields scale their header and footer while preserving save and close', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { writes } = await openApp(page, 'light')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
  await page.locator('.material-filter-advanced > summary').click()
  const opener = page.getByRole('button', { name: '自定义字段', exact: true })
  await opener.click()
  const dialog = page.locator('.custom-fields-dialog')
  await dialog.locator('.custom-fields-toolbar').getByRole('button', { name: '添加字段', exact: true }).click()
  await dialog.getByRole('textbox', { name: '字段名', exact: true }).fill('复习难度')
  for (const width of [1440, 390, 320]) for (const fontSize of [16, 32]) for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(({ fontSize, theme }) => { document.documentElement.style.fontSize = `${fontSize}px`; document.documentElement.dataset.theme = theme }, { fontSize, theme })
    const primaryColor = theme === 'dark' ? 'rgb(245, 245, 247)' : 'rgb(29, 29, 31)'
    await expect(dialog.locator('.custom-field-section-heading strong').first()).toHaveCSS('color', primaryColor)
    const geometry = await dialog.evaluate(root => {
      const clipped = [...root.querySelectorAll('.native-dialog-header,.native-dialog-footer,.custom-fields-toolbar')].flatMap(group => {
        const bounds = group.getBoundingClientRect()
        return [...group.children].filter(node => { const box = node.getBoundingClientRect(); return box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1 || box.left < bounds.left - 1 || box.right > bounds.right + 1 }).map(node => node.textContent)
      })
      const scroll = root.querySelector('.custom-fields-scroll')!
      return { clipped, header: root.querySelector('.native-dialog-header')!.getBoundingClientRect().height,
        footer: root.querySelector('.native-dialog-footer')!.getBoundingClientRect().height,
        bottom: root.querySelector('.native-dialog-footer')!.getBoundingClientRect().bottom,
        scrollHeight: scroll.clientHeight, scrolls: getComputedStyle(scroll).overflowY,
        overflow: root.scrollWidth > root.clientWidth || root.getBoundingClientRect().right > innerWidth + 1 }
    })
    expect(geometry.clipped, `${width}px / ${fontSize}px`).toEqual([])
    expect(geometry.bottom).toBeLessThanOrEqual(845)
    expect(geometry.scrollHeight).toBeGreaterThan(0)
    expect(geometry.scrolls).toBe('auto')
    expect(geometry.overflow).toBe(false)
    if (width === 1440 && fontSize === 16 && !info.project.use.hasTouch) expect(geometry).toMatchObject({ header: 83, footer: 68 })
    if (width === 320 && fontSize === 32) await page.screenshot({ path: info.outputPath(`fields-large-${theme}.png`) })
  }
  await dialog.getByRole('button', { name: '保存字段配置', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(writes.find(write => write.command === 'save_group_field_schema')?.payload.fieldSchema).toMatchObject({ fields: [expect.objectContaining({ name: '复习难度' })] })
  if (!await page.locator('.material-library-dialog').isVisible()) await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
  await page.locator('.material-filter-advanced > summary').click()
  await opener.click()
  await dialog.locator('.native-dialog-header').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
})

// 冷启动直接编辑素材，不能依赖此前打开过字段配置来获得表单样式。
test('custom field values load their layout and keep relation selection usable at large text', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { writes } = await openApp(page, 'light', { version: 1, fields: [
    { id: 'review', name: '复习笔记', type: 'text' },
    { id: 'difficulty', name: '难度', type: 'single_select', options: ['普通', '困难'] },
    { id: 'related', name: '相关材料', type: 'relation' },
  ] })
  const targetName = '关联素材' + 'Reference'.repeat(12)
  await page.route('**/api/search_material_relation_targets', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify([{ id: 9, title: targetName, groupId: 2, groupName: '英语词汇', itemType: 'text', valuePreview: '练习' }]) }))
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog')
  await library.getByRole('button', { name: '更多素材操作', exact: true }).first().click()
  await library.getByRole('group', { name: '素材操作', exact: true }).getByRole('button', { name: '编辑', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '编辑复杂素材', exact: true })
  await expect(editor.getByLabel('素材标题', { exact: true })).toBeEnabled()
  const fields = editor.locator('.custom-field-values-editor')
  await expect(fields).toHaveCSS('display', 'grid')
  const target = fields.getByRole('group', { name: '相关材料', exact: true }).getByRole('button')
  await expect(target).toHaveAttribute('aria-pressed', 'false')
  await fields.getByRole('textbox', { name: '复习笔记', exact: true }).fill('保持关联选择与笔记')
  await fields.getByRole('combobox', { name: '难度', exact: true }).selectOption('困难')
  for (const width of [1440, 320]) for (const fontSize of [16, 32]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await new Promise(requestAnimationFrame) }, fontSize)
    const layout = await fields.evaluate(root => {
      const box = root.getBoundingClientRect()
      const target = root.querySelector('.material-relation-target')!
      const targetBox = target.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(target.querySelector('strong')!)
      return { width: box.width, scrollWidth: root.scrollWidth,
        columns: getComputedStyle(root).gridTemplateColumns.split(/\s+/).length,
        clippedText: [...range.getClientRects()].some(line => line.left < targetBox.left || line.right > targetBox.right),
        controls: [...root.querySelectorAll('input,select,button')].map(control => ({ width: control.getBoundingClientRect().width, height: control.getBoundingClientRect().height })) }
    })
    expect(layout.scrollWidth, `${width}/${fontSize}`).toBeLessThanOrEqual(layout.width + 1)
    expect(layout.columns).toBe(width === 1440 ? 2 : 1)
    expect(layout.clippedText).toBe(false)
    expect(layout.controls.every(control => control.width > 0 && control.width <= layout.width + 1)).toBe(true)
    if (info.project.use.hasTouch || width === 320) expect(layout.controls.every(control => control.height >= 44)).toBe(true)
  }
  await target.click()
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  const chip = fields.getByRole('button', { name: `移除关联：${targetName}`, exact: true })
  await expect(chip).toBeVisible()
  expect(await chip.evaluate(button => button.scrollWidth <= button.clientWidth + 1)).toBe(true)
  await fields.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('field-values-large.png') })
  await chip.click()
  await expect(target).toHaveAttribute('aria-pressed', 'false')
  await target.focus()
  await page.keyboard.press('Space')
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  await fields.getByRole('textbox', { name: '相关材料：搜索要关联的素材', exact: true }).fill('Reference')
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editor).toBeHidden()
  expect(writes.find(write => write.command === 'update_complex_item')?.payload.customFields).toMatchObject({ review: '保持关联选择与笔记', difficulty: '困难', related: [9] })
})

// 超长外部文件名/列名和错误空态必须由内容撑开，映射操作仍可完整完成。
test('custom field import errors and long mapping labels remain inside the form', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { writes } = await openApp(page, 'dark')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
  await page.locator('.material-filter-advanced > summary').click()
  await page.getByRole('button', { name: '自定义字段', exact: true }).click()
  const dialog = page.locator('.custom-fields-dialog')
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await dialog.locator('input[type=file]').setInputFiles({ name: '空清单.csv', mimeType: 'text/csv', buffer: Buffer.from('题目,标题') })
  await expect(dialog.getByRole('alert')).toHaveText('文件中没有可导入的数据')
  const emptyBounds = await dialog.locator('.native-empty-state').evaluate(root => {
    const bounds = root.getBoundingClientRect()
    return { height: bounds.height, children: [...root.children].map(child => ({ top: child.getBoundingClientRect().top - bounds.top, bottom: child.getBoundingClientRect().bottom - bounds.top })) }
  })
  expect(emptyBounds.children.every(child => child.top >= 0 && child.bottom <= emptyBounds.height + 1)).toBe(true)
  await page.screenshot({ path: info.outputPath('field-import-empty.png') })
  const header = 'Reference'.repeat(12)
  await dialog.locator('input[type=file]').setInputFiles({ name: header + '.csv', mimeType: 'text/csv', buffer: Buffer.from(`${header},标题\n主动回忆,复习`) })
  const mapping = dialog.locator('.custom-field-import-panel')
  await expect(mapping).toBeVisible()
  const mappingBounds = await mapping.evaluate(root => ({ width: root.getBoundingClientRect().width, scrollWidth: root.scrollWidth }))
  expect(mappingBounds.scrollWidth).toBeLessThanOrEqual(mappingBounds.width + 1)
  await mapping.getByRole('combobox', { name: header, exact: true }).selectOption('value')
  await mapping.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('field-mapping-long.png') })
  await mapping.getByRole('button', { name: '导入 1 行', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(writes.find(write => write.command === 'add_items_with_fields')?.payload.entries).toEqual([expect.objectContaining({ value: '主动回忆', title: '复习' })])
})


// 筛选沿用原生输入与选择框，大字号和触屏下仍可输入、排序及分组。
test('custom field filters retain their values on narrow screens with enlarged text', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApp(page, 'dark', { version: 1, fields: [{ id: 'difficulty', name: '难度', type: 'single_select', options: ['普通', '困难'] }] })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('button', { name: '筛选与库操作', exact: false }).click()
  await page.locator('.material-filter-advanced > summary').click()
  await page.evaluate(async () => { document.documentElement.style.fontSize = '32px'; await new Promise(requestAnimationFrame) })
  const filter = page.getByTitle('自定义字段筛选', { exact: true })
  const sort = page.getByTitle('自定义字段排序', { exact: true })
  const group = page.getByTitle('自定义字段分组', { exact: true })
  await filter.fill('难度=困难')
  await sort.selectOption('difficulty:asc')
  await group.selectOption('difficulty')
  await expect(filter).toHaveValue('难度=困难')
  await expect(sort).toHaveValue('difficulty:asc')
  await expect(group).toHaveValue('difficulty')
  for (const control of [filter, sort, group]) {
    await control.scrollIntoViewIfNeeded()
    const box = await control.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(320)
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
  await page.screenshot({ path: info.outputPath('field-filters-large.png') })
})