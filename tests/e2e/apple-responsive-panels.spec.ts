import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('calendar touch controls remain readable at tablet and landscape breakpoints', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/?workspace=bazi', { waitUntil: 'domcontentloaded' })
  await page.getByLabel('公历出生日期', { exact: true }).fill('2000-01-01')
  await page.getByRole('button', { name: '生成候选', exact: true }).click()
  await expect(page.locator('.bazi-timeline button').first()).toBeVisible()
  // 平板竖屏和手机横屏都使用移动外壳，不能被后加载的桌面样式重新缩小。
  for (const viewport of [{ width: 768, height: 1024 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    const controls = page.locator('.bazi-header-actions button, .bazi-input-card details > summary, .bazi-timeline button, .bazi-results details > summary, .bazi-archive-save button')
    const sizes = await controls.evaluateAll((nodes) => nodes.map((node) => ({ label: node.textContent, height: node.getBoundingClientRect().height })))
    expect(sizes.filter((size) => size.height < 44), `${viewport.width}px touch controls`).toEqual([])
    const timeline = await page.locator('.bazi-timeline').evaluate((node) => ({
      clipped: [...node.querySelectorAll('button')].filter((button) => button.scrollWidth > button.clientWidth + 1).map((button) => button.textContent),
      content: node.scrollWidth, visible: node.clientWidth,
    }))
    expect(timeline.clipped).toEqual([])
    expect(timeline.content).toBeGreaterThan(timeline.visible)
    await page.locator('.bazi-timeline button').last().click()
    await expect(page.locator('.bazi-timeline button').last()).toHaveClass(/active/)
  }
})

test('compact reading keeps speech settings and refresh action available without hover', async ({ context, page }) => {
  const createdAt = '2026-10-30 10:00:00'
  const item = { id: 1, groupId: 1, itemType: 'text', title: '阅读设置', value: '阅读正文用于检查语速、声音、书签和摘要操作。', tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, contentHash: null, createdAt, updatedAt: createdAt }
  const state = { status: 'unread', progress: 0, positionOffset: 0, positionLabel: '', summary: '阅读摘要', reviewQuestions: [], insightsHash: null, lastReadAt: null, completedAt: null, updatedAt: null }
  await mockFeedbackApp(context, { data: { items: [item] } })
  await context.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: [item], total: 1, limit: 60, offset: 0, hasMore: false } }))
  await context.route('**/api/get_material_detail', (route) => route.fulfill({ json: { item, assets: [] } }))
  await context.route('**/api/load_material_relations', (route) => route.fulfill({ json: [] }))
  await context.route('**/api/get_reading_workspace', (route) => route.fulfill({ json: { itemId: 1, textLength: item.value.length, insightsStale: false, state, annotations: [] } }))
  await context.route('**/api/save_reading_progress', (route) => route.fulfill({ json: { state } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  await expect(dialog.locator('.reading-document')).toHaveText(item.value)
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    const controls = dialog.locator('.reading-tts-settings select, .reading-bookmark-note textarea, .reading-card-heading.has-action button')
    await expect(controls).toHaveCount(4)
    const sizes = await controls.evaluateAll((nodes) => nodes.map((node) => ({ label: node.getAttribute('aria-label') ?? node.getAttribute('title'), height: node.getBoundingClientRect().height, opacity: getComputedStyle(node).opacity })))
    expect(sizes.filter((size) => size.height < 44 || size.opacity === '0'), `${viewport.width}px reading controls`).toEqual([])
    const settings = await dialog.locator('.reading-tts-settings').evaluate((node) => {
      const container = node.getBoundingClientRect()
      return [...node.querySelectorAll('select')].every((select) => select.getBoundingClientRect().bottom <= container.bottom)
    })
    expect(settings).toBe(true)
  }
})

test('generator fields retain aligned desktop sizing and tablet touch targets', async ({ browser }) => {
  test.setTimeout(60_000)
  // 粗指针平板保留桌面导航，但表单仍需要完整触控高度和防止自动缩放的字号。
  for (const touch of [false, true]) {
    const context = await browser.newContext({ hasTouch: touch, isMobile: touch })
    await mockFeedbackApp(context)
    const page = await context.newPage()
    await page.goto(test.info().project.use.baseURL + '/?workspace=generator', { waitUntil: 'domcontentloaded' })
    // 先确认应用壳已完成启动，再以原可见性预算检查生成控件几何，避免依赖后台网络空闲。
    await expect(page.locator('main.app-ready')).toBeVisible()
    await expect(page.locator('.generator-quick-controls')).toBeVisible()
    for (const width of [390, 820, 1024]) {
      await page.setViewportSize({ width, height: 900 })
      const layout = await page.locator('.generator-home-page').evaluate((root) => {
        const field = root.querySelector<HTMLElement>('.generator-quick-controls .native-text-field')!
        const menu = root.querySelector<HTMLElement>('.generator-quick-controls .native-menu')!
        const wrapper = menu.parentElement!
        const settings = root.querySelector<HTMLElement>('.generator-home-settings')!.getBoundingClientRect()
        const result = root.querySelector<HTMLElement>('.generator-home-results')!.getBoundingClientRect()
        return { heights: [field, menu, wrapper].map((node) => node.getBoundingClientRect().height),
          inputFont: parseFloat(getComputedStyle(field).fontSize), source: root.querySelector('.generator-source-trigger')!.getBoundingClientRect().height,
          action: root.querySelector('.generate-button')!.getBoundingClientRect().height,
          stacked: result.top >= settings.bottom, overflow: document.documentElement.scrollWidth - innerWidth,
          arrowCenter: (parseFloat(getComputedStyle(wrapper, '::before').top) + parseFloat(getComputedStyle(wrapper, '::after').top) + parseFloat(getComputedStyle(wrapper, '::after').height)) / 2 }
      })
      const height = touch || width <= 780 ? 44 : 28
      expect(layout.heights, `${width}px touch=${touch}`).toEqual([height, height, height])
      expect(Math.abs(layout.arrowCenter - height / 2)).toBeLessThanOrEqual(1)
      expect(layout.overflow).toBeLessThanOrEqual(1)
      expect(layout.action).toBeGreaterThanOrEqual(44)
      if (touch || width <= 780) { expect(layout.source).toBeGreaterThanOrEqual(44); expect(layout.inputFont).toBeGreaterThanOrEqual(16) }
      if (width <= 980) expect(layout.stacked).toBe(true)
    }
    await context.close()
  }
})