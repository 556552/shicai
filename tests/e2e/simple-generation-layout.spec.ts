import { expect, test, type Locator } from '@playwright/test'
import { openCategories } from './material-category-fixture'

async function expectFits(surface: Locator) {
  expect(await surface.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1366, 320]) {
    test(`temporary source and item editor remain readable with 100 items in ${theme} at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 850 })
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.addInitScript((value) => localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify(value)), theme)
      const persistentRequests: string[] = []
      page.on('request', (request) => {
        if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events)$/.test(new URL(request.url()).pathname)) persistentRequests.push(request.url())
      })
      await openCategories(page, { settings: { theme } })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
      await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
      const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
      await source.getByRole('radio', { name: '简单生成', exact: true }).click()
      const panel = source.getByRole('region', { name: '简单生成', exact: true })
      const candidates = panel.getByRole('region', { name: '临时素材', exact: true })
      const composer = panel.getByRole('region', { name: '添加临时素材', exact: true })
      await expect(candidates.getByText('还没有临时素材', { exact: true })).toBeVisible()
      const composerBox = await composer.boundingBox()
      const candidatesBox = await candidates.boundingBox()
      // 只验证实际空间关系，不锁死 CSS 网格或某个断点实现。
      if (width > 680) expect(candidatesBox!.x).toBeGreaterThanOrEqual(composerBox!.x + composerBox!.width - 1)
      else expect(candidatesBox!.y).toBeGreaterThanOrEqual(composerBox!.y + composerBox!.height - 1)
      for (const surface of [source, panel, composer, candidates]) await expectFits(surface)
      await expect(source.getByRole('button', { name: '取消', exact: true })).toBeInViewport()
      await expect(source.getByRole('button', { name: '使用临时素材', exact: true })).toBeInViewport()
      await source.screenshot({ path: testInfo.outputPath(`temporary-empty-${theme}-${width}.png`) })

      const values = Array.from({ length: 100 }, (_, index) => `素材${index + 1}${index % 9 === 0 ? 'LongUnbrokenMaterialContent'.repeat(8) : ''}`)
      await composer.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(values.join('\n'))
      await composer.getByRole('button', { name: '添加到临时素材', exact: true }).click()
      await expect(candidates.getByText('暂存 100 条素材', { exact: true })).toBeVisible()
      const rows = candidates.locator('ol > li')
      await expect(rows).toHaveCount(80)
      await candidates.getByRole('button', { name: '下一页临时素材', exact: true }).click()
      await expect(rows).toHaveCount(20)
      const footer = source.locator(':scope > .native-dialog-footer')
      const footerBefore = await footer.boundingBox()
      await rows.last().scrollIntoViewIfNeeded()
      const footerAfter = await footer.boundingBox()
      expect(Math.abs(footerAfter!.y - footerBefore!.y)).toBeLessThanOrEqual(1)
      await rows.nth(4).scrollIntoViewIfNeeded()
      const editAction = rows.nth(4).getByRole('button', { name: '编辑临时素材 85', exact: true })
      const deleteAction = rows.nth(4).getByRole('button', { name: '删除临时素材 85', exact: true })
      await expect(editAction).toBeInViewport()
      await expect(deleteAction).toBeInViewport()
      const editBox = await editAction.boundingBox()
      const deleteBox = await deleteAction.boundingBox()
      expect(Math.abs(editBox!.y + editBox!.height / 2 - deleteBox!.y - deleteBox!.height / 2)).toBeLessThanOrEqual(1)
      for (const surface of [source, panel, candidates, rows.nth(4)]) await expectFits(surface)
      await source.screenshot({ path: testInfo.outputPath(`temporary-list-${theme}-${width}.png`) })

      await editAction.click()
      const editor = page.getByRole('dialog', { name: '编辑临时素材', exact: true })
      await expect(editor.getByRole('textbox', { name: '素材内容', exact: true })).toHaveValue(values[84])
      await editor.getByRole('textbox', { name: '素材内容', exact: true }).fill('编辑后第85条\n完整多行正文')
      await editor.getByLabel('选择图片', { exact: true }).setInputFiles({
        name: `${'LongLocalAttachmentFileName'.repeat(5)}.png`, mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'),
      })
      await expect(editor.getByRole('button', { name: '添加图片', exact: true })).toBeVisible()
      await expect(editor.getByRole('button', { name: '移除图片 1', exact: true })).toBeVisible()
      await expect(editor.getByRole('button', { name: '保存修改', exact: true })).toBeInViewport()
      await expect(editor.getByRole('button', { name: '取消', exact: true })).toBeInViewport()
      const editorBox = (await editor.boundingBox())!
      const editorFooter = (await editor.locator(':scope > .native-dialog-footer').boundingBox())!
      expect(Math.abs(editorBox.y + editorBox.height - editorFooter.y - editorFooter.height)).toBeLessThanOrEqual(1)
      await expectFits(editor)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
      await editor.screenshot({ path: testInfo.outputPath(`temporary-edit-${theme}-${width}.png`) })
      await editor.getByRole('button', { name: '保存修改', exact: true }).click()
      await expect(editor).toHaveCount(0)
      await expect(rows).toHaveCount(20)
      await expect(rows.nth(3)).toContainText('素材84')
      await expect(rows.nth(4)).toContainText('编辑后第85条')
      await expect(rows.nth(5)).toContainText('素材86')
      await expect(source.getByRole('button', { name: '使用临时素材', exact: true })).toBeInViewport()
      await source.getByRole('button', { name: '使用临时素材', exact: true }).click()
      await expect(source).toHaveCount(0)
      await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材 · 100 条')
      expect(persistentRequests).toEqual([])
    })
  }
}

// 滚轮属于鼠标输入；WebKit 的触屏 context 不提供 mouse.wheel，窄屏布局仍保持原尺寸。
test.describe('mouse wheel scroll chaining', () => {
  test.use({ isMobile: false, hasTouch: false })

test('wheel at the end of the temporary material list continues scrolling the source dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await source.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = source.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(Array.from({ length: 100 }, (_, index) => `素材${index + 1}`).join('\n'))
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  const list = panel.getByRole('region', { name: '临时素材', exact: true }).locator('ol')
  const browser = source.locator('.generator-source-browser').filter({ visible: true })
  const pointer = await list.evaluate((element) => {
    const viewport = element.closest('.generator-source-browser')!
    // 列表停在底部，外层留有滚动空间。滚轮位置必须位于两层实际交集内。
    element.scrollTop = element.scrollHeight
    viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 3
    const item = element.getBoundingClientRect()
    const clip = viewport.getBoundingClientRect()
    const top = Math.max(item.top, clip.top)
    const bottom = Math.min(item.bottom, clip.bottom)
    return { x: item.left + item.width / 2, y: (top + bottom) / 2, visible: bottom - top, outerTop: viewport.scrollTop, innerTop: element.scrollTop }
  })
  expect(pointer.visible).toBeGreaterThan(0)
  expect(pointer.innerTop).toBeGreaterThan(0)
  await page.mouse.move(pointer.x, pointer.y)
  await page.mouse.wheel(0, 400)
  await expect.poll(() => browser.evaluate((element) => element.scrollTop)).toBeGreaterThan(pointer.outerTop)
  await expect(source.getByRole('button', { name: '使用临时素材', exact: true })).toBeInViewport()
})
})