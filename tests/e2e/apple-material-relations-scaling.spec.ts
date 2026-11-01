import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const item = { id: 1, revision: 1, groupId: 1, title: '素材关系检查', itemType: 'text', value: '以关联资料组织学习内容。', tags: [], enabled: true, weight: 1, assetCount: 0, contentHash: null, createdAt: '', updatedAt: '' }
const type = { key: 'references', forwardName: '引用', reverseName: '被引用', symmetric: false, enabled: true, color: null, sortOrder: 1, learningRole: 'path' }
const nodes = [1, 2].map(id => ({ id, title: id === 1 ? item.title : '关联资料', groupId: 1, groupName: '资料库', itemType: 'text', valuePreview: '可用于关联的学习内容。' }))
const graph = { rootItemId: 1, nodes, edges: [], engine: 'sql', fallbackReason: null }

async function openRelations(context: BrowserContext, page: Page) {
  await mockFeedbackApp(context, { data: { items: [item] } })
  for (const [command, response] of Object.entries({
    load_material_page: { items: [item], total: 1, limit: 60, offset: 0, hasMore: false },
    get_material_detail: { item, assets: [] }, load_material_versions: [],
    load_material_relation_summary: { total: 0, outgoingCount: 0, incomingCount: 0 },
    load_material_relations: [], list_material_relation_types: [type],
    load_material_graph: graph, load_material_group_graph: graph,
    graph_projection_status: { enabled: false }, search_material_relation_targets: [nodes[1]],
  })) await context.route(`**/api/${command}`, route => route.fulfill({ json: response }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?workspace=materials')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-display-button').first().click()
  const detail = page.locator('.material-detail-dialog')
  await detail.getByRole('radio', { name: '关系', exact: true }).click()
  await expect(detail.getByRole('button', { name: '建立关系', exact: true }).first()).toBeEnabled()
  return detail
}

test('relation editor preserves full direction labels, touch fields and saving at large type', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 })
  const detail = await openRelations(context, page)
  let saved: Record<string, unknown> | null = null
  await context.route('**/api/save_material_relation', route => {
    saved = route.request().postDataJSON()
    return route.fulfill({ json: { id: 1, revision: 1, message: '关系已保存' } })
  })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await detail.getByRole('button', { name: '建立关系', exact: true }).first().click()
  const editor = detail.locator('.material-relation-editor')
  await expect(editor.getByRole('option', { name: /关联资料/ })).toBeVisible()
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
    await expect.poll(() => editor.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1)
    const geometry = await editor.evaluate(root => ({
      fields: [...root.querySelectorAll('input, select')].map(node => node.getBoundingClientRect().height),
      clipped: [...root.querySelectorAll('.native-segmented-option span')].filter(node => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1).map(node => node.textContent),
      escaped: [...root.querySelectorAll('.native-segmented-option')].filter(node => {
        const bounds = node.parentElement!.getBoundingClientRect(), box = node.getBoundingClientRect()
        return box.right > bounds.right + 1 || box.bottom > bounds.bottom + 1
      }).map(node => node.textContent),
    }))
    expect(geometry.fields.every(height => height >= 88)).toBe(true)
    expect(geometry.clipped).toEqual([])
    expect(geometry.escaped).toEqual([])
    await page.screenshot({ path: info.outputPath(`relations-large-${theme}.png`) })
  }
  await editor.getByRole('radio', { name: '目标 → 当前素材', exact: true }).click()
  await editor.getByRole('option', { name: /关联资料/ }).click()
  await editor.getByRole('button', { name: '保存关系', exact: true }).click()
  await expect(editor).toBeHidden()
  expect(saved).toMatchObject({ sourceItemId: 2, targetItemId: 1, typeKey: 'references' })
})

test('graph workbench contains header footer and filters while retaining refresh and close', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const detail = await openRelations(context, page)
  await detail.getByRole('radio', { name: '图谱', exact: true }).click()
  const opener = detail.getByRole('button', { name: '打开图谱工作台', exact: true })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: '图谱工作台', exact: true })
  await expect(dialog.locator('.material-graph-canvas')).toBeVisible()
  // 常规桌面尺寸不随适配改动漂移；触屏场景由公共控件令牌决定最小高度。
  if (!info.project.use.hasTouch) {
    await expect(dialog.locator('.native-dialog-header')).toHaveCSS('height', '83px')
    await expect(dialog.locator('.native-dialog-footer')).toHaveCSS('height', '68px')
    await expect(dialog.getByRole('combobox', { name: '关系类型', exact: true })).toHaveCSS('height', '36px')
    await page.screenshot({ path: info.outputPath('graph-default.png') })
  }
  for (const [width, fontSize] of [[390, 16], [320, 32]]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      const layout = () => dialog.evaluate(root => {
        const box = root.getBoundingClientRect()
        const outside = [...root.querySelectorAll('.native-dialog-header, .native-dialog-footer, .material-graph-workbench-footer, .native-dialog-title')].filter(node => {
          const rect = node.getBoundingClientRect()
          return rect.top < box.top - 1 || rect.bottom > box.bottom + 1 || rect.left < box.left - 1 || rect.right > box.right + 1
        })
        return { overflow: root.scrollWidth - root.clientWidth, outside: outside.map(node => node.className), fields: [...root.querySelectorAll('input, select')].map(node => node.getBoundingClientRect().height) }
      })
      await expect.poll(async () => (await layout()).outside).toEqual([])
      const geometry = await layout()
      expect(geometry.overflow).toBeLessThanOrEqual(1)
      await expect.poll(async () => Math.min(...(await layout()).fields)).toBeGreaterThanOrEqual(44 * fontSize / 16)
      await page.screenshot({ path: info.outputPath(`graph-${width}-${fontSize}-${theme}.png`) })
    }
  }
  await dialog.getByRole('combobox', { name: '深度', exact: true }).selectOption('3')
  const refreshed = page.waitForRequest(request => request.url().endsWith('/api/load_material_group_graph') && request.postDataJSON()?.depth === 3)
  await dialog.getByRole('button', { name: '刷新图谱', exact: true }).click()
  await refreshed
  await expect(dialog.locator('.material-graph-canvas')).toBeVisible()
  await dialog.locator('.native-dialog-footer').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('relationship suggestions keep long previews keyboard accessible and confirmation usable', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 })
  const detail = await openRelations(context, page)
  const candidate = { ...nodes[1], title: '推荐资料' + 'ReferenceMaterial'.repeat(10), valuePreview: '阅读预览正文并核对关联的依据。'.repeat(35) }
  await context.route('**/api/load_material_relation_suggestions', route => route.fulfill({ json: { itemId: 1, suggestions: [{ item: candidate, score: 10, reasons: ['共享主题：' + 'KnowledgeGraph'.repeat(12)] }], candidateCount: 1, limited: false, sourceIsolated: true, terms: ['知识图谱'] } }))
  let saved: Record<string, unknown> | null = null
  await context.route('**/api/save_material_relation', route => {
    saved = route.request().postDataJSON()
    return route.fulfill({ json: { id: 1, revision: 1, message: '关系已保存' } })
  })
  await detail.getByRole('radio', { name: '关联建议', exact: true }).click()
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  const preview = detail.locator('.material-relation-suggestion-preview')
  await expect(preview).toHaveText(candidate.valuePreview)
  const suggestions = detail.getByRole('region', { name: '素材关联建议', exact: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
    await preview.evaluate(root => { root.scrollTop = 0 })
    await preview.focus()
    await expect(preview).toBeFocused()
    await preview.press('ArrowDown')
    await expect.poll(() => preview.evaluate(root => root.scrollTop)).toBeGreaterThan(0)
    await expect.poll(() => suggestions.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1)
    // 标题与预览共用主文字令牌；等待 WebKit 的继承色刷新后再取深色截图。
    const textColor = await detail.locator('.material-detail-header-copy>strong').evaluate(root => getComputedStyle(root).color)
    await expect(preview).toHaveCSS('color', textColor)
    await page.screenshot({ path: info.outputPath(`suggestions-${theme}.png`) })
  }
  const opener = detail.getByRole('button', { name: '选择关系', exact: true })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: '确认素材关系', exact: true })
  await dialog.getByRole('combobox', { name: '关系类型', exact: true }).selectOption('references')
  await dialog.getByRole('combobox', { name: '关系方向', exact: true }).selectOption('incoming')
  await dialog.getByRole('textbox', { name: '关系说明', exact: true }).fill('已核对正文末尾的关联依据。')
  expect(await dialog.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1)
  await dialog.getByRole('button', { name: '确认建立关系', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(saved).toMatchObject({ sourceItemId: 2, targetItemId: 1, typeKey: 'references', context: '已核对正文末尾的关联依据。' })
})