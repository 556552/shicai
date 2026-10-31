import { expect, test, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const item = { id: 1, revision: 1, groupId: 1, title: null, value: '反馈端到端测试素材', itemType: 'text', enabled: true, weight: 1, assetCount: 0, contentHash: null, createdAt: '', updatedAt: '' }
const type = { key: 'supports', forwardName: '支持', reverseName: '被支持', symmetric: false, color: null, enabled: true, sortOrder: 1, learningRole: 'path' }
const source = { id: 1, groupId: 1, groupName: '反馈测试素材库', itemType: 'text', title: null, valuePreview: item.value }
const target = { ...source, id: 2, valuePreview: '间隔复习' }
const relation = { id: 1, revision: 1, sourceItemId: 1, targetItemId: 2, typeKey: type.key, type, source, target, context: '', createdAt: '', updatedAt: '' }

async function prepare(context: BrowserContext) {
  await mockFeedbackApp(context)
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    if (command === 'load_material_page') return route.fulfill({ json: { items: [item], total: 1, limit: 120, offset: 0, hasMore: false } })
    if (command === 'get_material_detail') return route.fulfill({ json: { item, assets: [] } })
    if (command === 'load_material_relation_summary') return route.fulfill({ json: { outgoingCount: 1, incomingCount: 0, total: 1 } })
    await route.fallback()
  })
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
}

async function openLibrary(page: Page) {
  await page.goto('/')
  await page.locator('[data-material-group-id] .material-library-card-main').first().click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
}

async function capture(page: Page, info: TestInfo, name: string) {
  const root = process.env.FIGMA_COMPLETION_ARTIFACTS
  await page.screenshot({ path: root ? `${root}/${name}-${info.project.name}.png` : info.outputPath(`${name}.png`) })
}

test('Figma relation deletion uses a recoverable nested confirmation and preserves its opener', async ({ page, context }, info) => {
  await prepare(context)
  let relations = [relation]
  let types = [type]
  let relationDeletes = 0
  let typeDeletes = 0
  let nativeDialogs = 0
  page.on('dialog', (dialog) => { nativeDialogs += 1; void dialog.dismiss() })
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    if (command === 'load_material_relations') return route.fulfill({ json: relations })
    if (command === 'list_material_relation_types') return route.fulfill({ json: types })
    if (command === 'load_material_graph') return route.fulfill({ json: { rootItemId: 1, engine: 'sql', configuredEngine: 'sql', fallbackReason: null, nodes: [source, target], edges: relations } })
    if (command === 'graph_projection_status') return route.fulfill({ json: { configuredEngine: 'sql', enabled: false, status: 'sql_only', pendingCount: 0, failedCount: 0, lastOutboxId: null, lastSuccessAt: null, lastRebuildAt: null, lastError: null, updatedAt: null } })
    if (command === 'delete_material_relation') {
      relationDeletes += 1
      if (relationDeletes === 1) return route.fulfill({ status: 503, json: { error: '关系暂未删除，请重试' } })
      relations = []
      return route.fulfill({ json: { deletedCount: 1, message: '关系已删除' } })
    }
    if (command === 'delete_material_relation_type') {
      typeDeletes += 1
      types = []
      return route.fulfill({ json: { deletedCount: 1, message: '类型已删除' } })
    }
    await route.fallback()
  })
  await openLibrary(page)
  await page.locator('.material-library-dialog .material-display-button').first().click()
  const detail = page.locator('.material-detail-dialog')
  await detail.getByRole('radio', { name: '关系', exact: true }).click()
  const remove = detail.getByRole('button', { name: '删除关系', exact: true })
  await remove.click()
  let confirm = page.getByRole('dialog', { name: '删除素材关系', exact: true })
  await expect(confirm.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await confirm.getByRole('button', { name: '取消', exact: true }).click()
  await expect(confirm).toHaveCount(0)
  await expect(remove).toBeFocused()
  expect(relationDeletes).toBe(0)
  await remove.click()
  confirm = page.getByRole('dialog', { name: '删除素材关系', exact: true })
  await confirm.getByRole('button', { name: '删除', exact: true }).click()
  await expect(confirm.getByRole('alert')).toContainText('关系暂未删除')
  await capture(page, info, 'relation-delete-retry')
  await confirm.getByRole('button', { name: '删除', exact: true }).click()
  await expect(confirm).toHaveCount(0)
  await expect(detail.getByText('尚未建立素材关系', { exact: true })).toBeVisible()
  await detail.getByRole('button', { name: '关系类型', exact: true }).click()
  const fields = detail.locator('.material-relation-type-editor')
  if (!info.project.use.isMobile) expect(await fields.evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length)).toBe(2)
  await detail.locator('.material-relation-type-options > summary').click()
  const removeType = detail.getByRole('button', { name: '删除关系类型', exact: true })
  await removeType.click()
  const typeConfirm = page.getByRole('dialog', { name: '删除关系类型', exact: true })
  await page.keyboard.press('Escape')
  await expect(typeConfirm).toHaveCount(0)
  await expect(removeType).toBeFocused()
  expect(typeDeletes).toBe(0)
  await removeType.click()
  await typeConfirm.getByRole('button', { name: '删除', exact: true }).click()
  await expect(typeConfirm).toHaveCount(0)
  expect(typeDeletes).toBe(1)
  expect(nativeDialogs).toBe(0)
})

test('Figma failed URL and repository imports retain parameters and expose a direct retry', async ({ page, context }, info) => {
  await prepare(context)
  let webAttempts = 0
  let webFailed = true
  let repositoryAttempts = 0
  let repositoryFailed = true
  const params: Array<Record<string, unknown>> = []
  await context.route('**/api/fetch_web_document', async (route) => {
    webAttempts += 1
    if (webFailed) return route.fulfill({ status: 503, json: { error: '无法读取网页，请稍后重试' } })
    return route.fulfill({ json: { url: 'https://example.com/article', finalUrl: 'https://example.com/article', contentType: 'text/html', html: '<html><body><article><h1>重试后的文章</h1><p>这是恢复读取后的正文内容。</p></article></body></html>', fetchedAt: '2026-10-26T12:00:00Z' } })
  })
  await context.route('**/api/snapshot_code_repository', async (route) => {
    repositoryAttempts += 1
    params.push(route.request().postDataJSON())
    if (repositoryFailed) return route.fulfill({ status: 503, json: { error: '无法读取仓库，请检查地址或稍后重试' } })
    return route.fulfill({ json: { version: 1, snapshot: { id: 'snapshot-1', sourceKey: 'source-1', sourceKind: 'remote', source: 'https://github.com/example/library.git', repositoryName: 'library', ref: 'main', commitSha: 'abc123', capturedAt: '', fileCount: 1, chunkCount: 1, totalBytes: 100, artifact: { kind: 'archive', fileName: 'repo.zip', fileSize: 100, contentHash: 'hash' } }, chunks: [{ id: 'chunk-1', stableKey: 'chunk-1', kind: 'file', symbolName: null, title: 'index.ts', text: 'export const restored = true', filePath: 'index.ts', language: 'typescript', startLine: 1, endLine: 1, contentHash: 'hash', sourceLabel: 'index.ts', sourceMeta: {} }], difference: { changed: false }, warnings: [], cached: false } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: '导入任务', exact: true }).click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: /导入文档|新建导入/ }).click()
  const dialog = page.getByRole('dialog', { name: '文档导入拆分', exact: true })
  await expect(dialog.locator('.document-preview-empty-state').getByRole('button', { name: '选择文档', exact: true })).toBeVisible()
  await expect(dialog.locator('[aria-label="搜索导入预览"]')).toBeVisible()
  await dialog.getByRole('textbox', { name: '网页地址', exact: true }).fill('https://example.com/article')
  await dialog.getByRole('button', { name: '导入网址', exact: true }).click()
  await expect(dialog.locator('.document-preview-empty-state')).toHaveAttribute('role', 'alert')
  await expect(dialog.getByRole('textbox', { name: '网页地址', exact: true })).toHaveValue('https://example.com/article')
  await capture(page, info, 'import-source-error')
  webFailed = false
  await dialog.locator('.document-preview-empty-state').getByRole('button', { name: '重试', exact: true }).click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  expect(webAttempts).toBeGreaterThanOrEqual(2)
  await expect(dialog.locator('[aria-label="搜索导入预览"]')).toBeVisible()
  await dialog.locator('.document-preview-item').getByRole('checkbox').first().uncheck()
  await dialog.locator('.document-preview-item').getByRole('checkbox').first().check()
  await dialog.getByRole('button', { name: '更多来源', exact: true }).click()
  await dialog.getByRole('textbox', { name: '代码仓库地址', exact: true }).fill('https://github.com/example/library.git')
  await dialog.getByRole('textbox', { name: 'Git 分支、标签或提交', exact: true }).fill('main')
  await dialog.getByRole('button', { name: '导入仓库', exact: true }).click()
  const retry = dialog.getByRole('button', { name: '重试导入仓库', exact: true })
  await expect(retry).toBeVisible()
  repositoryFailed = false
  await retry.click()
  await expect(dialog.locator('.document-preview-item')).toHaveCount(1)
  expect(repositoryAttempts).toBeGreaterThanOrEqual(2)
  expect(params.at(-1)).toEqual(params[0])
  await expect(dialog.locator('.document-import-footer')).toContainText('library')
})