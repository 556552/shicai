import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

// 几何验收读取静态设计尺寸，避免采到弹簧入场的中间缩放值。
test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }) })

function backgroundAsset(id: number, bound = false) {
  const title = `背景 ${id}`
  const image = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="864" height="230"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#141d32"/><stop offset=".5" stop-color="#23425b"/><stop offset="1" stop-color="#523346"/></linearGradient></defs><path fill="url(#a)" d="M0 0h864v230H0z"/></svg>')}`
  return { id, title, fileName: `${title}.svg`, mimeType: 'image/svg+xml', fileSize: 2048, contentHash: `background-figma-${id}`, palette: { primary: '#d60017', secondary: '#6e6e73', accent: '#f1f1f3', surface: '#ffffff' }, tags: [], enabled: true, weight: 1, motionPreset: 'soft', effectBeat: bound ? 12 : null, effectScene: bound ? 'boss' : '', url: image, thumbnailUrl: image, createdAt: null, updatedAt: null }
}

async function mockBackgrounds(context: BrowserContext, count = 3) {
  await mockFeedbackApp(context)
  const assets = Array.from({ length: count }, (_, index) => backgroundAsset(index + 1, count > 60 && index === 1))
  const state = { failed: false, assets }
  await context.route('**/api/list_background_assets', async (route) => {
    if (state.failed) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '背景服务暂时无法连接' }) })
    const payload = route.request().postDataJSON() as Record<string, unknown>
    const query = (payload?.payload ?? payload) as { searchTerm?: string }
    const items = state.assets.filter((asset) => !query.searchTerm || asset.title.includes(query.searchTerm))
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items, total: items.length, limit: 80, offset: 0, hasMore: false, summary: { total: state.assets.length, enabledCount: state.assets.length, disabledCount: 0, totalWeight: state.assets.length } }) })
  })
  await context.route('**/api/pick_background_asset', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(state.assets[0] ?? null) }))
  return state
}

async function openBackgrounds(page: Page) {
  await page.goto('/')
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  if (page.viewportSize()!.width < 1024) {
    await page.locator('.topbar-more-anchor > button').click()
    await page.locator('.topbar-more-menu').getByRole('button', { name: '设置', exact: true }).click()
  } else await page.getByLabel('打开设置', { exact: true }).click()
  await page.getByRole('radio', { name: '个性化', exact: true }).click()
  await page.locator('.background-workspace-page').getByRole('button', { name: '管理背景库', exact: true }).click()
  await expect(page.locator('.background-library-backdrop')).toBeVisible()
}

test('background library and detail retain their Figma geometry and reachable actions', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockBackgrounds(context)
  await openBackgrounds(page)
  const panel = page.locator('.background-library-panel')
  const geometry = await panel.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const filters = [...element.querySelectorAll('.background-library-filter')].map((field) => field.getBoundingClientRect().width)
    const cardElement = element.querySelector('.background-library-card')!
    const card = cardElement.getBoundingClientRect()
    const cardBottomSpace = card.bottom - cardElement.querySelector('.background-library-card-actions')!.getBoundingClientRect().bottom
    const cardPadding = Number.parseFloat(getComputedStyle(cardElement).paddingBottom)
    const image = element.querySelector('.background-library-preview')!.getBoundingClientRect()
    const glyph = element.querySelector('.background-dialog-close-glyph')!.getBoundingClientRect()
    return { x: box.x, y: box.y, width: box.width, height: box.height, filters, card: [card.width, card.height], cardBottomSpace, cardPadding, image: [image.width, image.height], glyph: [glyph.width, glyph.height] }
  })
  expect(geometry).toMatchObject({ x: 40, y: 40, width: 1360, height: 920, glyph: [18, 18] })
  expect(geometry.filters).toHaveLength(4)
  expect(Math.max(...geometry.filters) - Math.min(...geometry.filters)).toBeLessThan(1)
  // 图片与触控尺寸保持原样，操作区以下只留卡片内边距。
  const coarsePointer = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  expect(geometry.card[0]).toBe(432)
  expect(geometry.cardBottomSpace).toBeCloseTo(geometry.cardPadding, 0)
  expect(geometry.image).toEqual([408, 140])
  await panel.screenshot({ path: testInfo.outputPath('background-library.png') })
  const card = panel.locator('.background-library-card').first()
  const actionHeights = await card.locator('.background-library-card-actions button').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height))
  expect(Math.min(...actionHeights)).toBeGreaterThanOrEqual(coarsePointer ? 44 : 28)
  await card.getByRole('button', { name: '查看详情', exact: true }).click()
  const detail = page.locator('.background-detail-dialog')
  await expect(detail).toBeVisible()
  await expect.poll(async () => Math.round((await detail.boundingBox())!.width)).toBe(920)
  const details = await detail.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const preview = element.querySelector('.background-detail-preview')!.getBoundingClientRect()
    const section = element.querySelector('.background-detail-section')!.getBoundingClientRect()
    const swatch = element.querySelector('.background-library-palette span')!.getBoundingClientRect()
    return { width: box.width, height: box.height, preview: [preview.width, preview.height], noOverlap: section.top >= preview.bottom, swatch: [swatch.width, swatch.height] }
  })
  expect(details).toEqual({ width: 920, height: 860, preview: [888, 280], noOverlap: true, swatch: [56, 36] })
  await detail.screenshot({ path: testInfo.outputPath('background-detail.png') })
  await detail.getByRole('button', { name: '设为当前', exact: true }).click()
  await expect(detail.getByRole('button', { name: '当前背景', exact: true })).toBeDisabled()
  await detail.getByRole('button', { name: '完成', exact: true }).click()
  await expect(detail).toBeHidden()
  await expect(card.getByText('当前', { exact: true })).toBeVisible()
  expect((await card.boundingBox())!.height).toBe(geometry.card[1])
  await card.getByRole('button', { name: '更多背景操作', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: '删除背景', exact: true })).toBeVisible()
  await expect.poll(() => page.getByRole('menu').evaluate((element) => element.getBoundingClientRect().width)).toBe(260)
  await page.keyboard.press('Escape')
  await card.getByRole('button', { name: '绑定为点击特效素材', exact: true }).click()
  const binding = panel.locator('.background-library-binding')
  await expect(binding).toBeVisible()
  const fields = await binding.locator('.background-library-effect-fields label').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))
  expect(fields).toHaveLength(3)
  expect(Math.max(...fields) - Math.min(...fields)).toBeLessThan(1)
  await page.getByRole('dialog', { name: '图片背景库 · 点击特效绑定', exact: true }).getByRole('button', { name: '返回背景库', exact: true }).click()
  await expect(card).toBeVisible()
  await page.getByRole('button', { name: '关闭背景库', exact: true }).click()
  const home = page.locator('.background-workspace-page')
  const metrics = await home.locator('.background-workspace-summary > span').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))
  expect(metrics).toHaveLength(4)
  expect(Math.max(...metrics) - Math.min(...metrics)).toBeLessThan(1)
  await home.screenshot({ path: testInfo.outputPath('background-home.png') })
  await home.getByRole('button', { name: '改为随机背景', exact: true }).click()
  await expect(home.locator('.background-workspace-random-media')).toBeVisible()
  expect(await home.locator('.background-workspace-random-media').evaluate((element) => element.getBoundingClientRect().height)).toBe(260)
  await home.screenshot({ path: testInfo.outputPath('background-random.png') })
  await home.getByRole('button', { name: '查看背景详情：背景 1', exact: true }).click()
  await expect(detail.getByRole('button', { name: '设为当前', exact: true })).toBeEnabled()
})

test('background failure, recovery and filtered emptiness remain distinct', async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await mockBackgrounds(context)
  state.failed = true
  await openBackgrounds(page)
  const panel = page.locator('.background-library-panel')
  await expect(panel.getByRole('alert')).toContainText('背景读取失败')
  await expect(panel.getByText('还没有背景图片', { exact: true })).toHaveCount(0)
  state.failed = false
  await panel.getByRole('button', { name: '重试', exact: true }).click()
  await expect(panel.locator('.background-library-card')).toHaveCount(3)
  await panel.getByRole('searchbox', { name: '搜索名称、文件、标签' }).fill('无匹配背景')
  await expect(panel.getByText('没有符合条件的背景', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(panel.locator('.background-library-card')).toHaveCount(3)
})

test('mobile background controls and virtualized rows stay reachable after resizing', async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockBackgrounds(context, 80)
  await openBackgrounds(page)
  const panel = page.locator('.background-library-panel')
  const cards = panel.locator('.background-library-card')
  await cards.first().getByRole('button', { name: '查看详情', exact: true }).click()
  const detail = page.locator('.background-detail-dialog')
  await detail.getByRole('button', { name: '设为当前', exact: true }).click()
  await detail.getByRole('button', { name: '完成', exact: true }).click()
  await expect(cards.first().getByText('当前', { exact: true })).toBeVisible()
  // 首行含当前标记、后续行无标记，仍必须共享实际行高供固定窗口计算。
  const rowHeights = await cards.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height))
  expect(rowHeights.length).toBeGreaterThan(3)
  expect(Math.max(...rowHeights) - Math.min(...rowHeights)).toBeLessThan(1)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  expect(await cards.count()).toBeLessThan(80)
  await expect.poll(() => cards.evaluateAll((elements) => {
    const heights = elements.map((element) => element.getBoundingClientRect().height)
    return Math.max(...heights) - Math.min(...heights)
  })).toBeLessThan(1)
  await panel.evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
  await expect.poll(async () => Number(await panel.locator('.background-library-card').last().getAttribute('data-background-asset-id'))).toBe(80)
  const last = panel.locator('.background-library-card').last()
  await last.getByRole('button', { name: '查看详情', exact: true }).click()
  await expect(page.locator('.background-detail-dialog')).toBeVisible()
  expect(await page.locator('.background-detail-dialog').evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(390)
})


test('background cards and filters remain inside a narrow large-text panel', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await mockBackgrounds(context, 80)
  await openBackgrounds(page)
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  const panel = page.locator('.background-library-panel')
  await expect.poll(() => panel.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  const cards = panel.locator('.background-library-card')
  const sizes = await cards.evaluateAll((elements) => elements.map((element) => ({ height: element.getBoundingClientRect().height, overflow: element.scrollWidth - element.clientWidth })))
  for (const size of sizes) expect(size.overflow).toBeLessThanOrEqual(1)
  expect(Math.max(...sizes.map((size) => size.height)) - Math.min(...sizes.map((size) => size.height))).toBeLessThan(1)
  const action = cards.first().getByRole('button', { name: '更多背景操作', exact: true })
  await action.scrollIntoViewIfNeeded()
  const box = await action.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(8)
  expect(box!.x + box!.width).toBeLessThanOrEqual(312)
  await action.click()
  await expect(page.getByRole('menuitem', { name: '删除背景', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: testInfo.outputPath('background-actions-320-large-text.png') })
})
