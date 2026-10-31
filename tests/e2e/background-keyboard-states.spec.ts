import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }) })

async function prepareBackgrounds(context: BrowserContext, count = 1) {
  await mockFeedbackApp(context)
  const image = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="864" height="230"><path fill="#23425b" d="M0 0h864v230H0z"/></svg>')}`
  const state = {
    reads: 0,
    writes: 0,
    updates: [] as Array<Record<string, unknown>>,
    assets: [] as Array<Record<string, unknown>>,
    asset: { id: 1, title: '背景 A', fileName: 'background.svg', mimeType: 'image/svg+xml', fileSize: 2048, contentHash: 'background-keyboard', palette: { primary: '#d60017', secondary: '#6e6e73', accent: '#f1f1f3', surface: '#ffffff' }, tags: [], enabled: true, weight: 1, motionPreset: 'soft', effectBeat: null, effectScene: '', url: image, thumbnailUrl: image, createdAt: null, updatedAt: null },
  }
  state.assets = [state.asset, ...Array.from({ length: count - 1 }, (_, index) => ({ ...state.asset, id: index + 2, title: `背景 ${String.fromCharCode(66 + index)}`, contentHash: `background-keyboard-${index + 2}` }))]
  await context.route('**/api/list_background_assets', async (route) => {
    state.reads += 1
    const body = route.request().postDataJSON() as Record<string, unknown>
    const query = (body.payload ?? body) as { searchTerm?: string }
    const items = state.assets.filter((asset) => !query.searchTerm || String(asset.title).includes(query.searchTerm))
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items, total: items.length, limit: 80, offset: 0, hasMore: false, summary: { total: state.assets.length, enabledCount: state.assets.length, disabledCount: 0, totalWeight: state.assets.length } }) })
  })
  await context.route('**/api/pick_background_asset', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(state.asset) }))
  await context.route('**/api/update_background_asset', async (route) => {
    state.writes += 1
    const body = route.request().postDataJSON() as Record<string, unknown>
    const patch = (body.payload ?? body) as Record<string, unknown>
    state.updates.push(patch)
    const asset = state.assets.find((item) => item.id === patch.id) ?? state.asset
    Object.assign(asset, patch)
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(asset) })
  })
  return state
}

async function openBackgrounds(page: Page, theme: 'light' | 'dark' = 'light', count = 1) {
  await page.goto('/')
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.evaluate((nextTheme) => {
    document.documentElement.dataset.theme = nextTheme
    document.documentElement.style.colorScheme = nextTheme
  }, theme)
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
  if (page.viewportSize()!.width < 1024) {
    await page.locator('.topbar-more-anchor > button').click()
    await page.locator('.topbar-more-menu').getByRole('button', { name: '设置', exact: true }).click()
  } else await page.getByLabel('打开设置', { exact: true }).click()
  await page.getByRole('radio', { name: '个性化', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await page.locator('.background-workspace-page').getByRole('button', { name: '管理背景库', exact: true }).click()
  await expect(page.locator('.background-library-card')).toHaveCount(count)
}

test('background import opens its file chooser from the keyboard', async ({ context, page }) => {
  await prepareBackgrounds(context)
  await openBackgrounds(page)
  const upload = page.locator('.background-library-actions').getByRole('button', { name: '导入背景图片', exact: true })
  await upload.focus()
  await expect(upload).toBeFocused()
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Enter')
  expect((await chooser).isMultiple()).toBe(true)
})

test('320px binding and context menu return focus to their original controls', async ({ context, page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await prepareBackgrounds(context)
  await openBackgrounds(page)
  const card = page.locator('.background-library-card')
  const trigger = card.getByRole('button', { name: '绑定为点击特效素材', exact: true })
  await trigger.click()
  const binding = page.locator('.background-library-binding')
  await expect(binding.locator('select').first()).toBeFocused()
  const fits = await binding.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return [...element.querySelectorAll('select, button')].every((control) => {
      const box = control.getBoundingClientRect()
      return box.left >= bounds.left - 1 && box.right <= bounds.right + 1
    }) && element.scrollWidth <= element.clientWidth + 1
  })
  expect(fits).toBe(true)
  await page.getByRole('dialog', { name: '图片背景库 · 点击特效绑定', exact: true }).getByRole('button', { name: '返回背景库', exact: true }).click()
  await expect(trigger).toBeFocused()
  const more = card.getByRole('button', { name: '更多背景操作', exact: true })
  await more.click()
  await page.getByRole('button', { name: '关闭背景操作', exact: true }).click()
  await expect(more).toBeFocused()
})

for (const theme of ['light', 'dark'] as const) {
  test(`background detail content supports keyboard scrolling in ${theme} mode`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await prepareBackgrounds(context)
    await openBackgrounds(page, theme)
    await page.locator('.background-library-card').getByRole('button', { name: '查看详情', exact: true }).click()
    const body = page.getByRole('region', { name: '背景详情内容', exact: true })
    await body.focus()
    await expect(body).toBeFocused()
    await page.keyboard.press('PageDown')
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    const audit = await new AxeBuilder({ page }).include('.background-detail-dialog').analyze()
    expect(audit.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([])
    await page.locator('.background-detail-dialog').screenshot({ path: testInfo.outputPath(`background-detail-${theme}.png`) })
  })
}

test('background refresh keeps only dirty titles and Escape never writes an abandoned edit', async ({ context, page }) => {
  const state = await prepareBackgrounds(context)
  await openBackgrounds(page)
  const title = page.locator('.background-library-card').getByRole('textbox', { name: '名称', exact: true })
  const refresh = async (nextTitle: string, version: number) => {
    state.asset.title = nextTitle
    const previousReads = state.reads
    // 走实际资源失效订阅，覆盖跨窗口更新，而不是重建对话框来绕过输入状态。
    await page.evaluate(async (nextVersion) => {
      const events = await import('../../src/serverEvents.ts')
      events.applyServerInvalidation({ eventId: nextVersion, command: 'update_background_asset', resources: [{ name: 'backgrounds', version: nextVersion }] }, true)
    }, version)
    await expect.poll(() => state.reads).toBeGreaterThan(previousReads)
    await expect(page.locator('.background-library-meta > strong')).toHaveText(nextTitle)
  }
  await refresh('背景 B', 1)
  await expect(title).toHaveValue('背景 B')
  await title.focus()
  await title.blur()
  expect(state.writes).toBe(0)
  await title.fill('背景 C')
  await refresh('背景 D', 2)
  await expect(title).toHaveValue('背景 C')
  await title.press('Escape')
  await expect(title).toHaveValue('背景 D')
  await expect(page.locator('.background-library-panel')).toBeVisible()
  await title.blur()
  expect(state.writes).toBe(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.background-library-panel')).toBeHidden()
})

test('background weight drafts allow decimal typing without writing cleared intermediate values', async ({ context, page }) => {
  const state = await prepareBackgrounds(context)
  await openBackgrounds(page)
  const weight = page.locator('.background-library-card').getByRole('spinbutton', { name: '权重', exact: true })
  await weight.focus()
  // 模拟真实逐键编辑；fill 会一次提交完整值，无法覆盖受控字段回退的问题。
  await weight.press('ControlOrMeta+A')
  await weight.press('Backspace')
  await weight.pressSequentially('12.5')
  await expect(weight).toHaveValue('12.5')
  expect(state.writes).toBe(0)
  await weight.blur()
  await expect.poll(() => state.writes).toBe(1)
  expect(state.updates[0]).toMatchObject({ id: 1, weight: 12.5 })
  await expect(weight).toHaveValue('12.5')
  await weight.focus()
  await weight.press('ControlOrMeta+A')
  await weight.press('Backspace')
  await weight.blur()
  await expect(weight).toHaveValue('12.5')
  expect(state.writes).toBe(1)
})

test('background filtering exits a binding without reopening it when the filter clears', async ({ context, page }) => {
  await prepareBackgrounds(context, 2)
  await openBackgrounds(page, 'light', 2)
  await page.locator('[data-background-asset-id="1"]').getByRole('button', { name: '绑定为点击特效素材', exact: true }).click()
  const binding = page.locator('.background-library-binding')
  await expect(binding).toBeVisible()
  const search = page.getByRole('searchbox', { name: '搜索名称、文件、标签', exact: true })
  await search.fill('背景 B')
  await expect(page.locator('.background-library-meta > strong')).toHaveText(['背景 B'])
  await expect(binding).toBeHidden()
  await search.fill('')
  await expect(page.locator('.background-library-card')).toHaveCount(2)
  await expect(binding).toBeHidden()
})