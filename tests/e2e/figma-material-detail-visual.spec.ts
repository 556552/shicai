import { stat, writeFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const item = {
  id: 1, revision: 1, groupId: 1, title: '如何建立可持续的学习流程', itemType: 'text',
  value: '学习的关键是让内容、练习、反馈和复习形成持续循环。\n\n收集与整理：为资料写清标题、来源和用途。\n\n主动回忆与反馈：阅读一段内容后合上资料，用自己的话复述。\n\n间隔复习：把复习分散到多个时间点。',
  tags: [], enabled: true, weight: 1, assetCount: 0, contentHash: 'detail-visual-fixture', createdAt: '', updatedAt: '',
}

async function openDetail(context: BrowserContext, page: Page) {
  await page.setViewportSize({ width: Number(process.env.FIGMA_DETAIL_WIDTH ?? 1440), height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.addInitScript(() => {
    localStorage.setItem('random-token-studio-workspace-module', 'materials')
    localStorage.removeItem('random-token-studio-material-detail-overlay-v1')
  })
  // 仅准备真实素材读取和空版本，界面仍经素材库卡片进入。
  await context.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: [item], total: 1, limit: 120, offset: 0, hasMore: false } }))
  await context.route('**/api/get_material_detail', (route) => route.fulfill({ json: { item, assets: [] } }))
  await context.route('**/api/load_material_versions', (route) => route.fulfill({ json: [] }))
  await context.route('**/api/load_material_relation_summary', (route) => route.fulfill({ json: { total: 0, outgoingCount: 0, incomingCount: 0 } }))
  await page.goto('/')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog')
  await expect(library).toBeVisible()
  const reopen = async () => {
    await library.locator('.material-display-button').first().click()
    await expect(page.getByRole('dialog', { name: '素材详情', exact: true })).toBeVisible()
  }
  await reopen()
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.locator('.material-detail-copy-source')).toContainText('持续循环')
  return { dialog, reopen }
}

test('Figma material detail uses the design default geometry and separated header rows', async ({ context, page }, info) => {
  const { dialog } = await openDetail(context, page)
  const readGeometry = () => dialog.evaluate((element) => {
    const rect = (node: Element | null) => {
      if (!node) return null
      const box = node.getBoundingClientRect()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    }
    return {
      panel: rect(element), header: rect(element.querySelector('.material-detail-header')),
      workspace: rect(element.querySelector('.material-detail-workspace')),
      modes: rect(element.querySelector('.material-detail-mode-toggle')),
      actions: rect(element.querySelector('.material-detail-actions')),
      find: rect(element.querySelector('.display-find-bar')),
      close: rect(element.querySelector('.material-detail-header button')),
      body: rect(element.querySelector('.material-detail-body')),
    }
  })
  await expect.poll(async () => (await readGeometry()).panel).toEqual({ x: 160, y: 70, width: 1120, height: 860 })
  const geometry = await readGeometry()
  await writeFile(info.outputPath('detail-geometry.json'), JSON.stringify(geometry, null, 2))
  await page.screenshot({ path: info.outputPath('detail-default.png') })
  await dialog.getByRole('button', { name: '在正文中查找', exact: true }).click()
  const search = dialog.getByRole('searchbox', { name: '在正文中查找', exact: true })
  await search.fill('复习')
  const textModes = dialog.getByRole('radiogroup', { name: '正文展示方式', exact: true })
  await expect(textModes.getByRole('radio', { name: 'Markdown', exact: true })).toHaveCSS('width', '136px')
  await expect(textModes.locator('.native-segmented-thumb')).toBeVisible()
  const tools = dialog.locator('.material-text-view-toolbar')
  const copy = await tools.getByRole('button', { name: /连排版一起复制/ }).boundingBox()
  await expect(tools.getByRole('button', { name: '导出', exact: true })).toHaveCSS('height', `${copy!.height}px`)
  await expect(dialog.locator('.material-detail-copy-source .media-result-card')).toHaveCSS('padding-left', '0px')
  await expect(dialog.locator('.material-detail-copy-source > .media-result-grid')).toHaveCSS('padding-left', '0px')
  await expect(dialog.locator('.display-find-count')).toHaveText('1 / 3')
  await expect(dialog.locator('.display-find-count')).toHaveAttribute('aria-label', '第 1 / 3 处')
  const findGeometry = await readGeometry()
  await writeFile(info.outputPath('detail-find-geometry.json'), JSON.stringify(findGeometry, null, 2))
  await page.screenshot({ path: info.outputPath('detail-find.png') })
  // 顶栏82px及其1px分隔线后，滚动正文以16px内边距和12px行距展开。
  expect(geometry.header).toMatchObject({ x: 160, y: 70, width: 1120, height: 83 })
  // 生成入口独占一行；宽屏触控设备也遵守44px公共目标，不套用鼠标密度。
  const touch = Boolean(info.project.use.hasTouch)
  expect(geometry.modes).toEqual({ x: 176, y: 169, width: 1088, height: touch ? 50 : 38 })
  expect(geometry.actions).toMatchObject({ x: 176, y: touch ? 287 : 259, height: touch ? 44 : 36 })
  expect(geometry.close).toMatchObject({ width: touch ? 44 : 32, height: touch ? 44 : 32 })
  expect(findGeometry.find).toEqual({ x: 176, y: touch ? 343 : 307, width: 1088, height: touch ? 52 : 44 })
  const title = dialog.locator('.material-detail-header-copy > strong')
  await expect(title).toHaveCSS('font-size', '20px')
  await expect(title).toHaveCSS('line-height', '28px')
  await expect(title).toHaveCSS('font-weight', '500')
  // 设计矢量保留本地文件和各自槽位尺寸，避免图标缺失或误缩放。
  for (const name of ['search', 'close']) {
    expect((await stat(new URL(`../../src/assets/material-detail/${name}.svg`, import.meta.url))).size).toBeGreaterThan(0)
  }
  const icons = [
    { node: dialog.locator('.material-detail-header .native-asset-icon'), size: '18px' },
    { node: dialog.locator('.display-find-bar > .native-asset-icon'), size: '16px' },
    { node: dialog.getByRole('button', { name: '关闭正文查找', exact: true }).locator('.native-asset-icon'), size: '18px' },
  ]
  for (const { node, size } of icons) {
    await expect(node).toHaveCSS('width', size)
    await expect(node).toHaveCSS('height', size)
    expect(await node.evaluate((element) => getComputedStyle(element).maskImage)).toMatch(/^url\(/)
  }
})

test('Figma material detail keeps tabs, local find and customized dimensions functional', async ({ context, page }, info) => {
  const { dialog, reopen } = await openDetail(context, page)
  const textModes = dialog.getByRole('radiogroup', { name: '正文展示方式', exact: true })
  await textModes.getByRole('radio', { name: '原文', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '前往生成模块', exact: true })).toBeVisible()
  await textModes.getByRole('radio', { name: '自动', exact: true }).click()
  await dialog.getByRole('radio', { name: '版本', exact: true }).click()
  await expect(dialog.getByText('暂无版本记录', { exact: true })).toBeVisible()
  await dialog.getByRole('radio', { name: '预览', exact: true }).click()
  await expect(dialog.locator('.material-detail-copy-source')).toContainText('持续循环')
  const findOpener = dialog.getByRole('button', { name: '在正文中查找', exact: true })
  await findOpener.click()
  const search = dialog.getByRole('searchbox', { name: '在正文中查找', exact: true })
  await search.fill('复习')
  await expect(dialog.locator('.display-find-count')).toHaveText('1 / 3')
  await expect(dialog.locator('.display-find-count')).toHaveAttribute('aria-label', '第 1 / 3 处')
  await search.press('Escape')
  await expect(dialog.locator('.display-find-bar')).toBeHidden()
  await expect(findOpener).toBeFocused()

  const size = () => dialog.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { width: box.width, height: box.height }
  })
  const original = await size()
  const handle = dialog.locator('.resizable-overlay-handle[data-edge="se"]')
  if (info.project.use.hasTouch) {
    // 触屏由视口控制尺寸，明确验证不暴露鼠标缩放手柄且重开保持完整默认面板。
    await expect(handle).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '最大化弹层', exact: true })).toHaveCount(0)
    await dialog.locator('.material-detail-header').getByRole('button', { name: '关闭', exact: true }).click()
    await expect(dialog).toBeHidden()
    await reopen()
    await expect.poll(size).toEqual(original)
    return
  }
  await handle.focus()
  await handle.press('ArrowRight')
  const customized = { ...original, width: original.width + 12 }
  await expect.poll(size).toEqual(customized)
  await dialog.locator('.material-detail-header').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
  await reopen()
  // 新默认尺寸不能覆盖用户调整后保存的偏好。
  await expect.poll(size).toEqual(customized)
  await dialog.getByRole('button', { name: '最大化弹层', exact: true }).click()
  await expect(page.locator('.material-detail-overlay')).toHaveClass(/resizable-overlay-maximized/)
  await dialog.getByRole('button', { name: '还原弹层大小', exact: true }).click()
  await expect.poll(size).toEqual(customized)
})

test('Figma material detail keeps its header and find controls inside a phone viewport', async ({ context, page }, info) => {
  const { dialog } = await openDetail(context, page)
  await page.setViewportSize({ width: 390, height: 844 })
  const close = dialog.locator('.material-detail-header').getByRole('button', { name: '关闭', exact: true })
  await expect(close).toBeVisible()
  await expect(dialog.locator('.material-detail-extra-actions')).toHaveCSS('opacity', '1')
  await dialog.getByRole('button', { name: '在正文中查找', exact: true }).click()
  const search = dialog.getByRole('searchbox', { name: '在正文中查找', exact: true })
  await search.fill('复习')
  await expect(dialog.locator('.display-find-count')).toHaveText('1 / 3')
  await expect(dialog.locator('.display-find-count')).toHaveAttribute('aria-label', '第 1 / 3 处')
  const bounds = await dialog.evaluate((element) => {
    const inside = (node: Element | null) => {
      if (!node) return false
      const rect = node.getBoundingClientRect()
      return rect.x >= -1 && rect.y >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1
    }
    return {
      panel: inside(element), header: inside(element.querySelector('.material-detail-header')),
      close: inside(element.querySelector('.material-detail-header button')),
      find: inside(element.querySelector('.display-find-bar')),
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth,
    }
  })
  expect(bounds).toEqual({ panel: true, header: true, close: true, find: true, noHorizontalOverflow: true })
  await page.screenshot({ path: info.outputPath('detail-mobile-find.png') })
  await close.click()
  await expect(dialog).toBeHidden()
})

// 大字号仍以真实正文验证查找导航，几何检查覆盖所有按钮而不只检查外壳。
test('material detail scales its tools without covering the searchable content', async ({ context, page }, info) => {
  const { dialog } = await openDetail(context, page)
  await dialog.getByRole('button', { name: '在正文中查找', exact: true }).click()
  const search = dialog.getByRole('searchbox', { name: '在正文中查找', exact: true })
  await search.fill('复习')
  for (const width of [1440, 390, 320]) for (const fontSize of [16, 32]) for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(({ fontSize, theme }) => { document.documentElement.style.fontSize = `${fontSize}px`; document.documentElement.dataset.theme = theme }, { fontSize, theme })
    await expect(dialog.locator('.display-find-count')).toHaveText('1 / 3')
    const geometry = await dialog.evaluate(root => {
      const inside = (outer: DOMRect, inner: DOMRect) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1
      const clipped = [...root.querySelectorAll('.material-detail-mode-toggle, .material-text-view-toggle, .display-find-bar')].flatMap(group => {
        const bounds = group.getBoundingClientRect()
        return [...group.querySelectorAll('button,input')].filter(node => !inside(bounds, node.getBoundingClientRect())).map(node => node.textContent || node.getAttribute('aria-label'))
      })
      const textClipped = [...root.querySelectorAll('.material-text-view-toggle button')].filter(button => {
        const range = document.createRange(); range.selectNodeContents(button)
        return !inside(button.getBoundingClientRect(), range.getBoundingClientRect())
      }).map(button => button.textContent)
      const body = root.querySelector('.material-detail-body')!
      return { clipped, textClipped, searchWidth: root.querySelector('.display-find-input')!.getBoundingClientRect().width,
        bodyHeight: body.clientHeight, overflow: document.documentElement.scrollWidth > innerWidth,
        countWidth: root.querySelector('.display-find-count')!.getBoundingClientRect().width }
    })
    expect(geometry.clipped, `${width}px / ${fontSize}px`).toEqual([])
    expect(geometry.textClipped).toEqual([])
    expect(geometry.searchWidth).toBeGreaterThan(60)
    expect(geometry.bodyHeight).toBeGreaterThan(0)
    expect(geometry.overflow).toBe(false)
    if (width === 1440 && fontSize === 16) expect(geometry.countWidth).toBe(56)
    await dialog.getByRole('button', { name: '下一处匹配', exact: true }).click()
    await expect(dialog.locator('.display-find-count')).toHaveText('2 / 3')
    await dialog.getByRole('button', { name: '上一处匹配', exact: true }).click()
    await expect(dialog.locator('.display-find-count')).toHaveText('1 / 3')
    if (width === 320 && fontSize === 32) await page.screenshot({ path: info.outputPath(`detail-large-${theme}.png`) })
  }
  await search.press('Escape')
  await expect(dialog.locator('.display-find-bar')).toBeHidden()
  await dialog.locator('.material-detail-header').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
})