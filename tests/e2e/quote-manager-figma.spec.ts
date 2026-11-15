import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const createdAt = '2026-10-27 10:00:00'

async function openQuoteManager(context: BrowserContext, page: Page, quoteCount = 3, reducedMotion: 'reduce' | 'no-preference' = 'reduce', quoteText = '') {
  const failedAssets: string[] = []
  page.on('requestfailed', (request) => {
    if (/\.(?:svg|png)(?:\?|$)/.test(request.url())) failedAssets.push(request.url())
  })
  page.on('response', (response) => {
    if (response.status() >= 400 && /\.(?:svg|png)(?:\?|$)/.test(response.url())) failedAssets.push(response.url())
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion })
  await mockFeedbackApp(context)
  await context.addInitScript(() => {
    localStorage.setItem('random-token-studio-workspace-module', 'generator')
    localStorage.setItem('random-token-studio:quote-spotlight:v1', JSON.stringify({
      fixedQuoteId: null, mode: 'daily', selectedGroupId: 1, updatedAt: null, visibility: 'auto',
    }))
  })
  const loaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const data = await (await loaded).json()
  // 公共桩的首轮懒模块先完成读取，随后重载不打断尚在下载的顶栏模块。
  await page.waitForLoadState('networkidle')
  const groups = [
    { id: 1, name: '默认语录库', itemCount: quoteCount - 1, createdAt, updatedAt: createdAt },
    { id: 2, name: '远端语录库', itemCount: 1, createdAt, updatedAt: createdAt },
  ]
  const quotes = Array.from({ length: quoteCount }, (_, index) => index + 1).map((id) => ({
    id, groupId: id === 3 ? 2 : 1, revision: 1,
    value: quoteText || (id === 3 ? '仅在远端分页中出现的语录' : `保持专注与持续复习 ${id}`),
    tags: [] as string[], enabled: true, weight: 1, pinned: false, clickCount: 0,
    lastClickedAt: null, createdAt, updatedAt: createdAt,
  }))
  data.quoteGroups = groups
  // 目录已有第二库；首屏缓存刻意不含第二库，不能靠缓存判断该库是否为空。
  data.quoteItems = quotes.filter((quote) => quote.groupId === 1)
  data.quoteItemsTotal = quotes.length
  data.quoteItemsTruncated = true
  const writes: Array<{ command: string; payload: Record<string, unknown> }> = []
  const queries: Array<Record<string, unknown>> = []
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop() ?? ''
    const payload = (route.request().postData() ? route.request().postDataJSON() : {}) as Record<string, unknown>
    let response: unknown
    if (command === 'load_app_data' || command === 'save_app_settings') {
      if (command === 'save_app_settings') Object.assign(data.settings, payload.settings)
      response = data
    } else if (command === 'load_app_resources') {
      const slices: Record<string, unknown> = {
        materials: { activeGroupId: data.activeGroupId, groups: data.groups, categories: data.categories, items: data.items, materialPage: data.materialPage },
        quotes: { quoteGroups: groups, quoteItems: data.quoteItems, quoteItemsTotal: quotes.length, quoteItemsTruncated: true },
        settings: { settings: data.settings, presets: data.presets },
        history: { history: data.history, historyPage: data.historyPage },
        memory: { memory: data.memory }, tags: { tagStats: [] },
      }
      const resources = (payload.resources ?? Object.keys(slices)) as string[]
      response = { resources: Object.fromEntries(resources.map((key) => [key, slices[key]])),
        versions: Object.fromEntries(resources.map((key) => [key, 1])) }
    } else if (command === 'load_quote_page') {
      queries.push(payload)
      const groupItems = quotes.filter((quote) => quote.groupId === Number(payload.groupId))
      const term = String(payload.searchTerm ?? '').toLowerCase()
      const items = groupItems.filter((quote) => !term || quote.value.toLowerCase().includes(term))
      response = { items, total: items.length, groupTotal: groupItems.length,
        enabledCount: groupItems.length, totalWeight: groupItems.length, pinnedCount: 0, tags: [],
        offset: 0, limit: Number(payload.limit ?? 120), hasMore: false }
    } else if (command === 'pick_quote_spotlight') {
      // 第二库不通过顶栏缓存回填，让本用例持续验证分页与首屏缓存的区别。
      response = Number(payload.groupId) === 1 ? quotes[0] : null
    } else if (command === 'save_quote_spotlight_preference') {
      response = payload.preference
    } else if (command === 'create_quote_group') {
      writes.push({ command, payload })
      groups.push({ id: Math.max(...groups.map((group) => group.id)) + 1,
        name: String(payload.name), itemCount: 0, createdAt, updatedAt: createdAt })
      response = { message: '已创建语录库', data }
    } else if (command === 'rename_quote_group') {
      writes.push({ command, payload })
      const group = groups.find((entry) => entry.id === Number(payload.id))
      if (group) group.name = String(payload.name)
      response = { message: '语录库已重命名', data }
    } else {
      await route.fallback()
      return
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('toolbar', { name: '全局操作', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.locator('.topbar-more-menu').getByRole('button', { name: '语录管理', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '随机语录管理', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.quote-item-row').first()).toBeVisible()
  if (quoteCount === 3) await expect(dialog.locator('.quote-item-row')).toHaveCount(2)
  await stableLayout(page)
  return { data, dialog, queries, writes, failedAssets }
}

async function stableLayout(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
  })
}

async function expectComposingEnterIgnored(field: Locator, writes: unknown[], count: number) {
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    await field.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', ...composing })
    // 无副作用事件给一次浏览器回合，避免请求稍后到达而形成假通过。
    await field.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    expect(writes).toHaveLength(count)
    await expect(field).toBeVisible()
  }
}

test('G11 desktop fits short libraries while preserving composer and reading space', async ({ context, page }, testInfo) => {
  const { dialog, failedAssets } = await openQuoteManager(context, page)
  const layout = await dialog.evaluate((root) => {
    const manager = root.querySelector<HTMLElement>('.quote-manager')!
    const header = root.querySelector<HTMLElement>('.quote-manager-header')!
    const sidebar = root.querySelector<HTMLElement>('.quote-group-panel')!
    const composer = root.querySelector<HTMLElement>('.quote-add-disclosure')!
    const box = manager.getBoundingClientRect()
    return { width: box.width, height: box.height, left: box.left, top: box.top,
      header: header.getBoundingClientRect().height, sidebar: sidebar.getBoundingClientRect().width,
      composer: composer.getBoundingClientRect().height, open: composer.hasAttribute('open'),
      listGap: root.querySelector('.quote-item-list')!.getBoundingClientRect().bottom - [...root.querySelectorAll('.quote-item-row')].at(-1)!.getBoundingClientRect().bottom,
      sidebarGap: sidebar.getBoundingClientRect().bottom - [...sidebar.querySelectorAll('.quote-group-row')].at(-1)!.getBoundingClientRect().bottom }
  })
  await page.screenshot({ path: testInfo.outputPath('G11-desktop-1440.png'), animations: 'disabled' })
  expect(layout).toMatchObject({ width: 1120, left: 160, header: 83, sidebar: 296, composer: 44, open: false })
  expect(layout.height).toBeLessThanOrEqual(780)
  expect(layout.listGap, 'short lists retain reading space without an empty dialog shell').toBeLessThanOrEqual(96)
  expect(layout.sidebarGap, 'library sidebar follows its rows').toBeLessThanOrEqual(32)
  const assets = await dialog.evaluate((root) => {
    const close = root.querySelector<HTMLElement>('.quote-manager-header .native-asset-icon')!
    const summary = root.querySelector<HTMLElement>('.quote-add-disclosure > summary .native-asset-icon')!
    const track = root.querySelector<HTMLElement>('.quote-item-row .native-switch-track')!
    const asset = (element: HTMLElement) => {
      const box = element.getBoundingClientRect()
      return { width: box.width, height: box.height, mask: getComputedStyle(element).maskImage !== 'none' }
    }
    const switchBox = track.getBoundingClientRect()
    const image = getComputedStyle(track, '::after')
    return { close: asset(close), summary: asset(summary), track: [switchBox.width, switchBox.height],
      image: [image.width, image.height, image.backgroundImage !== 'none'] }
  })
  expect(assets).toEqual({ close: { width: 18, height: 18, mask: true },
    summary: { width: 16, height: 16, mask: true }, track: [42, 24], image: ['43px', '26px', true] })
  expect(failedAssets).toEqual([])
  const sections = await dialog.evaluate((root) => Object.fromEntries(
    ['.quote-editor-head', '.quote-add-disclosure', '.quote-list-tools', '.quote-item-row', '.quote-list-tools .search-box']
      .map((selector) => {
        const box = root.querySelector(selector)!.getBoundingClientRect()
        return [selector, { x: box.x, y: box.y, width: box.width, height: box.height }]
      }),
  ))
  await testInfo.attach('G11-layout-metrics', { body: JSON.stringify({ layout, assets, sections }), contentType: 'application/json' })
})

test('G11 group creation and renaming ignore IME confirmation and submit normal Enter', async ({ context, page }) => {
  const { dialog, writes } = await openQuoteManager(context, page)
  const create = dialog.getByRole('textbox', { name: '新语录库', exact: true })
  await create.fill('中文测试库')
  await expectComposingEnterIgnored(create, writes, 0)
  await create.press('Enter')
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toEqual({ command: 'create_quote_group', payload: { name: '中文测试库', materialGroupId: 1 } })
  const row = dialog.locator('.quote-group-row').filter({ hasText: '中文测试库' })
  await expect(row).toBeVisible()
  await row.getByTitle('重命名', { exact: true }).click()
  const rename = dialog.getByRole('textbox', { name: '语录库名称', exact: true })
  await rename.fill('中文重命名库')
  await expectComposingEnterIgnored(rename, writes, 1)
  await rename.press('Enter')
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1]).toEqual({ command: 'rename_quote_group', payload: { id: 3, name: '中文重命名库', materialGroupId: 1 } })
  await expect(dialog.locator('.quote-group-row').filter({ hasText: '中文重命名库' })).toBeVisible()
})

test('G11 remote library offers a reset after an empty paginated search', async ({ context, page }, testInfo) => {
  const { data, dialog, queries } = await openQuoteManager(context, page)
  expect(data.quoteItems.some((quote: { groupId: number }) => quote.groupId === 2)).toBe(false)
  await dialog.locator('.quote-group-row').filter({ hasText: '远端语录库' }).locator('.quote-group-main').click()
  await expect(dialog.locator('.quote-item-row')).toHaveCount(1)
  const search = dialog.getByPlaceholder('搜索语录')
  await search.fill('不存在的内容')
  await expect(dialog.getByText('当前没有匹配语录', { exact: true })).toBeVisible()
  await expect.poll(() => queries.some((query) => query.groupId === 2 && query.searchTerm === '不存在的内容')).toBe(true)
  await stableLayout(page)
  await page.screenshot({ path: testInfo.outputPath('G11-remote-empty-search.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: '重置筛选', exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(dialog.locator('.quote-item-row')).toHaveCount(1)
  await expect(dialog.getByText('仅在远端分页中出现的语录', { exact: true })).toBeVisible()
})

test('G11 narrow screen keeps the library, filters and composer controls within the viewport', async ({ context, page }, testInfo) => {
  const { dialog } = await openQuoteManager(context, page)
  await page.setViewportSize({ width: 390, height: 844 })
  await dialog.locator('.quote-add-disclosure > summary').click()
  const composer = dialog.locator('.quote-add-disclosure')
  await expect(composer).toHaveAttribute('open', '')
  await stableLayout(page)
  const geometry = await dialog.evaluate((root) => {
    const issues: string[] = []
    const manager = root.querySelector<HTMLElement>('.quote-manager')!
    const selector = '.quote-manager-header button, .group-create input, .group-create button, .quote-group-main, .quote-list-tools input, .quote-list-tools select, .quote-list-tools button, .quote-add-content textarea, .quote-add-content button, .quote-add-content select'
    const controls = [...root.querySelectorAll<HTMLElement>(selector)]
    const boxes = controls.map((control) => ({ control, box: control.getBoundingClientRect() }))
    const viewport = innerWidth
    for (const { control, box } of boxes) {
      if (!box.width || !box.height) continue
      if (box.left < -1 || box.right > viewport + 1) issues.push(`${control.getAttribute('aria-label') || control.getAttribute('title') || control.tagName} lies outside viewport: ${box.left}..${box.right}`)
    }
    if (manager.scrollWidth > manager.clientWidth + 1) issues.push('manager has horizontal overflow')
    if (document.documentElement.scrollWidth > viewport + 1) issues.push('page has horizontal overflow')
    const horizontal = (selector: string) => {
      const box = root.querySelector(selector)!.getBoundingClientRect()
      return { left: box.left, right: box.right, width: box.width }
    }
    return { issues, sidebar: horizontal('.quote-group-panel'), editor: horizontal('.quote-editor-panel') }
  })
  await page.screenshot({ path: testInfo.outputPath('G11-mobile-390.png'), animations: 'disabled' })
  expect(geometry.issues).toEqual([])
  expect(geometry.sidebar).toEqual(geometry.editor)
  const lastControl = composer.getByRole('button', { name: '保存语录', exact: true })
  await lastControl.scrollIntoViewIfNeeded()
  await expect(lastControl).toBeInViewport()
  await expect(dialog.getByRole('button', { name: '关闭语录管理', exact: true })).toBeVisible()
})

test('quote filters and inline editing retain readable controls at enlarged text sizes', async ({ context, page }, testInfo) => {
  const { dialog } = await openQuoteManager(context, page)
  const row = dialog.locator('.quote-item-row').first()
  await row.getByTitle('更多语录操作', { exact: true }).click()
  await page.getByRole('menuitem', { name: '编辑语录', exact: true }).click()
  const field = row.getByRole('textbox', { name: '语录内容', exact: true })
  await field.fill('单行编辑')
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const size of [16, 32]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`
        document.documentElement.dataset.theme = size === 32 ? 'dark' : 'light'
      }, size)
      // 等候字体与尺寸落定，检查真实文本框行框和原生选择器的溢出。
      await expect.poll(() => dialog.evaluate((root) => {
        const field = root.querySelector<HTMLTextAreaElement>('.quote-edit-value')!
        const style = getComputedStyle(field)
        const issues: string[] = []
        if (field.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) < parseFloat(style.lineHeight)) issues.push('textarea line is clipped')
        for (const select of root.querySelectorAll<HTMLSelectElement>('.quote-list-tools select')) {
          if (select.scrollWidth > select.clientWidth + 1) issues.push(`select is clipped: ${select.value}`)
        }
        const bounds = field.getBoundingClientRect()
        if (bounds.left < 0 || bounds.right > innerWidth) issues.push('editor is outside viewport')
        return issues
      })).toEqual([])
      const minimum = width === 320 ? 44 * size / 16 : Math.max(36, 28 * size / 16)
      await expect.poll(() => row.getByTitle('保存', { exact: true }).evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(minimum)
      const save = row.getByTitle('保存', { exact: true })
      await expect(save.locator('svg')).toHaveCSS('color', await save.evaluate((button) => getComputedStyle(button).color))
      await field.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath(`quote-edit-${width}-${size}.png`) })
    }
  }
  await row.getByTitle('取消', { exact: true }).click()
  await expect(row).toContainText('保持专注与持续复习 1')
  await dialog.getByRole('button', { name: '关闭语录管理', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('virtual quote rows keep editing and the final item reachable after text scaling', async ({ context, page }, testInfo) => {
  const { dialog } = await openQuoteManager(context, page, 120)
  const list = dialog.locator('.quote-item-list.virtualized')
  const row = list.locator('.quote-item-row').first()
  await expect(row).toHaveCSS('height', '104px')
  await page.setViewportSize({ width: 320, height: 844 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await row.scrollIntoViewIfNeeded()
  await row.getByTitle('更多语录操作', { exact: true }).click()
  await page.getByRole('menuitem', { name: '编辑语录', exact: true }).click()
  await expect.poll(() => row.evaluate((element) => {
    const outer = element.getBoundingClientRect()
    return [...element.querySelectorAll<HTMLElement>('textarea, .quote-edit-weight input, .row-actions button')].flatMap((control) => {
      const box = control.getBoundingClientRect()
      return box.left >= outer.left && box.right <= outer.right && box.top >= outer.top && box.bottom <= outer.bottom ? [] : [`${control.getAttribute('aria-label')}: ${JSON.stringify({ outer: outer.toJSON(), control: box.toJSON() })}`]
    })
  })).toEqual([])
  await row.screenshot({ path: testInfo.outputPath('quote-virtual-editor-320-32.png') })
  await row.getByTitle('取消', { exact: true }).click()
  await expect(row.locator('.quote-edit-form')).toHaveCount(0)
  // 实际滚到分页尾部，确认虚拟占位采用新行高，既不全量挂载也不留下空白尾部。
  await list.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(list.locator('[data-quote-id="120"]')).toBeVisible()
  expect(await list.locator('.quote-item-row').count()).toBeLessThan(119)
  const finalRow = list.locator('[data-quote-id="120"]')
  await finalRow.getByTitle('更多语录操作', { exact: true }).click()
  await page.getByRole('menuitem', { name: '编辑语录', exact: true }).click()
  const finalField = finalRow.getByRole('textbox', { name: '语录内容', exact: true })
  // 输入操作前先验证焦点，避免 fill() 自己聚焦而掩盖虚拟窗口卸载。
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(finalField).toBeFocused()
  await finalField.fill('尾项编辑保持焦点')
  await expect(finalField).toBeFocused()
  await expect(finalField).toHaveValue('尾项编辑保持焦点')
  await finalRow.getByTitle('取消', { exact: true }).click()
  await expect(finalRow).toContainText('保持专注与持续复习 120')
  await expect(finalRow).toBeInViewport()
})

test('virtual quote spacers match layout height after the opening animation', async ({ context, page }) => {
  const { dialog, data } = await openQuoteManager(context, page, 120, 'no-preference')
  await dialog.locator('.quote-manager').evaluate((manager) => Promise.all(manager.getAnimations().map((animation) => animation.finished)))
  // 变换动画不改变布局高度，结束后占位必须仍对应完整的行高与外边距。
  await expect.poll(() => dialog.locator('.quote-item-list.virtualized').evaluate((list, total) => {
    const rows = [...list.querySelectorAll<HTMLElement>('.quote-item-row')]
    const row = rows[0]
    const style = getComputedStyle(row)
    const stride = row.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom) + (parseFloat(getComputedStyle(list).rowGap) || 0)
    const spacer = list.querySelector<HTMLElement>('.list-virtual-spacer')!
    return Math.abs(parseFloat(spacer.style.height) - (total - rows.length) * stride)
  }, data.quoteItems.length)).toBeLessThan(0.1)
})

test('long quote rows keep their final actions inside the scrollable list in mobile landscape', async ({ context, page }, info) => {
  const quote = '长语录保留完整正文，通过编辑继续阅读并调整内容。'.repeat(30) + '【正文结束】'
  const { dialog } = await openQuoteManager(context, page, 3, 'reduce', quote)
  const row = dialog.locator('.quote-item-row').last()
  for (const [width, height, size] of [[667, 375, 16], [844, 390, 16], [320, 844, 32]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await document.fonts.ready }, size)
    const action = row.getByTitle('更多语录操作', { exact: true })
    await action.scrollIntoViewIfNeeded()
    // 行内操作属于卡片自身，不能溢出网格行后被底栏截断。
    await expect.poll(() => row.evaluate(element => {
      const box = element.getBoundingClientRect()
      return Math.max(...[...element.querySelectorAll('.row-actions button')].map(button => button.getBoundingClientRect().bottom - box.bottom))
    })).toBeLessThanOrEqual(1)
    await action.click()
    await page.getByRole('menuitem', { name: '编辑语录', exact: true }).click()
    await expect(row.getByRole('textbox', { name: '语录内容', exact: true })).toHaveValue(quote)
    const cancel = row.getByTitle('取消', { exact: true })
    await cancel.click({ trial: true })
    await expect(cancel).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath(`long-quote-${width}-${size}.png`) })
    await cancel.click()
  }
})