import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const createdAt = '2026-11-03 10:00:00'
const groupName = '每日灵感' + 'LongLibraryName'.repeat(7)
const longTag = 'LongReference'.repeat(8)

async function openFixture(context: BrowserContext, page: Page, withQuote = true) {
  const items = [1, 2, 3].map(id => ({ id, groupId: 1, itemType: 'text', title: null, value: `第 ${id} 条结果`, tags: [], enabled: true, weight: 1, assetCount: 0, contentHash: `result-${id}`, createdAt, updatedAt: createdAt }))
  const quote = { id: 1, groupId: 1, value: '保持专注，给重要的事情留出时间。', tags: [longTag], enabled: true, weight: 1, pinned: false, clickCount: 0, lastClickedAt: null, createdAt, updatedAt: createdAt }
  await mockFeedbackApp(context, { data: { items, quoteGroups: withQuote ? [{ id: 1, name: groupName, itemCount: 1, createdAt, updatedAt: createdAt }] : [], quoteItems: withQuote ? [quote] : [] } })
  await context.addInitScript(() => {
    localStorage.setItem('random-token-studio-workspace-module', 'generator')
    localStorage.setItem('random-token-studio:quote-spotlight:v1', JSON.stringify({ fixedQuoteId: null, mode: 'daily', selectedGroupId: 1, updatedAt: null, visibility: 'auto' }))
  })
  await page.route('**/api/pick_quote_spotlight', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(withQuote ? quote : null) }))
  await page.route('**/api/save_quote_spotlight_preference', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(route.request().postDataJSON().preference) }))
  await page.route('**/api/load_material_page', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items, total: items.length, limit: 60, offset: 0, hasMore: false }) }))
  await page.route('**/api/load_items_for_groups', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(items) }))
  await page.route('**/api/save_generation_history', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1 }) }))
  await page.route('**/api/load_history_detail', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }))
  await page.route('**/api/pick_background_asset', route => route.fulfill({ contentType: 'application/json', body: 'null' }))
  await page.route('**/api/generate_random_selection', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    selections: items.map(item => ({ id: item.id, groupId: 1, uniqueKey: item.contentHash, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 })),
    values: items.map(item => item.value), itemIds: items.map(item => item.id),
    meta: { engine: 'server', algorithm: 'fixture', generatedAt: createdAt, rng: 'seeded', allowRepeat: true, weightMode: 'itemWeight', fairnessMode: 'off', excludeScope: 'material', mixedMode: false, candidateCount: 3, uniqueCandidateCount: 3, sourceGroupCount: 1, seed: 'result-quote-ui', excludePreviousResult: false, poolHash: 'fixture', poolSnapshot: { sampleSize: 3, truncatedCount: 0, totalEffectiveWeight: 3, items: [] } },
  }) }))
  const appLoaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  let persistedData = await (await appLoaded).json()
  // 本用例会修改展示设置，保存和随后刷新都返回已保存值，避免夹具把新值回滚。
  await page.route('**/api/save_app_settings', route => {
    persistedData = { ...persistedData, settings: { ...persistedData.settings, ...route.request().postDataJSON().settings } }
    return route.fulfill({ json: persistedData })
  })
  await page.route('**/api/load_app_data', route => route.fulfill({ json: persistedData }))
  await expect(page.getByTestId('generation-submit')).toBeVisible({ timeout: 20_000 })
  await page.waitForLoadState('networkidle')
}

// 先测首次打开，避免字号/窗口重排掩盖 WebKit 原生菜单造成的横向滚动。
test('quote detail keeps long labels and mode controls inside enlarged narrow sheets', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openFixture(context, page)
  const trigger = page.locator('[data-quote-action="detail"]')
  await trigger.click()
  const content = page.locator('.quote-detail-content')
  await expect(content).toBeVisible()
  for (const width of [390, 320, 1440]) for (const fontSize of [16, 32]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) }, fontSize)
    // 原生 popover 在切换桌面/Sheet 边界时可关闭；从原入口重新打开对应形态。
    if (!await content.isVisible()) await trigger.click()
    await expect(content.locator('blockquote')).toHaveCSS('font-size', `${fontSize * 1.25}px`)
    const bounds = await content.evaluate(root => {
      const body = root.closest('.native-sheet-body') ?? root.parentElement!
      const tag = root.querySelector('.quote-detail-tags span')!
      const mode = root.querySelector('.native-segmented')!
      body.scrollLeft = 150
      return { bodyHeight: body.clientHeight, scrollLeft: body.scrollLeft, bodyScrollWidth: body.scrollWidth, bodyWidth: body.clientWidth,
        tagWidth: tag.getBoundingClientRect().width, tagScrollWidth: tag.scrollWidth, modeWidth: mode.getBoundingClientRect().width, modeScrollWidth: mode.scrollWidth,
        clippedLabels: [...mode.querySelectorAll('button span')].some(label => label.scrollWidth > label.clientWidth + 1) }
    })
    expect(bounds.bodyHeight).toBeGreaterThan(0)
    expect(bounds.scrollLeft, `${width}px / ${fontSize}px`).toBe(0)
    expect(bounds.bodyScrollWidth).toBeLessThanOrEqual(bounds.bodyWidth + 1)
    expect(bounds.tagScrollWidth).toBeLessThanOrEqual(bounds.tagWidth + 1)
    expect(bounds.modeScrollWidth).toBeLessThanOrEqual(bounds.modeWidth + 1)
    expect(bounds.clippedLabels).toBe(false)
  }
  await page.setViewportSize({ width: 320, height: 844 })
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  if (!await content.isVisible()) await trigger.click()
  const mode = content.getByRole('radiogroup', { name: '语录展示方式' })
  await mode.getByRole('radio', { name: '今日', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(mode.getByRole('radio', { name: '随机', exact: true })).toHaveAttribute('aria-checked', 'true')
  const density = content.getByRole('combobox', { name: '顶栏语录密度', exact: true })
  await density.selectOption('compact')
  await density.focus()
  expect(await density.evaluate(node => getComputedStyle(node).boxShadow)).not.toBe('none')
  await page.screenshot({ path: info.outputPath('quote-detail-large.png') })
  await page.keyboard.press('Escape')
  await expect(content).toBeHidden()
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(content).toBeVisible()
  await page.locator('.quote-detail-sheet > .native-sheet-header').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(content).toBeHidden()
})

// 标记保留独立焦点入口，正文与触控槽位不能互相遮挡。
test('result marks expose complete touch targets and respond to keyboard at large text', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openFixture(context, page, false)
  await page.getByTestId('generation-submit').click()
  await expect(page.getByTestId('generation-results').locator('.media-result-box')).toBeVisible()
  const noticeClose = page.locator('.system-status-notice').getByTitle('关闭')
  if (await noticeClose.isVisible()) await noticeClose.click()
  await page.getByTestId('generation-fullscreen').click()
  const fullscreen = page.locator('.result-fullscreen')
  const mark = fullscreen.locator('.result-mark-toggle').first()
  await expect(mark).toBeVisible()
  for (const width of [390, 320]) for (const fontSize of [16, 32]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) }, fontSize)
    const bounds = await mark.evaluate(button => {
      const card = button.closest('.media-result-card')!
      const box = button.getBoundingClientRect()
      const cb = card.getBoundingClientRect()
      return { width: box.width, height: box.height, inside: box.left >= cb.left && box.right <= cb.right && box.bottom <= cb.bottom,
        contentBottom: Math.max(...[...card.children].filter(child => child !== button && !child.matches('.display-card-menu-anchor')).map(child => child.getBoundingClientRect().bottom)), markerTop: box.top }
    })
    expect(bounds.height).toBeGreaterThanOrEqual((info.project.use.hasTouch ? 44 : 28) * fontSize / 16)
    expect(bounds.width).toBeGreaterThanOrEqual(44)
    expect(bounds.inside).toBe(true)
    expect(bounds.contentBottom).toBeLessThanOrEqual(bounds.markerTop)
  }
  await mark.focus()
  await page.keyboard.press('Space')
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('1')
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await mark.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('result-mark-large.png') })
  await fullscreen.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(fullscreen).toBeHidden()
  await page.getByTestId('generation-fullscreen').click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
})

// 工具条保留完整控件宽度；空间不足时滚动，Tab 应自动带回当前操作。
test('fullscreen toolbar keeps controls separate and keyboard reachable while scrolling', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openFixture(context, page, false)
  await page.getByTestId('generation-submit').click()
  await expect(page.getByTestId('generation-results').locator('.media-result-box')).toBeVisible()
  const noticeClose = page.locator('.system-status-notice').getByTitle('关闭')
  if (await noticeClose.isVisible()) await noticeClose.click()
  await page.getByTestId('generation-fullscreen').click()
  const toolbar = page.getByRole('toolbar', { name: '结果预览工具栏', exact: true })
  const layout = toolbar.getByRole('combobox', { name: '每行展示数量', exact: true })
  await layout.selectOption('50')
  const more = toolbar.getByRole('button', { name: '更多结果操作', exact: true })
  // 窄屏三个常用操作不横滚，标题和数量不被工具条遮盖，原设置仍可用。
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await more.focus()
    await expect(layout).toBeHidden()
    await expect(toolbar.getByRole('button')).toHaveCount(3)
    await expect.poll(() => toolbar.evaluate(root => {
      const summary = root.previousElementSibling!.getBoundingClientRect()
      const box = root.getBoundingClientRect()
      return summary.right <= box.left && root.scrollWidth <= root.clientWidth + 1 && box.right <= innerWidth
    })).toBe(true)
    await page.screenshot({ path: info.outputPath(`fullscreen-toolbar-${width}.png`) })
    await more.click()
    await expect(layout).toHaveValue('50')
    await layout.selectOption('compact')
    await expect(layout).toHaveValue('compact')
    await layout.selectOption('50')
    const extension = toolbar.getByRole('button', { name: '浏览器扩展：未连接' })
    await extension.focus()
    await extension.press('Enter')
    await expect(toolbar.getByRole('group', { name: '浏览器扩展控制' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(extension).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(layout).toBeHidden()
  }
  // 桌面工具条仍支持在空间受限时滚动到焦点。
  for (const width of [1440, 320]) for (const fontSize of [16, 32]) {
    await page.setViewportSize({ width: Math.max(1024, width), height: 900 })
    await toolbar.evaluate((root, size) => { root.style.maxWidth = `${size}px` }, width)
    await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))) }, fontSize)
    await layout.focus()
    const geometry = await toolbar.evaluate(root => {
      const box = root.getBoundingClientRect()
      const controls = [...root.querySelectorAll('select,button')].filter(node => !node.closest('.native-popover')).map(node => node.matches('select') ? node.closest('label')! : node)
      const boxes = controls.map(node => node.getBoundingClientRect())
      const select = root.querySelector('select')!
      const selectBox = select.getBoundingClientRect()
      const labelBox = select.closest('label')!.getBoundingClientRect()
      return { width: box.width, height: box.height, viewport: innerWidth, right: box.right, scrollWidth: root.scrollWidth, clientWidth: root.clientWidth,
        overlap: boxes.some((a, i) => boxes.slice(i + 1).some(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)),
        outsideVertically: boxes.some(child => child.top < box.top - 1 || child.bottom > box.bottom + 1),
        minimumWidth: Math.min(...boxes.map(child => child.width)), minimumHeight: Math.min(...boxes.map(child => child.height)), selectInside: selectBox.left >= labelBox.left - 1 && selectBox.right <= labelBox.right + 1 }
    })
    expect(geometry.overlap).toBe(false)
    expect(geometry.outsideVertically).toBe(false)
    expect(geometry.selectInside).toBe(true)
    expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1)
    if (info.project.use.hasTouch) {
      expect(geometry.minimumHeight).toBeGreaterThanOrEqual(44)
      expect(geometry.minimumWidth).toBeGreaterThanOrEqual(44)
    }
    if (width === 1440 && fontSize === 16 && !info.project.use.hasTouch) expect(geometry.height).toBe(48)
  }
  expect(await toolbar.evaluate(root => root.scrollWidth > root.clientWidth)).toBe(true)
  await layout.focus()
  const toolbarActions = ['复制结果', '浏览器扩展：未连接', '更多结果操作', '关闭全屏预览']
  for (const name of toolbarActions) {
    await page.keyboard.press('Tab')
    const button = toolbar.getByRole('button', { name, exact: true })
    await expect(button).toBeFocused()
    await expect.poll(() => button.evaluate(node => {
      const root = node.closest('.result-fullscreen-toolbar')!
      const box = root.getBoundingClientRect()
      const control = node.getBoundingClientRect()
      return control.left >= box.left - 1 && control.right <= box.right + 1 && control.top >= box.top - 1 && control.bottom <= box.bottom + 1
    }), { message: name }).toBe(true)
  }
  expect(await toolbar.evaluate(root => root.scrollLeft)).toBeGreaterThan(0)
  await page.screenshot({ path: info.outputPath('fullscreen-toolbar-large.png') })
  for (let index = 0; index < toolbarActions.length; index++) await page.keyboard.press('Shift+Tab')
  await expect(layout).toBeFocused()
  await layout.selectOption('compact')
  await expect(layout).toHaveValue('compact')
  await more.focus()
  await page.keyboard.press('Enter')
  const menu = page.getByRole('group', { name: '更多结果操作', exact: true })
  await expect(menu).toBeVisible()
  // 展示设置与背景工具同样在菜单中，Tab逐项经过当前可用操作后仍可到达导出。
  const menuActions = menu.locator('button:not(:disabled):not([tabindex="-1"])')
  for (let index = 0; index < await menuActions.count(); index++) {
    await page.keyboard.press('Tab')
    await expect(menuActions.nth(index)).toBeFocused()
  }
  await expect(menu.getByRole('button', { name: '导出', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(more).toBeFocused()
  await expect(toolbar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(toolbar).toBeHidden()
})