import { expect, test, type Locator, type Page } from '@playwright/test'
import { sourceArtifactOriginalText } from '../../src/sourceArtifact'

const IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlJ7ZkAAAAASUVORK5CYII='
const CODE = Array.from({ length: 48 }, (_, index) => `const value${index} = ${index};`).join('\n')
const HTML = '<h2>AI 完整流程</h2><ol start="3"><li><p>步骤首段</p><p>步骤续段</p></li></ol>'
  + '<ul><li><p><input type="checkbox" checked>已经完成</p></li><li><p><input type="checkbox">尚未完成</p></li></ul>'
  + '<table><tr><th>内容</th></tr><tr><td><p>单元格首段</p><p>单元格续段</p><ol start="4"><li>表内步骤</li></ol><pre><code class="language-js">alpha\n\n\nomega\u200d</code></pre></td></tr></table>'
  + '<table><tr><td colspan="2"><span class="katex-display" data-tex="\\begin{aligned}\na&amp;=b\\\\\nc&amp;=d\n\\end{aligned}"></span></td></tr></table>'
  + '<p>行内公式 <span class="katex" data-tex="\\frac{a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+a_{10}}{b_1+b_2+b_3+b_4+b_5+b_6}"></span> 后文</p>'
  + `<pre><code class="language-js">${CODE}</code></pre><p><img src="${IMAGE}" alt="正文图片"></p>`
  + Array.from({ length: 24 }, (_, index) => `<p>长文第${index + 1}段：${'长内容保存后仍需完整阅读。'.repeat(28)}</p>`).join('')
  + '<p>完整流程最终尾部</p>'

async function expectComplete(body: Locator) {
  await expect(body.locator('h2')).toHaveText('AI 完整流程')
  await expect(body.locator('ol').first()).toHaveAttribute('start', '3')
  await expect(body.locator('ol').first().locator('li > p')).toHaveCount(2)
  await expect(body.locator('input[type="checkbox"]')).toHaveCount(2)
  await expect(body.locator('input[type="checkbox"]').first()).toBeChecked()
  await expect(body.locator('input[type="checkbox"]').last()).not.toBeChecked()
  await expect(body.locator('table').first().locator('td > p')).toHaveCount(2)
  await expect(body.locator('table').first().locator('ol')).toHaveAttribute('start', '4')
  expect(await body.locator('table').first().locator('pre code').textContent()).toBe('alpha\n\n\nomega\u200d')
  await expect(body.locator('td[colspan="2"] .katex')).toHaveCount(1)
  await expect(body.locator('.katex')).toHaveCount(2)
  await expect(body.locator('.katex-error')).toHaveCount(0)
  await expect(body).toContainText('const value47 = 47;')
  await expect(body).toContainText('完整流程最终尾部')
  await expect(body.locator('.display-markdown-pending')).toHaveCount(0)
  const image = body.locator('img[alt="正文图片"]')
  await image.scrollIntoViewIfNeeded()
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const ending = body.getByText('完整流程最终尾部', { exact: true })
  await ending.scrollIntoViewIfNeeded()
  await expect(ending).toBeVisible()
  expect(await body.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(2)
  await body.locator('h2').scrollIntoViewIfNeeded()
}

async function pasteAndSave(page: Page, groupId: number, title: string, html: string, plain: string) {
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容', exact: true })
  // 已保存记录可继续留在选区；本轮明确只选择新粘贴的内容，避免误保存历史。
  const remove = dialog.getByRole('button', { name: /^移除第 \d+ 条内容$/ })
  while (await remove.count()) await remove.first().click()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(0)
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  await dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容', exact: true }).evaluate((element, value) => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', value.html)
    transfer.setData('text/plain', value.plain)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  }, { html, plain })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('textbox', { name: '第 1 条素材标题', exact: true }).fill(title)
  await dialog.getByRole('combobox', { name: '保存到素材库', exact: true }).selectOption(String(groupId))
  const saved = page.waitForResponse('**/api/add_complex_items')
  await dialog.getByRole('button', { name: '保存 1 条素材', exact: true }).click()
  const response = await saved
  expect(response.ok(), await response.text()).toBe(true)
  const result = await response.json()
  await expect(dialog.getByRole('status', { name: '本次采集与操作结果' })).toContainText('保存结果已确认')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  expect(result.insertedIds).toHaveLength(1)
  return Number(result.insertedIds[0])
}

// 复用隔离的 browser-service 后端；仅替换系统剪贴板，保存与重开均经过真实接口和数据库。
// 轻量验收可启动 scripts/run-e2e-server.mjs <端口> --api-only，再用 RTS_DEV_API_TARGET 指向它运行 Vite。
test('AI 内容粘贴保存刷新重开再复制粘贴，保留全文和原始来源', async ({ page, context }, info) => {
  test.setTimeout(60_000)
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      readText: () => Promise.reject(new DOMException('使用主动粘贴', 'NotAllowedError')),
      write: async (items: ClipboardItem[]) => {
        const content: Record<string, string> = {}
        for (const item of items) for (const type of item.types) content[type] = await (await item.getType(type)).text()
        Object.assign(window, { aiRoundtripCopy: content })
      },
    } })
  })
  const verified = await page.request.post('/api/verify_access', { data: { password: 'e2e-test' } })
  expect(verified.ok()).toBe(true)
  const { token } = await verified.json()
  const call = async (command: string, data: Record<string, unknown>) => {
    const response = await page.request.post(`/api/${command}`, { headers: { 'x-access-token': token }, data })
    expect(response.ok(), `${command}: ${await response.text()}`).toBe(true)
    return response.json()
  }
  const libraryName = `AI 闭环 ${info.project.name} ${Date.now()}`
  const created = await call('create_group', { name: libraryName })
  const groupId = Number(created.data.activeGroupId)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  const html = `${HTML}<p>${libraryName}</p>`
  const firstId = await pasteAndSave(page, groupId, 'AI 原始素材', html, 'AI 完整流程\n完整流程最终尾部')
  const first = await call('get_material_detail', { id: firstId })
  expect(sourceArtifactOriginalText(first.sourceArtifact, 'text/html')).toBe(html)
  expect(first.item.value).toContain('const value47 = 47;')

  const reopen = async (title: string) => {
    await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('main.app-ready')).toBeVisible()
    await page.locator('.material-library-card-main').filter({ hasText: libraryName }).click()
    await page.getByRole('button', { name: `查看素材详情：${title}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '素材详情', exact: true })
    await expect(dialog).toBeVisible()
    return dialog
  }
  let detail = await reopen('AI 原始素材')
  await expectComplete(detail.locator('.material-detail-copy-source'))
  await detail.screenshot({ path: info.outputPath('ai-reopened.png') })
  const copy = detail.getByRole('button', { name: '连排版一起复制，粘到文档或邮件里保留标题、列表和表格', exact: true })
  await copy.click()
  await expect(copy).toHaveText('已复制排版')
  const copied = await page.evaluate(() => (window as unknown as { aiRoundtripCopy: Record<string, string> }).aiRoundtripCopy)
  expect(copied['text/html']).not.toContain('media-result-card-meta')
  expect(copied['text/html']).not.toContain('display-quality-note')
  expect(copied['text/plain']).toContain('const value47 = 47;')
  expect(copied['text/plain']).toContain('完整流程最终尾部')
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  const secondId = await pasteAndSave(page, groupId, 'AI 往返素材', copied['text/html'], copied['text/plain'])
  detail = await reopen('AI 往返素材')
  await expectComplete(detail.locator('.material-detail-copy-source'))
  await detail.getByRole('button', { name: '编辑', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '编辑素材', exact: true })
  await editor.getByRole('textbox', { name: '标题', exact: true }).fill('AI 修改标题后素材')
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor).toBeHidden()
  const edited = await call('get_material_detail', { id: secondId })
  expect(sourceArtifactOriginalText(edited.sourceArtifact, 'text/html')).toBe(copied['text/html'])
  detail = await reopen('AI 修改标题后素材')
  await expectComplete(detail.locator('.material-detail-copy-source'))
  await detail.screenshot({ path: info.outputPath('ai-after-edit.png') })
})