import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { invokeLibraryViewerAction, invokeLibraryFileAction, revealLibraryFileTools } from './library-file-actions'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { LibraryFile, LibraryFileDetail, LibraryFileResource } from '../../src/libraryFileTypes'

const DATE = '2026-10-07 10:00:00'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64')
const WORD_SOURCE = Array.from({ length: 9 }, (_, index) => `${'#'.repeat(Math.min(index + 1, 6))} Word 标题 ${index + 1}`).join('\n\n')
const WORD_OUTLINE = Array.from({ length: 9 }, (_, index) => ({ id: `word-${index + 1}`, title: `Word 标题 ${index + 1}`, level: index + 1, target: `line:${index * 2 + 1}`, parentId: index ? `word-${index}` : null }))
const MARKDOWN = '# 文档主标题\n\n![原目录图片](assets/一级/二级/pixel.png)\n\n## 第二级\n\n### 第三级\n\n#### 第四级\n\n##### 第五级\n\n###### 第六级\n\n完整结尾内容。\n'

// 主文件目录由服务端提供，夹具保留与正文一致的完整层级。
const MARKDOWN_OUTLINE = ['文档主标题', '第二级', '第三级', '第四级', '第五级', '第六级'].map((title, index) => ({ id: `markdown-${index + 1}`, title, level: index + 1, target: `line:${index ? index * 2 + 3 : 1}`, parentId: index ? `markdown-${index}` : null }))

function appData() {
  const item = { id: 1, revision: 1, groupId: 1, itemType: 'text', title: null, value: '原有随机素材功能保留', tags: [], enabled: true, weight: 1, assetCount: 0, contentHash: 'existing', createdAt: DATE, updatedAt: DATE }
  return {
    activeGroupId: 1, categories: [], dbConfig: { driver: 'sqlite', path: '/tmp/files-e2e.sqlite', host: '', password: '', port: 0, user: '', database: 'fixture' },
    status: { ok: true, message: 'files fixture' },
    groups: [1, 2].map((id) => ({ id, categoryId: null, name: id === 1 ? '文件验证库' : '目标素材库', displayConfig: null, itemCount: id === 1 ? 1 : 0, enabledCount: id === 1 ? 1 : 0, createdAt: DATE, updatedAt: DATE })),
    items: [item], materialPage: { total: 1, limit: 120, offset: 0, hasMore: false }, history: [], historyPage: { total: 0, limit: 80, offset: 0, hasMore: false },
    presets: [], quoteGroups: [], quoteItems: [], tagStats: [],
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, theme: 'light', language: 'zh-CN', resultDensity: 'standard', resultDisplayMode: 'auto', memoryEnabled: true, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryDesiredRetention: 0.9, memoryMaxDailyReviews: 50 },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 0, totalReviews: 0 } },
  }
}

function pdfFixture(bookmarks = true) {
  const first = 'BT /F1 16 Tf 50 740 Td (Selectable first page) Tj ET'
  const second = 'BT /F1 16 Tf 50 740 Td (Selectable second page) Tj ET'
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R${bookmarks ? ' /Outlines 8 0 R' : ''} >>`,
    '<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${first.length} >>\nstream\n${first}\nendstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    `<< /Length ${second.length} >>\nstream\n${second}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Outlines /First 9 0 R /Last 9 0 R /Count 2 >>',
    '<< /Title (Main chapter) /Parent 8 0 R /Dest [3 0 R /Fit] /First 10 0 R /Last 10 0 R /Count 1 >>',
    '<< /Title (Nested chapter) /Parent 9 0 R /Dest [5 0 R /Fit] >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf)
}

async function mockLibrary(context: BrowserContext) {
  const data = appData()
  const rootFile = (id: number, fileName: string, mimeType: string, previewKind: LibraryFile['previewKind']): LibraryFile => ({ id, groupId: 1, fileName, mimeType, fileSize: 128, contentHash: String(id), relativePath: id === 1 ? '文档/readme.md' : fileName, revision: 1, createdAt: DATE, updatedAt: DATE, previewKind, previewStatus: previewKind === 'download' ? 'unsupported' : 'ready' })
  const files = [rootFile(1, '完整文档.md', 'text/markdown', 'markdown'), rootFile(2, '任意原件.bin', 'application/octet-stream', 'download'), rootFile(3, '目录文档.pdf', 'application/pdf', 'pdf'), rootFile(4, '完整Word.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'pdf')]
  const resources: LibraryFileResource[] = [{ id: 11, fileId: 1, role: 'resource', relativePath: '文档/assets/一级/二级/pixel.png', fileName: 'pixel.png', mimeType: 'image/png', fileSize: PNG.length, url: '/api/library-files/1/resources/11?ticket=fixture' }]
  resources.push({ id: 12, fileId: 4, role: 'preview', relativePath: 'reading.md', fileName: 'reading.md', mimeType: 'text/markdown', fileSize: WORD_SOURCE.length, url: '/api/library-files/4/resources/12?ticket=fixture' })
  const stats = { pdfReads: 0, details: new Map<number, number>() }
  const directoryUpdates: Array<{ id: number; directories: string[] }> = []
  const uploads: Array<{ name: string; parent: string | null; role: string | null; bytes: Buffer }> = []
  const details = new Map<number, LibraryFileDetail>()
  function detailFor(file: LibraryFile): LibraryFileDetail {
    return details.get(file.id) ?? { file, resources: resources.filter((resource) => resource.fileId === file.id), outline: file.id === 1 ? MARKDOWN_OUTLINE : [], metadata: file.id === 4 ? { documentOutline: WORD_OUTLINE } : undefined, originalUrl: `/api/library-files/${file.id}/original?ticket=fixture`, content: file.id === 1 ? MARKDOWN : null, preview: { kind: file.previewKind, status: file.previewStatus, url: `/api/library-files/${file.id}/original?ticket=fixture`, resourcePath: file.relativePath } }
  }
  function saveUpload(url: URL, contentType: string, bytes: Buffer) {
    const name = url.searchParams.get('name')!
    const parent = url.searchParams.get('parentFileId')
    const role = url.searchParams.get('role')
    uploads.push({ name, parent, role, bytes })
    if (parent) {
      const file = files.find((entry) => entry.id === Number(parent))!
      const resource: LibraryFileResource = { id: 90 + uploads.length, fileId: file.id, role: role === 'snapshot' ? 'snapshot' : 'resource', relativePath: url.searchParams.get('path') || name, fileName: name, mimeType: contentType || 'application/octet-stream', fileSize: bytes.length, url: `/api/library-files/${file.id}/resources/${90 + uploads.length}?ticket=fixture` }
      resources.push(resource)
      if (role === 'snapshot') { file.previewKind = name.endsWith('.pdf') ? 'pdf' : 'html'; file.previewStatus = 'ready'; file.revision += 1; details.set(file.id, { ...detailFor(file), resources: resources.filter((entry) => entry.fileId === file.id), preview: { kind: file.previewKind, status: 'ready', url: resource.url, resourcePath: resource.relativePath } }) }
      return { file, resource, message: '资源已保存' }
    }
    const file = rootFile(files.length + 1, name, contentType, name.endsWith('.md') ? 'markdown' : 'download')
    file.fileSize = bytes.length; files.push(file)
    return { file, message: '原文件已保存' }
  }
  // 中文注释：WebKit 不向拦截器暴露 File 流正文，改由真实本地接收器读取字节，避免伪造上传数据。
  const uploadServer = createServer((request, response) => {
    response.setHeader('access-control-allow-origin', String(request.headers.origin || '*'))
    response.setHeader('access-control-allow-credentials', 'true')
    response.setHeader('access-control-allow-methods', 'POST, OPTIONS')
    response.setHeader('access-control-allow-headers', String(request.headers['access-control-request-headers'] || 'content-type'))
    if (request.method === 'OPTIONS') { response.end(); return }
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const body = saveUpload(new URL(request.url!, 'http://127.0.0.1'), String(request.headers['content-type'] || 'application/octet-stream'), Buffer.concat(chunks))
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(body))
    })
  })
  await new Promise<void>((resolve) => uploadServer.listen(0, '127.0.0.1', resolve))
  const uploadPort = (uploadServer.address() as AddressInfo).port
  context.on('close', () => uploadServer.close())
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const command = url.pathname.split('/').pop()!
    const payload = request.method() === 'POST' && !url.pathname.includes('/upload') ? request.postDataJSON() as Record<string, unknown> : {}
    if (url.pathname.includes('/library-files/')) {
      if (command === 'upload') {
        const bytes = request.postDataBuffer()
        if (bytes) await route.fulfill({ json: saveUpload(url, request.headers()['content-type'] || 'application/octet-stream', bytes) })
        else await route.continue({ url: `http://127.0.0.1:${uploadPort}${url.pathname}${url.search}` })
        return
      }
      if (url.pathname.includes('/resources/11')) { await route.fulfill({ body: PNG, contentType: 'image/png' }); return }
      if (url.pathname.includes('/3/original') || url.pathname.includes('/4/original')) { stats.pdfReads += 1; expect(url.searchParams.has('ticket')).toBe(false); const pdf = pdfFixture(url.pathname.includes('/3/original')); await route.fulfill({ body: pdf, contentType: 'application/pdf', headers: { 'accept-ranges': 'bytes', 'content-length': String(pdf.length) } }); return }
      if (url.pathname.includes('/resources/12')) { await route.fulfill({ body: WORD_SOURCE, contentType: 'text/markdown' }); return }
      if (url.pathname.includes('/resources/')) { await route.fulfill({ body: '<!doctype html><h1>本地完整查看快照</h1><p>HTML 配套正文</p><script>window.parent.__FILE_SCRIPT_RAN=true</script>', contentType: 'text/html' }); return }
      await route.fulfill({ body: MARKDOWN, contentType: 'text/markdown' }); return
    }
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'load_material_page') body = { ...data.materialPage, items: data.items }
    if (command === 'load_items_for_groups') body = data.items
    if (command === 'load_history_page') body = { ...data.historyPage, items: [] }
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command)) body = []
    if (command === 'list_background_assets') body = { items: [], hasMore: false, limit: 80, offset: 0, total: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') body = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'load_learning_overview') body = { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] } }
    if (command === 'load_tag_center') body = { tags: [], total: 0 }
    if (command === 'load_open_capabilities') body = { settings: { webhook: { enabled: false, events: [], secret: '', url: '' } } }
    if (command === 'load_workflow_launcher_state') body = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'manual', onboardingVersion: 0 }
    if (command === 'load_library_file_capabilities') body = { maxFileBytes: 128 * 1024 * 1024, maxResources: 1000, maxDirectories: 1000, maxTextBytes: 8 * 1024 * 1024 }
    if (command === 'list_library_files') {
      const filtered = files.filter((file) => file.groupId === Number(payload.groupId) && Boolean(file.deletedAt) === (payload.status === 'deleted') && file.fileName.includes(String(payload.query ?? '')))
      const offset = Number(payload.offset || 0), limit = Number(payload.limit || 40)
      body = { items: filtered.slice(offset, offset + limit), total: filtered.length, offset, limit, hasMore: filtered.length > offset + limit }
    }
    if (command === 'get_library_file') {
      const id = Number(payload.id), version = (stats.details.get(id) ?? 0) + 1; stats.details.set(id, version)
      const detail = detailFor(files.find((file) => file.id === id)!)
      const session = String(payload.readSession || `${id}_${version}`.padEnd(43, 's'))
      body = { ...detail, readSession: session, originalUrl: detail.originalUrl.replace('ticket=fixture', `ticket=session.${session}`), preview: { ...detail.preview, url: detail.preview.url?.replace('ticket=fixture', `ticket=session.${session}`) }, resources: detail.resources.map((resource) => ({ ...resource, url: resource.url.replace('ticket=fixture', `ticket=session.${session}`) })) }
    }
    if (command === 'update_library_file_directories') { directoryUpdates.push(payload as { id: number; directories: string[] }); body = { message: '目录已保存' } }
    if (command === 'delete_library_file') { files.find((file) => file.id === Number(payload.id))!.deletedAt = DATE; body = { message: '已回收' } }
    if (command === 'restore_library_file') { files.find((file) => file.id === Number(payload.id))!.deletedAt = null; body = { message: '已恢复' } }
    if (command === 'move_library_file') { files.find((file) => file.id === Number(payload.id))!.groupId = Number(payload.groupId); body = { message: '已移动' } }
    if (command === 'retry_library_file_preview') body = { message: '已重试' }
    await route.fulfill({ json: body })
  })
  return { files, uploads, stats, details, resources, directoryUpdates }
}

async function openFiles(page: Page) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.material-library-card-main').filter({ hasText: '文件验证库' }).click()
  await page.locator('.material-add-disclosure > summary').click()
  await page.getByRole('button', { name: '文件保存', exact: true }).click()
  await expect(page.getByRole('region', { name: '文件保存中转' })).toBeVisible()
}

const browserDiagnostics = new WeakMap<Page, { pageErrors: string[]; console: Array<{ type: string; text: string }> }>()

test.beforeEach(async ({ page }) => {
  const diagnostics = { pageErrors: [] as string[], console: [] as Array<{ type: string; text: string }> }
  browserDiagnostics.set(page, diagnostics)
  page.on('pageerror', (error) => diagnostics.pageErrors.push(error.message))
  page.on('console', (message) => { if (['warning', 'error'].includes(message.type())) diagnostics.console.push({ type: message.type(), text: message.text() }) })
})

test.afterEach(async ({ page }, testInfo) => {
  const diagnostics = browserDiagnostics.get(page)!
  await testInfo.attach('browser-diagnostics', { body: JSON.stringify(diagnostics, null, 2), contentType: 'application/json' })
  expect(diagnostics.pageErrors, '文件点击过程中不应出现未捕获异常').toEqual([])
})

test('原件上传保留字节，完整 Markdown 目录/资源可查看，原素材入口继续工作', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整文档.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整文档.md' })
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"][aria-level="6"]')).toBeVisible()
  await viewer.getByRole('treeitem', { name: /第六级/ }).click()
  await expect(viewer.locator('#library-file-1-line-13')).toBeVisible()
  await expect(viewer.locator('.display-markdown img')).toHaveAttribute('src', /\/resources\/11/)
  const imageLoaded = await viewer.locator('.display-markdown img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)
  expect(imageLoaded).toBe(true)
  await invokeLibraryViewerAction(viewer, '按目录查看资源')
  await expect(viewer.locator('.library-resource-directory')).toHaveCount(4)
  await invokeLibraryViewerAction(viewer, '全部收起')
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(1)
  await invokeLibraryViewerAction(viewer, '全部展开')
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(6)
  await viewer.screenshot({ path: testInfo.outputPath('library-files-desktop.png') })
  await viewer.getByRole('button', { name: '关闭文件查看器' }).click()
  const original = Buffer.from([0, 255, 9, 13, 10, 22])
  await page.locator('.library-file-drop-zone input[type="file"]').first().setInputFiles({ name: 'binary.dat', mimeType: 'application/octet-stream', buffer: original })
  await expect(page.locator('.library-file-row').filter({ hasText: 'binary.dat' })).toBeVisible()
  expect(state.uploads.at(-1)?.bytes.equals(original)).toBe(true)
  await page.getByRole('button', { name: '关闭文件保存中转', exact: true }).click()
  await page.getByRole('button', { name: '按行添加', exact: true }).click()
  await expect(page.locator('.material-display-button').filter({ hasText: '原有随机素材功能保留' })).toBeVisible()
})

test('PDF 全层级书签与文字层翻页正确，长期续期保持当前页', async ({ context, page }, testInfo) => {
  await page.clock.install()
  const state = await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '目录文档.pdf' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：目录文档.pdf' })
  await expect(viewer.locator('.library-pdf-text-layer')).toContainText('Selectable first page', { timeout: 15_000 })
  await viewer.getByRole('treeitem', { name: /Nested chapter/ }).click()
  await expect(viewer.getByLabel('PDF 页码')).toHaveValue('2')
  await expect(viewer.locator('.library-pdf-text-layer')).toContainText('Selectable second page')
  await expect(viewer.locator('.library-pdf-text-layer')).not.toContainText('Selectable first page')
  await expect(viewer.locator('canvas')).toHaveCount(1)
  const reads = state.stats.pdfReads
  await page.clock.fastForward(10 * 60 * 1000)
  await expect.poll(() => state.stats.details.get(3)).toBeGreaterThan(1)
  await expect(viewer.getByLabel('PDF 页码')).toHaveValue('2')
  await expect(viewer.locator('.library-pdf-text-layer')).toContainText('Selectable second page')
  expect(state.stats.pdfReads).toBe(reads)
  await viewer.screenshot({ path: testInfo.outputPath('library-files-pdf.png') })
})

test('PDF 手动前进返回后书签仍正确定位，直接页码与边界同步显示', async ({ context, page }) => {
  await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '目录文档.pdf' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：目录文档.pdf' })
  await invokeLibraryViewerAction(viewer, '显示 PDF 控件')
  const input = viewer.getByLabel('PDF 页码')
  async function expectPage(number: number) {
    await expect(input).toHaveValue(String(number))
    await expect(viewer.locator('.library-pdf-text-layer')).toContainText(number === 1 ? 'Selectable first page' : 'Selectable second page')
    await expect(viewer.locator('.library-pdf-text-layer')).not.toContainText(number === 1 ? 'Selectable second page' : 'Selectable first page')
  }
  await expect(viewer.locator('.library-pdf-text-layer')).toContainText('Selectable first page', { timeout: 15_000 })
  await expect(viewer.getByRole('button', { name: '上一页', exact: true })).toBeDisabled()
  await viewer.getByRole('button', { name: '下一页', exact: true }).click()
  await expectPage(2)
  await expect(viewer.getByRole('button', { name: '下一页', exact: true })).toBeDisabled()
  await viewer.getByRole('button', { name: '上一页', exact: true }).click()
  await expectPage(1)
  // 历史内部 target 不能掩盖这次外部书签的第二页目标。
  await viewer.getByRole('treeitem', { name: /Nested chapter/ }).click()
  await expectPage(2)
  await input.fill('1'); await input.press('Enter'); await expectPage(1)
  await input.fill('999'); await input.press('Enter'); await expectPage(2)
  await input.fill('-2'); await input.blur(); await expectPage(1)
  await input.fill('2'); await input.press('Enter'); await expectPage(2)
  await input.fill(''); await input.press('Enter'); await expectPage(1)
  await viewer.getByRole('treeitem', { name: /Nested chapter/ }).click()
  await expectPage(2)
  await expect(viewer.locator('canvas')).toHaveCount(1)
})

test('未知原件可关联 HTML 完整快照，脚本隔离，支持回收恢复与移动', async ({ context, page }) => {
  const state = await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '任意原件.bin' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：任意原件.bin' })
  await expect(viewer.getByRole('button', { name: '添加 PDF / HTML 查看快照' })).toBeVisible()
  await viewer.locator('input[accept*="application/pdf"]').setInputFiles({ name: 'snapshot.html', mimeType: 'text/html', buffer: Buffer.from('<h1>本地完整查看快照</h1>') })
  await expect(viewer.locator('iframe')).toBeVisible()
  await expect(viewer.frameLocator('iframe').getByRole('heading', { name: '本地完整查看快照' })).toBeVisible()
  expect(state.uploads.at(-1)?.parent).toBe('2')
  expect(state.uploads.at(-1)?.role).toBe('snapshot')
  expect(await page.evaluate(() => '__FILE_SCRIPT_RAN' in window)).toBe(false)
  await expect(viewer.locator('iframe')).toHaveAttribute('sandbox', 'allow-same-origin')
  await viewer.getByRole('button', { name: '关闭文件查看器' }).click()
  let row = page.locator('.library-file-row').filter({ hasText: '任意原件.bin' })
  await invokeLibraryFileAction(row, '移到回收站')
  await expect(row).toHaveCount(0)
  await revealLibraryFileTools(page)
  await page.getByRole('button', { name: '回收站', exact: true }).click()
  row = page.locator('.library-file-row').filter({ hasText: '任意原件.bin' })
  await row.getByRole('button', { name: '恢复', exact: true }).click()
  await page.getByRole('button', { name: '返回文件', exact: true }).click()
  await invokeLibraryFileAction(row, '移动')
  await row.getByRole('button', { name: '确认移动', exact: true }).click()
  await expect(row).toHaveCount(0)
  expect(state.files.find((file) => file.id === 2)?.groupId).toBe(2)
})

test('窄屏文件查看器保留目录和资源且没有横向溢出', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整文档.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整文档.md' })
  await expect(viewer.locator('.library-file-sidebar')).toBeVisible()
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(6)
  await expect(viewer.locator('.library-file-content .display-markdown')).toBeVisible()
  const layout = await viewer.locator('.library-file-viewer').evaluate((element) => ({ width: element.getBoundingClientRect().width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }))
  expect(layout.width).toBeLessThanOrEqual(390)
  expect(layout.scrollWidth - layout.clientWidth).toBeLessThanOrEqual(1)
  await viewer.screenshot({ path: testInfo.outputPath('library-files-mobile.png') })
})

test('移动文件中转保留底部导航并可滚动到最后文件', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockLibrary(context)
  await openFiles(page)
  const dialog = page.locator('.library-files-dialog')
  const lastFile = dialog.locator('.library-file-open').last()
  await expect(page.locator('#root')).toHaveAttribute('inert', '')
  for (const viewport of [{ width: 320, height: 700 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 667, height: 375 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    for (const fontSize of [16, 32]) {
      await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
      // 中转属于留底栏页面；窗口必须服从父层边界，而不是再次占满 100dvh。
      await expect.poll(() => dialog.evaluate(element => element.getBoundingClientRect().bottom - element.parentElement!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1)
      await expect(page.locator('.mobile-nav')).toBeVisible()
      await page.locator('.mobile-nav-item').first().click({ trial: true })
      await lastFile.scrollIntoViewIfNeeded()
      const bounds = await lastFile.evaluate(element => {
        const row = element.getBoundingClientRect()
        const body = element.closest('.material-library-dialog-body')!.getBoundingClientRect()
        return { top: row.top - body.top, bottom: row.bottom - body.bottom }
      })
      expect(bounds.top).toBeGreaterThanOrEqual(-1)
      expect(bounds.bottom).toBeLessThanOrEqual(1)
      await page.screenshot({ path: info.outputPath(`files-nav-${viewport.width}-${fontSize}.png`) })
    }
  }
  // 回到桌面后恢复模态隔离，不能把移动模式的工作区穿透一并保留下来。
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '16px' })
  await expect(page.locator('#root')).toHaveAttribute('inert', '')
  await lastFile.click()
  await expect(page.getByRole('dialog', { name: '查看文件：完整Word.docx' })).toBeVisible()
})

test('少量文件按内容收紧中转窗口', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const fixture = await mockLibrary(context)
  fixture.files.splice(1)
  await openFiles(page)
  const dialog = page.getByRole('dialog', { name: '文件保存中转', exact: true })
  await expect(dialog.locator('.library-file-open')).toHaveCount(1)
  // 列表下方只保留面板自身边距，不再由固定弹窗高度撑出空白。
  await expect.poll(() => dialog.locator('.material-library-dialog-body').evaluate(element => element.getBoundingClientRect().bottom - element.querySelector('.library-files-panel')!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('files-compact.png') })
  await dialog.locator('.library-file-open').click()
  await expect(page.locator('.library-file-content .display-markdown')).toContainText('完整结尾内容')
})

test('短横屏和大字号下完整文件工具栏仍为正文保留阅读空间', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整文档.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整文档.md' })
  await expect(viewer.locator('.library-file-content .display-markdown')).toBeVisible()
  for (const viewport of [{ width: 667, height: 375 }, { width: 844, height: 390 }, { width: 320, height: 700 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(viewport)
    await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
    const reading = await viewer.locator('.library-file-content').evaluate(element => {
      const style = getComputedStyle(element)
      return { height: element.clientHeight, lineHeight: parseFloat(style.lineHeight), width: element.clientWidth, scrollWidth: element.scrollWidth }
    })
    // 至少容纳两行实际字号的正文，不能仅用“节点存在”放过被工具挤成几像素的阅读区。
    expect(reading.height).toBeGreaterThanOrEqual(reading.lineHeight * 2)
    expect(reading.scrollWidth).toBeLessThanOrEqual(reading.width + 1)
    const branch = viewer.getByRole('button', { name: '折叠 文档主标题', exact: true })
    await branch.click()
    await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(1)
    await viewer.getByRole('button', { name: '展开 文档主标题', exact: true }).click()
    await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(6)
    await viewer.locator('[data-file-action="source"]').click()
    await expect(viewer.locator('.library-file-source')).toContainText('完整结尾内容')
    await viewer.locator('[data-file-action="read"]').click()
    await viewer.screenshot({ path: testInfo.outputPath(`file-reading-${viewport.width}-200.png`) })
  }
})

test('Word 九级完整源目录从无书签 PDF 导航到阅读副本，保持真实行号', async ({ context, page }) => {
  const state = await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整Word.docx' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整Word.docx' })
  await expect(viewer.locator('.library-pdf-text-layer')).toContainText('Selectable first page', { timeout: 15_000 })
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"][aria-level="9"]')).toBeVisible()
  await viewer.getByRole('treeitem', { name: /Word 标题 9/ }).click()
  await expect(viewer.locator('#library-file-4-line-17')).toBeVisible()
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(9)
  await expect(viewer.locator('.library-resource-heading > h3')).toHaveText(state.resources.find((resource) => resource.fileId === 4 && resource.fileName === 'reading.md')!.relativePath)
})

test('失败的超预算 Markdown 不读取原件，超预算关联文本也不能全量预览', async ({ context, page }) => {
  const state = await mockLibrary(context)
  const file = state.files[0]
  file.fileSize = 12 * 1024 * 1024; file.previewStatus = 'failed'
  const resource: LibraryFileResource = { id: 30, fileId: 1, role: 'resource', relativePath: 'huge.md', fileName: 'huge.md', mimeType: 'text/markdown', fileSize: file.fileSize, url: '/api/library-files/1/resources/30?ticket=fixture' }
  state.details.set(1, { file, resources: [resource], outline: [], originalUrl: '/api/library-files/1/original?ticket=fixture', preview: { kind: 'markdown', status: 'failed', error: '正文超过在线阅读预算，请下载原文件', textReadable: false, textMaxBytes: 8 * 1024 * 1024 } })
  let reads = 0
  await context.route('**/api/library-files/1/**', async (route) => { reads += 1; await route.fulfill({ body: '# 不该拉取的原文', contentType: 'text/markdown' }) })
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整文档.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整文档.md' })
  await expect(viewer).toContainText('正文超过在线阅读预算')
  await expect(viewer.locator('.library-file-content')).not.toContainText('不该拉取')
  await viewer.getByRole('button', { name: /huge.md/ }).click()
  await expect(viewer.locator('.library-file-content')).toContainText('超过在线阅读预算')
  expect(reads).toBe(0)
})

test('手动刷新保留 PDF 书签和已选资源 Markdown 目录', async ({ context, page }) => {
  const state = await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '目录文档.pdf' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：目录文档.pdf' })
  await expect(viewer.getByRole('treeitem', { name: /Nested chapter/ })).toBeVisible()
  await viewer.getByRole('treeitem', { name: /Nested chapter/ }).click()
  await Promise.all([page.waitForResponse('**/api/get_library_file'), invokeLibraryViewerAction(viewer, '刷新文件详情')])
  await expect.poll(() => state.stats.details.get(3)).toBe(2)
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(2)
  await expect(viewer.getByRole('treeitem', { name: /Nested chapter/ })).toBeVisible()
  await expect(viewer.getByLabel('PDF 页码')).toHaveValue('2')
})

test('处理状态轮询保留已加载的所有分页', async ({ context, page }) => {
  await page.clock.install()
  const state = await mockLibrary(context)
  const base = state.files[0]
  state.files.splice(0, state.files.length, ...Array.from({ length: 65 }, (_, index) => ({ ...base, id: index + 1, fileName: `文件${index + 1}.md`, previewStatus: index === 0 ? 'processing' as const : 'ready' as const })))
  await openFiles(page)
  await expect(page.locator('.library-file-row')).toHaveCount(40)
  await page.getByRole('button', { name: '继续加载文件' }).click()
  await expect(page.locator('.library-file-row')).toHaveCount(65)
  await page.clock.fastForward(5001)
  await expect(page.locator('.library-file-row')).toHaveCount(65)
})

test('同路径资源和快照按资源身份查看，正文 Markdown 链接在查看器内导航', async ({ context, page }) => {
  const state = await mockLibrary(context)
  const file = state.files[0]
  const resources: LibraryFileResource[] = [
    { id: 21, fileId: 1, role: 'resource', relativePath: '文档/page.html', fileName: 'page.html', mimeType: 'text/html', fileSize: 100, url: '/api/library-files/1/resources/21?ticket=fixture' },
    { id: 22, fileId: 1, role: 'snapshot', relativePath: '文档/page.html', fileName: 'page.html', mimeType: 'text/html', fileSize: 100, url: '/api/library-files/1/resources/22?ticket=fixture' },
    { id: 23, fileId: 1, role: 'resource', relativePath: '文档/chapter.md', fileName: 'chapter.md', mimeType: 'text/markdown', fileSize: 100, url: '/api/library-files/1/resources/23?ticket=fixture' },
  ]
  state.details.set(1, { file, resources, outline: [], originalUrl: '/api/library-files/1/original?ticket=fixture', content: '# 主文档\n\n[下一章](chapter.md#细节)', preview: { kind: 'markdown', status: 'ready', resourcePath: file.relativePath } })
  await context.route('**/api/library-files/1/resources/23**', async (route) => route.fulfill({ body: '# 子文档\n\n## 细节\n\n子文档完整结尾', contentType: 'text/markdown' }))
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整文档.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整文档.md' })
  await viewer.getByRole('link', { name: '下一章' }).click()
  await expect(viewer.locator('.library-selected-resource .library-resource-heading > h3')).toHaveText('文档/chapter.md')
  await expect(viewer.locator('.library-file-content')).toContainText('子文档完整结尾')
  await viewer.getByRole('button', { name: '返回文档' }).click()
  await viewer.getByRole('button', { name: /page.html.*查看快照/ }).click()
  await expect(viewer.locator('iframe')).toHaveAttribute('src', /resources\/22/)
  await viewer.getByRole('button', { name: /page.html.*原资源/ }).click()
  await expect(viewer.locator('iframe')).toHaveAttribute('src', /resources\/21/)
})

test('生产入口明确显示超限错误，并能将保存文件送入现有文档导入预览', async ({ context, page }) => {
  const state = await mockLibrary(context)
  await context.route('**/api/load_library_file_capabilities', async (route) => route.fulfill({ json: { maxFileBytes: 1024, maxTextBytes: 8 * 1024 * 1024 } }))
  await openFiles(page)
  await page.locator('.library-file-drop-zone input[type="file"]').first().setInputFiles({ name: 'over.md', mimeType: 'text/markdown', buffer: Buffer.alloc(2048) })
  await expect(page.getByText(/单文件超过当前保存上限/).first()).toBeVisible()
  expect(state.uploads).toHaveLength(0)
  await page.locator('.library-file-open').filter({ hasText: '完整文档.md' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整文档.md' })
  await viewer.getByRole('button', { name: '解析为素材', exact: true }).click()
  await expect(page.locator('.document-import-dialog')).toBeVisible()
  await expect(page.locator('.document-import-dialog')).toContainText('完整文档.md')
})

test('HTML 和音频续期保留滚动与播放位置', async ({ context, page }) => {
  await page.clock.install()
  const state = await mockLibrary(context)
  const file = state.files[1]
  file.previewKind = 'html'; file.previewStatus = 'ready'
  const html = '<!doctype html><h1>长篇快照</h1>' + '<p>需要长期阅读的段落</p>'.repeat(300)
  state.details.set(2, { file, resources: [], outline: [], originalUrl: '/api/library-files/2/original?ticket=fixture', preview: { kind: 'html', status: 'ready', url: '/api/library-files/2/preview?ticket=fixture' } })
  await context.route('**/api/library-files/2/preview**', async (route) => route.fulfill({ body: html, contentType: 'text/html' }))
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '任意原件.bin' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：任意原件.bin' })
  await expect(viewer.frameLocator('iframe').getByRole('heading', { name: '长篇快照' })).toBeVisible()
  await viewer.locator('iframe').evaluate((frame: HTMLIFrameElement) => frame.contentWindow!.scrollTo(0, 900))
  await page.clock.fastForward(10 * 60 * 1000)
  await expect.poll(() => state.stats.details.get(2)).toBeGreaterThan(1)
  await expect.poll(() => viewer.locator('iframe').evaluate((frame: HTMLIFrameElement) => frame.contentWindow!.scrollY)).toBe(900)
  await viewer.getByRole('button', { name: '关闭文件查看器' }).click()
  file.previewKind = 'audio'; file.fileName = 'audio.wav'; file.mimeType = 'audio/wav'
  const audio = Buffer.alloc(44 + 8000 * 2 * 10)
  audio.write('RIFF', 0); audio.writeUInt32LE(audio.length - 8, 4); audio.write('WAVEfmt ', 8); audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22); audio.writeUInt32LE(8000, 24); audio.writeUInt32LE(16000, 28); audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36); audio.writeUInt32LE(audio.length - 44, 40)
  state.details.set(2, { file, resources: [], outline: [], originalUrl: '/api/library-files/2/original?ticket=fixture', preview: { kind: 'audio', status: 'ready', url: '/api/library-files/2/preview?ticket=fixture' } })
  await context.route('**/api/library-files/2/preview**', async (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const start = Number(range?.[1] || 0), end = Math.min(audio.length - 1, Number(range?.[2] || audio.length - 1))
    await route.fulfill({ status: range ? 206 : 200, body: audio.subarray(start, end + 1), contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes', 'content-length': String(end - start + 1), ...(range ? { 'content-range': `bytes ${start}-${end}/${audio.length}` } : {}) } })
  })
  await page.getByRole('button', { name: '刷新文件列表' }).click()
  await page.locator('.library-file-open').filter({ hasText: 'audio.wav' }).click()
  const audioViewer = page.getByRole('dialog', { name: '查看文件：audio.wav' })
  const media = audioViewer.locator('audio')
  await expect.poll(() => media.evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThanOrEqual(1)
  await media.evaluate((element: HTMLAudioElement) => { element.currentTime = 4 })
  await expect.poll(() => media.evaluate((element: HTMLAudioElement) => element.currentTime)).toBe(4)
  const version = state.stats.details.get(2)!
  await page.clock.fastForward(10 * 60 * 1000)
  await expect.poll(() => state.stats.details.get(2)).toBeGreaterThan(version)
  await expect.poll(() => media.evaluate((element: HTMLAudioElement) => element.currentTime)).toBe(4)
})

test('普通目录选择保存空目录清单和多份 Markdown 的原始相对路径', async ({ context, page }) => {
  const state = await mockLibrary(context)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', { value: async () => ({ kind: 'directory', name: '资料#1', async *values() {
      yield { kind: 'directory', name: '空目录', async *values() {} }
      yield { kind: 'file', name: 'readme.md', getFile: async () => new File(['# 根正文'], 'readme.md', { type: 'text/markdown' }) }
      yield { kind: 'directory', name: '章节', async *values() { yield { kind: 'file', name: 'chapter.md', getFile: async () => new File(['# 子章节'], 'chapter.md', { type: 'text/markdown' }) } } }
    } }) })
  })
  await openFiles(page)
  await page.getByRole('button', { name: '文档与资源目录', exact: true }).click()
  await expect(page.getByRole('button', { name: '保存完整文件包' })).toBeVisible()
  await page.getByRole('button', { name: '保存完整文件包' }).click()
  await expect.poll(() => state.uploads.length).toBe(2)
  expect(state.directoryUpdates).toEqual([{ id: 5, directories: ['资料#1', '资料#1/空目录', '资料#1/章节'] }])
  expect(state.uploads[0].name).toBe('readme.md')
  expect(state.uploads[1].parent).toBe('5')
})


test('视频续期保持当前播放位置与暂停状态', async ({ context, page }) => {
  await page.clock.install()
  const state = await mockLibrary(context)
  const file = state.files[1]
  file.fileName = 'video.webm'; file.mimeType = 'video/webm'; file.previewKind = 'video'; file.previewStatus = 'ready'
  state.details.set(2, { file, resources: [], outline: [], originalUrl: '/api/library-files/2/original?ticket=fixture', preview: { kind: 'video', status: 'ready', url: '/api/library-files/2/preview?ticket=fixture' } })
  const bytes = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAJSEU2bdLlNu4tTq4QVSalmU6yBbk27i1OrhBZUrmtTrIGTTbuLU6uEH0O2dVOsgcFNu4xTq4QcU7trU6yCAkDsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYREetcKTYCGQ2hyb21lV0GGQ2hyb21lFlSua6mup9eBAXPFhwGUS+ftC1mDgQFV7oEBhoVWX1ZQOOCKsIEQuoEQU8CBAR9DtnUBAAAAAAABc+eBAKDOoaOBAAAAEAIAnQEqEAAQAAAHCIWFiJmEiAEkEABgawD+/6tQgHWhpqak7oEBpZ8QAgCdASoQABAAAAcIhYWImYSIASQQAGBrAP7/uoMAoLehloEAywDRAQAAEAkgAMAAwsF/oABAAAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AAQAAA+4EAoLehloEBjwDRAQAAEAkgAMAAwsF/oABAAAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AAQAAA+4HLoLihloECVwDRAQAAEAkgAMAAwsF/oABAAAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AAQAAA+4IBj6C4oZaBAx8A0QEAABAJIADAAMLBf6AAQAAAdaGZppfugQGlktEBAAAQCSAAwADCwX+gAEAAAPuCAleguKGWgQPrANEBAAAQCSAAwADCwX+gAEAAAHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABAAAD7ggMfHFO7a427i7OBALeG94EB8YHB', 'base64')
  await context.route('**/api/library-files/2/preview**', async (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const start = Number(range?.[1] || 0), end = Math.min(bytes.length - 1, Number(range?.[2] || bytes.length - 1))
    await route.fulfill({ status: range ? 206 : 200, body: bytes.subarray(start, end + 1), contentType: 'video/webm', headers: { 'accept-ranges': 'bytes', 'content-length': String(end - start + 1), ...(range ? { 'content-range': `bytes ${start}-${end}/${bytes.length}` } : {}) } })
  })
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: 'video.webm' }).click()
  const media = page.getByRole('dialog', { name: '查看文件：video.webm' }).locator('video')
  await expect.poll(() => media.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(1)
  await media.evaluate((element: HTMLVideoElement) => { element.currentTime = 0.4 })
  await expect.poll(() => media.evaluate((element: HTMLVideoElement) => element.currentTime)).toBe(0.4)
  await page.clock.fastForward(10 * 60 * 1000)
  await expect.poll(() => state.stats.details.get(2)).toBeGreaterThan(1)
  await expect.poll(() => media.evaluate((element: HTMLVideoElement) => element.currentTime)).toBe(0.4)
  expect(await media.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true)
})