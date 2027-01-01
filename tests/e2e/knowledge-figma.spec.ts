import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [1440, 390]) {
  test(`Figma knowledge categories and sources retain their actions and typography at ${width}px`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockFeedbackApp(context)
    await page.goto('/?workspace=knowledge', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('.knowledge-workspace-page')).toBeVisible()
    // 搜索名称留给辅助技术，页面只显示一行输入提示。
    const search = page.getByRole('searchbox', { name: '搜索 AI 知识', exact: true })
    await expect(search).toBeVisible()
    await expect(search).toHaveAttribute('placeholder', '搜索知识、分类或标签')
    await expect(page.getByText('搜索 AI 知识', { exact: true })).toHaveCount(0)
    const clippedTabs = await page.getByRole('radiogroup', { name: '知识库视图' }).locator('.native-segmented-option > span').evaluateAll((labels) => labels.filter((label) => label.scrollWidth > label.clientWidth + 1).map((label) => label.textContent))
    expect(clippedTabs).toEqual([])

    await page.getByRole('radio', { name: '分类', exact: true }).click()
    const row = page.locator('.knowledge-directory-grid article').first()
    const title = row.locator('.knowledge-category-open')
    const category = await title.locator('strong').innerText()
    const glyph = row.locator('.native-asset-icon')
    await expect(glyph).toBeVisible()
    const icon = await glyph.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      return { width: bounds.width, height: bounds.height, mask: getComputedStyle(element).maskImage }
    })
    expect(icon).toMatchObject({ width: 24, height: 24 })
    expect(icon.mask).not.toBe('none')
    await title.click()
    await expect(page.locator('.knowledge-active-filters')).toContainText(category)
    await expect(page.locator('.knowledge-entry-row').first()).toBeVisible()

    await page.getByRole('radio', { name: '分类', exact: true }).click()
    await row.getByRole('button', { name: '添加', exact: true }).click()
    const editor = page.getByRole('dialog', { name: '添加知识', exact: true })
    await expect(editor.getByRole('textbox', { name: '分类 必填' })).toHaveValue(category)
    await page.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    await expect(row.getByRole('button', { name: '添加', exact: true })).toBeFocused()

    await page.getByRole('radio', { name: '来源', exact: true }).click()
    const sourceCards = page.locator('.knowledge-source-grid > .native-button')
    await expect(sourceCards).toHaveCount(2)
    const description = sourceCards.first().locator('.knowledge-source-description')
    await expect(description).toHaveCSS('font-weight', '400')
    await expect(description).toHaveCSS('font-size', '14px')
    await expect(description).toHaveCSS('line-height', '22px')
    const section = page.locator('.knowledge-directory')
    await expect(section.locator('header .eyebrow')).toHaveCount(0)
    await expect(section.locator('header p')).toHaveCSS('font-size', '12px')
    await expect(section.locator('header p')).toHaveCSS('line-height', '18px')
    await expect(sourceCards.first().locator('i')).toHaveText('查看全部')
    await expect(sourceCards.nth(1).locator('i')).toHaveText('添加第一条')

    // 检查真实控件边界，避免 body 隐藏横向滚动时把裁切误判为布局通过。
    const overflow = await section.evaluate((root) => [...root.querySelectorAll('button')].flatMap((button) => {
      const bounds = button.getBoundingClientRect()
      return bounds.left < -1 || bounds.right > innerWidth + 1 ? [button.textContent] : []
    }))
    expect(overflow).toEqual([])
    await page.screenshot({ path: testInfo.outputPath(`knowledge-sources-${width}.png`) })
    await sourceCards.nth(1).click()
    await expect(editor).toBeVisible()
  })
}