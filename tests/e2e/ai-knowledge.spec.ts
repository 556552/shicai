import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function openKnowledgeWorkspace(page: Page) {
  await page.goto('/?workspace=knowledge', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: 'AI 知识库', level: 1 })).toBeVisible()
}

// 页头不重复总数；仍从概览核验新增和删除后的知识、分类统计。
async function expectKnowledgeCounts(page: Page, total: number) {
  const overview = page.getByRole('region', { name: '知识库概览' })
  await expect(overview).toBeVisible()
  await expect(overview.locator('span').filter({ hasText: '全部知识' })).toHaveText(`全部知识${total}`)
  await expect(overview.locator('span').filter({ hasText: '知识分类' })).toHaveText('知识分类34')
}

async function commitSearch(page: Page, value: string) {
  const search = page.getByRole('searchbox', { name: '搜索 AI 知识' })
  await search.fill(value)
  await search.press('Enter')
}

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockFeedbackApp(context)
})

test('search, directory switching and detail navigation keep one coherent view', async ({ page }) => {
  await openKnowledgeWorkspace(page)
  await expectKnowledgeCounts(page, 170)

  await commitSearch(page, 'MCP')
  await page.getByRole('button', { name: /^MCP：模型与工具的开放连接协议/ }).click()
  await expect(page.getByRole('heading', { name: 'MCP：模型与工具的开放连接协议' })).toBeVisible()

  const workspace = page.locator('.knowledge-workspace-page')
  await workspace.evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
  await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeGreaterThan(200)
  await page.locator('.knowledge-related-topics .native-button').first().click()
  await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeLessThan(2)

  await commitSearch(page, 'A2A')
  const results = page.locator('.knowledge-results')
  await expect(results.getByRole('heading', { name: '知识条目', exact: true })).toBeVisible()
  await expect(results.locator('.knowledge-entry-row')).toHaveCount(2)
  await expect(results.locator('header')).toContainText('2 条结果')
  await expect(page.getByRole('radio', { name: '全部知识' })).toBeChecked()
  await expect(page.locator('.knowledge-reader')).toHaveCount(0)

  await page.getByRole('radio', { name: '分类', exact: true }).click()
  await expect(page.getByRole('searchbox', { name: '搜索 AI 知识' })).toHaveValue('')
  await expect(page.getByRole('heading', { name: '知识分类' })).toBeVisible()

  await page.getByRole('radio', { name: '来源', exact: true }).click()
  await expect(page.getByRole('heading', { name: '知识来源' })).toBeVisible()
  await expect(page.getByRole('button', { name: /内置 AI 知识包 170 条/ })).toBeVisible()
})

test('custom knowledge remains accessible, editable and safely removable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openKnowledgeWorkspace(page)
  await page.locator('.module-page-header').getByRole('button', { name: '添加知识' }).click()
  const editor = page.getByRole('dialog', { name: '添加知识' })
  await editor.getByRole('textbox', { name: '标题 必填' }).fill('知识库端到端验收条目')
  await editor.getByRole('textbox', { name: '分类 必填' }).fill('RAG 检索增强生成')
  await editor.getByRole('textbox', { name: '摘要 必填' }).fill('验证自定义知识完整维护流程。')
  await editor.getByRole('textbox', { name: '正文 必填' }).fill('记录可复用的检索、引用与拒答规则。')
  await editor.getByRole('textbox', { name: '标签' }).fill('RAG，验收')
  await editor.getByRole('textbox', { name: '来源名称' }).fill('端到端验收')

  const accessibility = await new AxeBuilder({ page }).include('.knowledge-editor-dialog').analyze()
  expect(accessibility.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')).toEqual([])
  await editor.getByRole('button', { name: '添加知识' }).click()

  await expect(page.getByRole('heading', { name: '知识库端到端验收条目' })).toBeVisible()
  await expect(page.locator('.knowledge-section-number')).toHaveText(['01', '02', '03', '04'])
  // 个人阅读页隐藏概览；刷新回知识库验证持久化数量，再搜索并打开已保存内容。
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expectKnowledgeCounts(page, 171)
  await commitSearch(page, '知识库端到端验收条目')
  await page.locator('.knowledge-entry-row').filter({ hasText: '知识库端到端验收条目' }).click()
  await expect(page.getByRole('heading', { name: '知识库端到端验收条目' })).toBeVisible()

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  const editDialog = page.getByRole('dialog', { name: '编辑知识' })
  await editDialog.getByRole('textbox', { name: '标题 必填' }).fill('知识库端到端验收条目（已编辑）')
  await editDialog.getByRole('button', { name: '保存更改' }).click()
  await expect(page.getByRole('heading', { name: '知识库端到端验收条目（已编辑）' })).toBeVisible()

  await page.getByRole('button', { name: '删除', exact: true }).click()
  const deleteDialog = page.getByRole('dialog', { name: '删除这条知识？' })
  await expect(deleteDialog.getByText('内置知识不会受到影响。')).toBeVisible()
  await deleteDialog.getByRole('button', { name: '删除知识' }).click()
  await expect(deleteDialog).toBeHidden()
  await commitSearch(page, '')
  await expectKnowledgeCounts(page, 170)
  await expect(page.getByRole('heading', { name: '知识库端到端验收条目（已编辑）' })).toHaveCount(0)
})

test('narrow mobile category rows retain both browsing and adding actions', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await openKnowledgeWorkspace(page)
  await page.getByRole('radio', { name: '分类', exact: true }).click()
  const row = page.locator('.knowledge-directory-grid article').first()
  const category = await row.locator('strong').textContent()
  await expect(row.getByRole('button', { name: '查看', exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: '添加', exact: true })).toBeVisible()
  const layout = await row.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return [...element.querySelectorAll('button')].map((button) => {
      const box = button.getBoundingClientRect()
      return { contained: box.left >= bounds.left && box.right <= bounds.right, height: box.height }
    })
  })
  expect(layout.every((button) => button.contained && button.height >= 44)).toBe(true)
  await row.getByRole('button', { name: '查看', exact: true }).click()
  await expect(page.locator('.knowledge-entry-row').first()).toBeVisible()
  await expect(page.locator('.knowledge-active-filters')).toContainText(category ?? '')
  await page.getByRole('radio', { name: '分类', exact: true }).click()
  await row.getByRole('button', { name: '添加', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '添加知识' }).getByRole('textbox', { name: '分类 必填' })).toHaveValue(category ?? '')
})

test('mobile knowledge navigation scrolls the workspace and restores the list position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openKnowledgeWorkspace(page)
  const workspace = page.locator('.workspace')
  const entry = page.locator('.knowledge-feature-card').nth(1)
  await entry.scrollIntoViewIfNeeded()
  const previousTop = await workspace.evaluate((element) => element.scrollTop)
  expect(previousTop).toBeGreaterThan(100)
  await entry.click()
  await expect(page.locator('.knowledge-reader')).toBeVisible()
  await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeLessThan(2)
  await page.getByRole('button', { name: '返回知识库' }).click()
  await expect(page.locator('.knowledge-reader')).toHaveCount(0)
  await expect.poll(async () => Math.abs(await workspace.evaluate((element) => element.scrollTop) - previousTop)).toBeLessThan(2)
})


for (const width of [1440, 390]) {
  test(`Figma empty knowledge action and invalid field feedback remain usable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await openKnowledgeWorkspace(page)
    await commitSearch(page, 'figma-no-matching-knowledge-state')
    const empty = page.locator('.knowledge-results .native-empty-state')
    const glyph = empty.locator('[data-design-state-icon="file"]')
    await expect(glyph).toHaveCSS('width', '24px')
    await expect(glyph).toHaveCSS('height', '24px')
    expect(await glyph.evaluate((element) => getComputedStyle(element).maskImage)).toMatch(/^url\(/)
    await page.screenshot({ path: testInfo.outputPath('knowledge-empty.png') })
    await empty.getByRole('button', { name: '添加知识', exact: true }).click()
    const editor = page.getByRole('dialog', { name: '添加知识' })
    await editor.getByRole('textbox', { name: '来源链接', exact: true }).fill('example')
    await editor.getByRole('button', { name: '添加知识', exact: true }).click()
    for (const name of ['标题 必填', '分类 必填', '摘要 必填', '正文 必填', '来源链接']) {
      const field = editor.getByRole('textbox', { name, exact: true })
      await expect(field).toHaveAttribute('aria-invalid', 'true')
      const errorId = await field.getAttribute('aria-describedby')
      expect(errorId).toBeTruthy()
      await expect(page.locator(`[id="${errorId}"]`)).toBeVisible()
    }
    await page.screenshot({ path: testInfo.outputPath('knowledge-invalid.png') })
    const title = editor.getByRole('textbox', { name: '标题 必填', exact: true })
    await title.fill('修正后的知识标题')
    await expect(title).not.toHaveAttribute('aria-invalid')
    await expect(title).not.toHaveAttribute('aria-describedby')
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
  })
}

test('knowledge sync errors preserve readable details and reachable actions at large type', async ({ context, page }, info) => {
  const message = '同步失败：' + 'KnowledgeRevisionConflict'.repeat(8)
  let connected = false
  await context.route('**/api/load_personal_knowledge', route => route.fulfill(connected
    ? { json: { kind: route.request().postDataJSON().kind, entries: [], revision: '1' } }
    : { status: 400, json: { error: message } }))
  await page.setViewportSize({ width: 320, height: 844 })
  await openKnowledgeWorkspace(page)
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  const transfer = page.getByRole('region', { name: 'AI 知识保存与备份', exact: true })
  await transfer.locator('summary').click()
  const connect = transfer.getByRole('button', { name: '连接服务端（不上传本机）', exact: true })
  await connect.click()
  await expect(transfer.getByRole('alert')).toContainText(message)
  await transfer.locator('summary').click()
  await expect(transfer.getByRole('alert')).toBeVisible()
  await transfer.locator('summary').click()
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
    await expect.poll(() => transfer.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1)
    await expect.poll(() => transfer.evaluate(root => {
      const area = root.getBoundingClientRect()
      return [...root.querySelectorAll('p, button')].filter(element => {
        const box = element.getBoundingClientRect()
        return box.left < area.left - 1 || box.right > area.right + 1 || element.scrollWidth > element.clientWidth + 1
      }).map(element => element.textContent)
    })).toEqual([])
    await transfer.getByRole('alert').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`knowledge-error-${theme}.png`) })
  }
  connected = true
  await connect.click()
  await expect(transfer).toContainText('保存方式：服务端同步')
  await expect(transfer.getByRole('alert')).toBeHidden()
  await transfer.getByRole('button', { name: '切回原有本机知识', exact: true }).click()
  await expect(transfer).toContainText('保存方式：仅本机保存')
})