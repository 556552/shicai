import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const createdAt = '2026-10-27 10:00:00'

async function openQuoteManager(context: BrowserContext, page: Page) {
  const failedAssets: string[] = []
  page.on('requestfailed', (request) => {
    if (/\.(?:svg|png)(?:\?|$)/.test(request.url())) failedAssets.push(request.url())
  })
  page.on('response', (response) => {
    if (response.status() >= 400 && /\.(?:svg|png)(?:\?|$)/.test(response.url())) failedAssets.push(response.url())
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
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
    { id: 1, name: '默认语录库', itemCount: 2, createdAt, updatedAt: createdAt },
    { id: 2, name: '远端语录库', itemCount: 1, createdAt, updatedAt: createdAt },
  ]
  const quotes = [1, 2, 3].map((id) => ({
    id, groupId: id === 3 ? 2 : 1, revision: 1,
    value: id === 3 ? '仅在远端分页中出现的语录' : `保持专注与持续复习 ${id}`,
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
  await expect(dialog.locator('.quote-item-row')).toHaveCount(2)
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

test('G11 desktop preserves the Figma dialog and collapsed composer geometry', async ({ context, page }, testInfo) => {
  const { dialog, failedAssets } = await openQuoteManager(context, page)
  const layout = await dialog.evaluate((root) => {
    const manager = root.querySelector<HTMLElement>('.quote-manager')!
    const header = root.querySelector<HTMLElement>('.quote-manager-header')!
    const sidebar = root.querySelector<HTMLElement>('.quote-group-panel')!
    const composer = root.querySelector<HTMLElement>('.quote-add-disclosure')!
    const box = manager.getBoundingClientRect()
    return { width: box.width, height: box.height, left: box.left, top: box.top,
      header: header.getBoundingClientRect().height, sidebar: sidebar.getBoundingClientRect().width,
      composer: composer.getBoundingClientRect().height, open: composer.hasAttribute('open') }
  })
  await page.screenshot({ path: testInfo.outputPath('G11-desktop-1440.png'), animations: 'disabled' })
  expect(layout).toEqual({ width: 1120, height: 780, left: 160, top: 110,
    header: 83, sidebar: 296, composer: 44, open: false })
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