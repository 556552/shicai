import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { LibraryFile, LibraryFileResource } from '../../src/libraryFileTypes'

test.use({ actionTimeout: 5000 })

const DATE = '2026-10-07 10:00:00'
const SOURCE = '# 已保存文档\n\n上传异常不能影响原正文。'
const fileInput = (page: Page) => page.locator('.library-file-drop-zone input[type="file"]').first()
const uploadRow = (page: Page, name: string) => page.locator('.library-file-upload-row').filter({ hasText: name })
type Attempt = { name: string; path: string; parent: string | null; role: string | null; requestId: string | null; bytes: Buffer }

function appData() {
  return {
    activeGroupId: 1, categories: [], dbConfig: { driver: 'sqlite', path: '/tmp/upload-click.sqlite', host: '', password: '', port: 0, user: '', database: 'fixture' }, status: { ok: true, message: 'upload fixture' },
    groups: [{ id: 1, categoryId: null, name: '上传验证库', displayConfig: null, itemCount: 0, enabledCount: 0, createdAt: DATE, updatedAt: DATE }], items: [],
    materialPage: { total: 0, limit: 120, offset: 0, hasMore: false }, history: [], historyPage: { total: 0, limit: 80, offset: 0, hasMore: false }, presets: [], quoteGroups: [], quoteItems: [], tagStats: [],
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, theme: 'light', language: 'zh-CN', resultDensity: 'standard', resultDisplayMode: 'auto', memoryEnabled: true, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryDesiredRetention: 0.9, memoryMaxDailyReviews: 50 },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 0, totalReviews: 0 } },
  }
}

async function mockUploads(context: BrowserContext, options: { failFirst?: string[]; holdFirst?: string; maxFileBytes?: number } = {}) {
  const data = appData()
  const fileFor = (id: number, name: string, size: number, path = name): LibraryFile => ({ id, groupId: 1, fileName: name, mimeType: name.endsWith('.md') ? 'text/markdown' : 'application/octet-stream', fileSize: size, contentHash: String(id), relativePath: path, revision: 1, createdAt: DATE, updatedAt: DATE, previewKind: name.endsWith('.md') ? 'markdown' : 'download', previewStatus: name.endsWith('.md') ? 'ready' : 'unsupported' })
  const files = [fileFor(1, '已保存.md', Buffer.byteLength(SOURCE))]
  const resources: LibraryFileResource[] = []
  const attempts: Attempt[] = []
  const queries: string[] = []
  const directoryUpdates: Array<{ id: number; directories: string[] }> = []
  const release: Array<() => void> = []
  function complete(response: ServerResponse, attempt: Attempt, mimeType: string) {
    if (response.destroyed) return
    let body: unknown
    if (attempt.parent) {
      const file = files.find((entry) => entry.id === Number(attempt.parent))!
      const resource: LibraryFileResource = { id: 100 + attempts.length, fileId: file.id, fileName: attempt.name, relativePath: attempt.path, fileSize: attempt.bytes.length, mimeType, role: attempt.role === 'snapshot' ? 'snapshot' : 'resource', url: `/api/library-files/${file.id}/resources/${100 + attempts.length}?ticket=fixture` }
      resources.push(resource); body = { file, resource, message: '资源已保存' }
    } else {
      const file = fileFor(files.length + 1, attempt.name, attempt.bytes.length, attempt.path)
      files.push(file); body = { file, message: '原文件已保存' }
    }
    response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(body))
  }
  // 中文注释：通过真实 HTTP 接收 File 流；WebKit 的请求拦截器不保证暴露上传正文。
  const server = createServer((request, response) => {
    response.setHeader('access-control-allow-origin', String(request.headers.origin || '*'))
    response.setHeader('access-control-allow-credentials', 'true')
    response.setHeader('access-control-allow-methods', 'POST, OPTIONS')
    response.setHeader('access-control-allow-headers', String(request.headers['access-control-request-headers'] || 'content-type'))
    if (request.method === 'OPTIONS') { response.end(); return }
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const url = new URL(request.url!, 'http://127.0.0.1')
      const attempt: Attempt = { name: url.searchParams.get('name')!, path: url.searchParams.get('path')!, parent: url.searchParams.get('parentFileId'), role: url.searchParams.get('role'), requestId: url.searchParams.get('requestId'), bytes: Buffer.concat(chunks) }
      attempts.push(attempt)
      const first = attempts.filter((entry) => entry.name === attempt.name).length === 1
      if (first && options.failFirst?.includes(attempt.name)) { response.statusCode = 503; response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ error: '资源保存模拟失败', code: 'CLICK_TEST_FAILURE' })); return }
      const save = () => complete(response, attempt, String(request.headers['content-type'] || 'application/octet-stream'))
      if (first && options.holdFirst === attempt.name) release.push(save)
      else save()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  context.on('close', () => { server.closeAllConnections(); server.close() })
  await context.route('**/api/**', async (route) => {
    const request = route.request(), url = new URL(request.url()), command = url.pathname.split('/').pop()!
    if (url.pathname.includes('/library-files/upload')) { await route.continue({ url: `http://127.0.0.1:${port}${url.pathname}${url.search}` }); return }
    if (url.pathname.includes('/library-files/')) { await route.fulfill({ body: SOURCE, contentType: 'text/markdown' }); return }
    const payload = request.method() === 'POST' ? request.postDataJSON() as Record<string, unknown> : {}
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'load_material_page') body = { ...data.materialPage, items: [] }
    if (command === 'load_items_for_groups') body = []
    if (command === 'load_history_page') body = { ...data.historyPage, items: [] }
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command)) body = []
    if (command === 'list_background_assets') body = { items: [], hasMore: false, limit: 80, offset: 0, total: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') body = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'load_learning_overview') body = { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] } }
    if (command === 'load_tag_center') body = { tags: [], total: 0 }
    if (command === 'load_open_capabilities') body = { settings: { webhook: { enabled: false, events: [], secret: '', url: '' } } }
    if (command === 'load_workflow_launcher_state') body = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'manual', onboardingVersion: 0 }
    if (command === 'load_library_file_capabilities') body = { maxFileBytes: options.maxFileBytes ?? 128 * 1024 * 1024, maxResources: 1000, maxDirectories: 1000, maxTextBytes: 8 * 1024 * 1024 }
    if (command === 'list_library_files') { const query = String(payload.query ?? ''); queries.push(query); const matching = files.filter((file) => `${file.fileName} ${file.relativePath}`.includes(query)); body = { items: matching, total: matching.length, limit: 40, offset: 0, hasMore: false } }
    if (command === 'get_library_file') {
      const file = files.find((entry) => entry.id === Number(payload.id))!
      body = { file, resources: resources.filter((entry) => entry.fileId === file.id), outline: [], originalUrl: `/api/library-files/${file.id}/original?ticket=fixture`, content: SOURCE, preview: { kind: file.previewKind, status: file.previewStatus, url: `/api/library-files/${file.id}/original?ticket=fixture` } }
    }
    if (command === 'update_library_file_directories') { directoryUpdates.push(payload as { id: number; directories: string[] }); body = { message: '目录已保存' } }
    await route.fulfill({ json: body })
  })
  return { attempts, files, resources, directoryUpdates, queries, release }
}

async function openFiles(page: Page) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.material-library-card-main').filter({ hasText: '上传验证库' }).click()
  if (!await page.locator('.material-add-disclosure').evaluate((element: HTMLDetailsElement) => element.open)) await page.locator('.material-add-disclosure > summary').click()
  await page.getByRole('button', { name: '文件保存', exact: true }).click()
  await expect(page.getByRole('region', { name: '文件保存中转' })).toBeVisible()
}

/** 验证真正可阅读的布局，不以未被 CSS 隐藏代替屏幕内可用空间。 */
async function expectErrorAndReadingBounds(viewer: Locator) {
  await viewer.getByRole('button', { name: '更多文件操作', exact: true }).click()
  const refresh = viewer.getByRole('menuitem', { name: '刷新文件详情', exact: true })
  await expect(refresh).toBeEnabled()
  await refresh.press('Escape')
  await expect.poll(() => viewer.evaluate((root) => {
    const shell = root.querySelector('.library-file-viewer')!.getBoundingClientRect()
    const error = root.querySelector('[role="alert"]')!.getBoundingClientRect()
    const content = root.querySelector('.library-file-content')!.getBoundingClientRect()
    const text = root.querySelector('.library-file-content .display-markdown')!.getBoundingClientRect()
    const issues: string[] = []
    const within = (box: DOMRect, parent: DOMRect) => box.left >= parent.left - 1 && box.top >= parent.top - 1 && box.right <= parent.right + 1 && box.bottom <= parent.bottom + 1
    if (!within(error, shell)) issues.push('错误提示超出对话框')
    if (!within(content, shell)) issues.push('阅读区超出对话框')
    if (content.bottom > innerHeight + 1 || content.right > innerWidth + 1) issues.push('阅读区超出屏幕')
    if (error.bottom > content.top + 1) issues.push('错误提示遮挡阅读区')
    if (content.height < Math.min(240, innerHeight * 0.25)) issues.push('阅读区没有保留可用高度')
    if (!within(text, content)) issues.push('短文正文被裁剪')
    return issues
  })).toEqual([])
}

async function directoryPicker(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', { value: async () => ({ kind: 'directory', name: '文件包', async *values() {
      yield { kind: 'file', name: 'readme.md', getFile: async () => new File(['# 主文档'], 'readme.md', { type: 'text/markdown' }) }
      yield { kind: 'file', name: '其他.md', getFile: async () => new File(['# 备选主文档'], '其他.md', { type: 'text/markdown' }) }
      yield { kind: 'directory', name: '空目录', async *values() {} }
    } }) })
  })
}

const diagnostics = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => { const errors: string[] = []; diagnostics.set(page, errors); page.on('pageerror', (error) => errors.push(error.message)) })
test.afterEach(({ page }) => { expect(diagnostics.get(page), '上传点击过程中没有未捕获异常').toEqual([]) })

test('上传中取消后可重试，保留请求 ID 与原件字节', async ({ context, page }) => {
  const state = await mockUploads(context, { holdFirst: 'cancel.bin' })
  await openFiles(page)
  const bytes = Buffer.from([0, 255, 13, 10, 73])
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '选择文件', exact: true }).click()
  await (await chooser).setFiles({ name: 'cancel.bin', mimeType: 'application/octet-stream', buffer: bytes })
  await expect.poll(() => state.attempts.length).toBe(1)
  await page.getByRole('button', { name: '取消上传', exact: true }).click()
  await expect(uploadRow(page, 'cancel.bin')).toContainText('上传已取消，可重试')
  state.release.forEach((release) => release())
  await uploadRow(page, 'cancel.bin').getByRole('button', { name: '重试', exact: true }).click()
  await expect(uploadRow(page, 'cancel.bin')).toContainText('已保存')
  expect(state.attempts).toHaveLength(2)
  expect(state.attempts[1].requestId).toBe(state.attempts[0].requestId)
  expect(state.attempts[1].bytes.equals(bytes)).toBe(true)
})

test('批量取消将等待文件转为可重试，并逐项恢复', async ({ context, page }) => {
  const state = await mockUploads(context, { holdFirst: 'first.txt' })
  await openFiles(page)
  await fileInput(page).setInputFiles([{ name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('first') }, { name: 'waiting.txt', mimeType: 'text/plain', buffer: Buffer.from('waiting') }])
  await expect.poll(() => state.attempts.length).toBe(1)
  await expect(uploadRow(page, 'waiting.txt')).toContainText('等待上传')
  await page.getByRole('button', { name: '取消上传', exact: true }).click()
  await expect(uploadRow(page, 'waiting.txt')).toContainText('尚未上传，可重试')
  await expect(uploadRow(page, 'first.txt')).toContainText('上传已取消，可重试')
  await expect(page.locator('.library-file-uploads').getByRole('alert')).toContainText('已保存 0 个文件，2 个未完成')
  state.release.forEach((release) => release())
  await uploadRow(page, 'waiting.txt').getByRole('button', { name: '重试', exact: true }).click()
  await expect(uploadRow(page, 'waiting.txt')).toContainText('已保存')
  await expect(page.locator('.library-file-uploads').getByRole('status')).toContainText('已保存 1 个文件')
  await uploadRow(page, 'first.txt').getByRole('button', { name: '重试', exact: true }).click()
  await expect(uploadRow(page, 'first.txt')).toContainText('已保存')
  expect(state.attempts.map((entry) => entry.name)).toEqual(['first.txt', 'waiting.txt', 'first.txt'])
})

test('主文档失败后重试整个文件包，资源仍关联主文档并保留空目录', async ({ context, page }) => {
  const state = await mockUploads(context, { failFirst: ['readme.md'] })
  await directoryPicker(page); await openFiles(page)
  await page.getByRole('button', { name: '文档与资源目录', exact: true }).click()
  await page.getByRole('button', { name: '保存完整文件包', exact: true }).click()
  await expect(page.getByRole('button', { name: '重试完整文件包', exact: true })).toBeVisible()
  expect(state.attempts).toHaveLength(1)
  await expect(uploadRow(page, '其他.md')).toContainText('主文档尚未保存')
  await expect(uploadRow(page, '其他.md').getByRole('button', { name: '重试', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '重试完整文件包', exact: true }).click()
  await expect(page.locator('.library-file-upload-row').filter({ hasText: '已保存' })).toHaveCount(2)
  expect(state.attempts.map((entry) => entry.name)).toEqual(['readme.md', 'readme.md', '其他.md'])
  expect(state.attempts[1].requestId).toBe(state.attempts[0].requestId)
  expect(state.attempts[2]).toMatchObject({ parent: '2', role: 'resource', path: '文件包/其他.md' })
  expect(state.directoryUpdates).toEqual([{ id: 2, directories: ['文件包', '文件包/空目录'] }])
})

for (const partialSuccess of [false, true]) {
  test(`关联资源${partialSuccess ? '部分成功后' : ''}上传失败在当前查看器可见，关闭后可重试恢复`, async ({ context, page }) => {
    const state = await mockUploads(context, { failFirst: ['failed-resource.txt'] })
    await openFiles(page)
    await page.locator('.library-file-open').filter({ hasText: '已保存.md' }).click()
    const viewer = page.getByRole('dialog', { name: '查看文件：已保存.md' })
    const chooser = page.waitForEvent('filechooser')
    await viewer.getByRole('button', { name: '添加资源', exact: true }).click()
    await (await chooser).setFiles([
      ...(partialSuccess ? [{ name: 'done-resource.txt', mimeType: 'text/plain', buffer: Buffer.from('saved resource') }] : []),
      { name: 'failed-resource.txt', mimeType: 'text/plain', buffer: Buffer.from('resource') },
    ])
    await expect.poll(() => state.attempts.length).toBe(partialSuccess ? 2 : 1)
    await expect(viewer.getByRole('alert')).toContainText('资源保存模拟失败', { timeout: 3000 })
    await expect(viewer.getByRole('alert')).toContainText(`已保存 ${partialSuccess ? 1 : 0} 个文件，1 个未完成`)
    await expect(viewer.locator('.display-markdown')).toContainText('上传异常不能影响原正文')
    await expectErrorAndReadingBounds(viewer)
    await viewer.getByRole('button', { name: '关闭文件查看器' }).click()
    await expect(page.locator('.library-file-uploads').getByRole('alert')).toContainText('资源保存模拟失败')
    await uploadRow(page, 'failed-resource.txt').getByRole('button', { name: '重试', exact: true }).click()
    await expect(uploadRow(page, 'failed-resource.txt')).toContainText('已保存')
    await expect(page.locator('.library-file-uploads').getByRole('status')).toContainText('已保存 1 个文件')
    expect(state.attempts.at(-1)).toMatchObject({ parent: '1', role: 'resource' })
    expect(state.resources).toHaveLength(partialSuccess ? 2 : 1)
  })
}

test('查看器添加超限资源显示具体失败且不发送上传请求', async ({ context, page }) => {
  const state = await mockUploads(context, { maxFileBytes: 64 })
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '已保存.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：已保存.md' })
  const chooser = page.waitForEvent('filechooser')
  await viewer.getByRole('button', { name: '添加资源', exact: true }).click()
  await (await chooser).setFiles({ name: 'oversize.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(128) })
  await expect(viewer.getByRole('alert')).toContainText('单文件超过当前保存上限')
  expect(state.attempts).toHaveLength(0)
  await expect(viewer.locator('.display-markdown')).toContainText('上传异常不能影响原正文')
  await expectErrorAndReadingBounds(viewer)
})

test('清除成功记录与移除失败记录互不影响已保存原件', async ({ context, page }) => {
  const state = await mockUploads(context, { failFirst: ['failed.txt'] })
  await openFiles(page)
  await fileInput(page).setInputFiles([{ name: 'done.txt', mimeType: 'text/plain', buffer: Buffer.from('done') }, { name: 'failed.txt', mimeType: 'text/plain', buffer: Buffer.from('failed') }])
  await expect(uploadRow(page, 'failed.txt')).toContainText('资源保存模拟失败')
  await page.getByRole('button', { name: '清除完成记录', exact: true }).click()
  await expect(uploadRow(page, 'done.txt')).toHaveCount(0)
  await expect(uploadRow(page, 'failed.txt')).toHaveCount(1)
  await uploadRow(page, 'failed.txt').getByRole('button', { name: '移除上传记录' }).click()
  await expect(page.locator('.library-file-uploads')).toHaveCount(0)
  await expect(page.locator('.library-file-open').filter({ hasText: 'done.txt' })).toBeVisible()
  expect(state.files.map((entry) => entry.fileName)).toEqual(['已保存.md', 'done.txt'])
})

test('拖放普通文件保存原件字节与文件名', async ({ context, page }) => {
  const state = await mockUploads(context)
  await openFiles(page)
  const transfer = await page.evaluateHandle(() => { const data = new DataTransfer(); data.items.add(new File([new Uint8Array([0, 255, 19, 10])], 'drag.bin', { type: 'application/octet-stream' })); return data })
  await page.locator('.library-file-drop-zone').dispatchEvent('dragover', { dataTransfer: transfer })
  await expect(page.locator('.library-file-drop-zone')).toHaveClass(/dragging/)
  await page.locator('.library-file-drop-zone').dispatchEvent('drop', { dataTransfer: transfer })
  await expect(uploadRow(page, 'drag.bin')).toContainText('已保存')
  expect(state.attempts[0].bytes.equals(Buffer.from([0, 255, 19, 10]))).toBe(true)
  expect(state.attempts[0]).toMatchObject({ name: 'drag.bin', path: 'drag.bin', parent: null })
  await transfer.dispose()
})

test('目录包可取消再选择，修改主文档后按当前选择保存', async ({ context, page }) => {
  const state = await mockUploads(context)
  await directoryPicker(page); await openFiles(page)
  await page.getByRole('button', { name: '文档与资源目录', exact: true }).click()
  await page.getByLabel('文件包主文档').selectOption('文件包/其他.md')
  await page.locator('.library-file-bundle').getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('.library-file-bundle')).toHaveCount(0)
  expect(state.attempts).toHaveLength(0)
  await page.getByRole('button', { name: '文档与资源目录', exact: true }).click()
  await page.getByLabel('文件包主文档').selectOption('文件包/其他.md')
  await page.getByRole('button', { name: '保存完整文件包', exact: true }).click()
  await expect(page.locator('.library-file-upload-row').filter({ hasText: '已保存' })).toHaveCount(2)
  expect(state.attempts[0]).toMatchObject({ name: '其他.md', path: '文件包/其他.md', parent: null })
  expect(state.attempts[1]).toMatchObject({ name: 'readme.md', parent: '2', role: 'resource' })
})

test('文件搜索 Escape 依次清空、返回素材与关闭素材库，并逐层还原焦点', async ({ context, page }) => {
  const state = await mockUploads(context)
  await openFiles(page)
  const library = page.locator('.material-library-dialog-overlay')
  await page.getByRole('button', { name: '更多文件工具', exact: true }).click()
  await page.getByRole('menuitem', { name: '显示搜索与文件工具', exact: true }).click()
  const search = page.getByRole('searchbox', { name: '搜索文件', exact: true })
  await search.fill('不存在的文件')
  await expect(page.locator('.library-file-empty')).toContainText('没有匹配的文件')
  expect(state.queries.at(-1)).toBe('不存在的文件')
  await search.press('Escape')
  await expect(search).toHaveValue('', { timeout: 2000 })
  await expect(library).toBeVisible()
  await expect(search).toBeFocused()
  await expect(page.locator('.library-file-open').filter({ hasText: '已保存.md' })).toBeVisible()
  expect(state.queries.at(-1)).toBe('')
  await search.press('Escape')
  await expect(library).toBeVisible()
  const filesOpener = library.getByRole('button', { name: '文件保存', exact: true })
  await expect(filesOpener).toBeFocused()
  await filesOpener.press('Escape')
  await expect(library).toBeHidden()
  await expect(page.locator('.material-library-card-main').filter({ hasText: '上传验证库' })).toBeFocused()
})

test('文件保存中转在大字号下完整显示标题、失败状态与重试操作', async ({ context, page }, info) => {
  const name = '需要重新上传的完整学习文档与附件.txt'
  const state = await mockUploads(context, { failFirst: [name] })
  state.files[0].fileName = '完整学习方法与复习资料归档.md'
  state.files[0].relativePath = state.files[0].fileName
  await openFiles(page)
  await fileInput(page).setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('test') })
  const row = uploadRow(page, name)
  await expect(row).toContainText('资源保存模拟失败')
  await page.setViewportSize({ width: 320, height: 900 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  const result = page.locator('.library-file-uploads').getByRole('alert')
  await expect(result).toContainText('资源保存模拟失败')
  await expect(page.locator('.system-status-notice')).toHaveCount(0)
  // 上传反馈随队列排版，不需要先关闭浮层才能继续重试；全局通知布局由 native-toast-layout 单独覆盖。
  await expect.poll(() => result.evaluate((notice) => {
    const bounds = notice.getBoundingClientRect()
    const queue = notice.parentElement!.getBoundingClientRect()
    const table = notice.parentElement!.querySelector('.library-file-upload-table')!.getBoundingClientRect()
    return notice.scrollWidth <= notice.clientWidth + 1 && bounds.left >= queue.left && bounds.right <= queue.right && bounds.bottom <= table.top
  })).toBe(true)
  for (const scene of [{ width: 1440, size: 16, theme: 'light' }, { width: 1440, size: 32, theme: 'dark' }, { width: 390, size: 32, theme: 'light' }, { width: 320, size: 16, theme: 'light' }, { width: 320, size: 32, theme: 'dark' }]) {
    await page.setViewportSize({ width: scene.width, height: 900 })
    await page.evaluate(({ size, theme }) => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = theme }, scene)
    // 检查实际排版尺寸：仅有 scrollWidth 断言会遗漏被压成零宽的状态列。
    await expect.poll(() => page.locator('.library-files-dialog').evaluate((root) => {
      const header = root.querySelector<HTMLElement>('.material-library-dialog-header')!
      const title = header.querySelector<HTMLElement>('strong')!
      const upload = root.querySelector<HTMLElement>('.library-file-upload-row:not(.library-file-upload-head)')!
      const status = upload.querySelector('small')!.getBoundingClientRect()
      const bounds = upload.getBoundingClientRect(), headerBounds = header.getBoundingClientRect()
      const issue: string[] = []
      if (title.scrollWidth > title.clientWidth + 1) issue.push('标题被省略')
      if (status.width < Math.min(100, bounds.width / 2)) issue.push('上传状态被压缩')
      for (const child of [...header.children, ...upload.children]) {
        const rect = child.getBoundingClientRect(), parent = child.parentElement === header ? headerBounds : bounds
        if (rect.left < parent.left - 1 || rect.right > parent.right + 1) issue.push('操作越过容器')
        if (child.parentElement === header && (rect.top < parent.top || rect.bottom > parent.bottom)) issue.push('标题栏裁切')
      }
      return issue
    })).toEqual([])
    if (scene.width === 1440 && scene.size === 16) await expect.poll(() => page.locator('.library-files-dialog > header').evaluate((node) => node.getBoundingClientRect().height)).toBe(83)
    if (scene.width === 320 && scene.size === 32) {
      await row.scrollIntoViewIfNeeded()
      await page.locator('.library-files-dialog').screenshot({ path: info.outputPath('file-upload-320-dark-large.png') })
    }
  }
  await row.getByRole('button', { name: '重试', exact: true }).click()
  await expect(row).toContainText('已保存')
  expect(state.attempts).toHaveLength(2)
  expect(state.attempts[1].requestId).toBe(state.attempts[0].requestId)
  await expect(page.locator('.library-file-uploads').getByRole('status')).toContainText('已保存 1 个文件')
  await row.getByRole('button', { name: '移除上传记录', exact: true }).click()
  await expect(row).toHaveCount(0)
  await page.locator('.library-file-open').filter({ hasText: state.files[0].fileName }).click()
  const viewer = page.getByRole('dialog', { name: `查看文件：${state.files[0].fileName}` })
  await expect(viewer.locator('.library-file-content')).toContainText('上传异常不能影响原正文')
  await viewer.screenshot({ path: info.outputPath('file-viewer-320-dark-large.png') })
  await viewer.getByRole('button', { name: '关闭文件查看器', exact: true }).click()
  await expect(viewer).toBeHidden()
  await page.locator('.library-file-open').filter({ hasText: name }).click()
  const fallback = page.locator('.library-file-fallback-message')
  await expect.poll(() => fallback.evaluate((node) => {
    const frame = node.getBoundingClientRect()
    return [...node.children].every((child) => { const rect = child.getBoundingClientRect(); return rect.top >= frame.top && rect.bottom <= frame.bottom })
  })).toBe(true)
  await page.locator('.library-file-fallback').getByRole('button', { name: '添加查看快照', exact: true }).scrollIntoViewIfNeeded()
  await page.locator('.library-file-viewer').screenshot({ path: info.outputPath('file-fallback-320-dark-large.png') })
})