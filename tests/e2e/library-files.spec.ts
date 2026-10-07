import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { LibraryFile, LibraryFileDetail, LibraryFileResource } from '../../src/libraryFileTypes'

const DATE = '2026-10-07 10:00:00'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64')
const WORD_SOURCE = Array.from({ length: 9 }, (_, index) => `${'#'.repeat(Math.min(index + 1, 6))} Word 标题 ${index + 1}`).join('\n\n')
const WORD_OUTLINE = Array.from({ length: 9 }, (_, index) => ({ id: `word-${index + 1}`, title: `Word 标题 ${index + 1}`, level: index + 1, target: `line:${index * 2 + 1}`, parentId: index ? `word-${index}` : null }))
const MARKDOWN = '# 文档主标题\n\n![原目录图片](assets/一级/二级/pixel.png)\n\n## 第二级\n\n### 第三级\n\n#### 第四级\n\n##### 第五级\n\n###### 第六级\n\n完整结尾内容。\n'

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
  const uploads: Array<{ name: string; parent: string | null; role: string | null; bytes: Buffer }> = []
  const details = new Map<number, LibraryFileDetail>()
  function detailFor(file: LibraryFile): LibraryFileDetail {
    return details.get(file.id) ?? { file, resources: resources.filter((resource) => resource.fileId === file.id), outline: [], metadata: file.id === 4 ? { documentOutline: WORD_OUTLINE } : undefined, originalUrl: `/api/library-files/${file.id}/original?ticket=fixture`, content: file.id === 1 ? MARKDOWN : null, preview: { kind: file.previewKind, status: file.previewStatus, url: `/api/library-files/${file.id}/original?ticket=fixture`, resourcePath: file.relativePath } }
  }
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const command = url.pathname.split('/').pop()!
    const payload = request.method() === 'POST' && !url.pathname.includes('/upload') ? request.postDataJSON() as Record<string, unknown> : {}
    if (url.pathname.includes('/library-files/')) {
      if (command === 'upload') {
        const name = url.searchParams.get('name')!
        const parent = url.searchParams.get('parentFileId')
        const role = url.searchParams.get('role')
        uploads.push({ name, parent, role, bytes: request.postDataBuffer()! })
        if (parent) {
          const file = files.find((entry) => entry.id === Number(parent))!
          const resource: LibraryFileResource = { id: 90 + uploads.length, fileId: file.id, role: role === 'snapshot' ? 'snapshot' : 'resource', relativePath: url.searchParams.get('path') || name, fileName: name, mimeType: request.headers()['content-type'] || 'application/octet-stream', fileSize: request.postDataBuffer()!.length, url: `/api/library-files/${file.id}/resources/${90 + uploads.length}?ticket=fixture` }
          resources.push(resource)
          if (role === 'snapshot') { file.previewKind = name.endsWith('.pdf') ? 'pdf' : 'html'; file.previewStatus = 'ready'; file.revision += 1; details.set(file.id, { ...detailFor(file), resources: resources.filter((entry) => entry.fileId === file.id), preview: { kind: file.previewKind, status: 'ready', url: resource.url, resourcePath: resource.relativePath } }) }
          await route.fulfill({ json: { file, resource, message: '资源已保存' } }); return
        }
        const file = rootFile(files.length + 1, name, request.headers()['content-type'], name.endsWith('.md') ? 'markdown' : 'download')
        file.fileSize = request.postDataBuffer()!.length; files.push(file)
        await route.fulfill({ json: { file, message: '原文件已保存' } }); return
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
    if (command === 'load_library_file_capabilities') body = { maxFileBytes: 128 * 1024 * 1024, maxResources: 1000 }
    if (command === 'list_library_files') {
      const filtered = files.filter((file) => file.groupId === Number(payload.groupId) && Boolean(file.deletedAt) === (payload.status === 'deleted') && file.fileName.includes(String(payload.query ?? '')))
      const offset = Number(payload.offset || 0), limit = Number(payload.limit || 40)
      body = { items: filtered.slice(offset, offset + limit), total: filtered.length, offset, limit, hasMore: filtered.length > offset + limit }
    }
    if (command === 'get_library_file') {
      const id = Number(payload.id), version = (stats.details.get(id) ?? 0) + 1; stats.details.set(id, version)
      const detail = detailFor(files.find((file) => file.id === id)!)
      body = { ...detail, originalUrl: detail.originalUrl.replace('ticket=fixture', `ticket=fixture-${version}`), preview: { ...detail.preview, url: detail.preview.url?.replace('ticket=fixture', `ticket=fixture-${version}`) }, resources: detail.resources.map((resource) => ({ ...resource, url: resource.url.replace('ticket=fixture', `ticket=fixture-${version}`) })) }
    }
    if (command === 'delete_library_file') { files.find((file) => file.id === Number(payload.id))!.deletedAt = DATE; body = { message: '已回收' } }
    if (command === 'restore_library_file') { files.find((file) => file.id === Number(payload.id))!.deletedAt = null; body = { message: '已恢复' } }
    if (command === 'move_library_file') { files.find((file) => file.id === Number(payload.id))!.groupId = Number(payload.groupId); body = { message: '已移动' } }
    if (command === 'retry_library_file_preview') body = { message: '已重试' }
    await route.fulfill({ json: body })
  })
  return { files, uploads, stats }
}

async function openFiles(page: Page) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.material-library-card-main').filter({ hasText: '文件验证库' }).click()
  await page.locator('.material-add-disclosure > summary').click()
  await page.getByRole('button', { name: '文件保存', exact: true }).click()
  await expect(page.getByRole('region', { name: '文件保存中转' })).toBeVisible()
}

test('原件上传保留字节，完整 Markdown 目录/资源可查看，原素材入口继续工作', async ({ context, page }) => {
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
  await expect(viewer.locator('.library-resource-directory')).toHaveCount(4)
  await viewer.getByRole('button', { name: '全部收起' }).click()
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(1)
  await viewer.getByRole('button', { name: '全部展开' }).click()
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(6)
  await viewer.screenshot({ path: 'test-results/library-files-desktop.png' })
  await viewer.getByRole('button', { name: '关闭文件查看器' }).click()
  const original = Buffer.from([0, 255, 9, 13, 10, 22])
  await page.locator('.library-file-drop-zone input[type="file"]').first().setInputFiles({ name: 'binary.dat', mimeType: 'application/octet-stream', buffer: original })
  await expect(page.locator('.library-file-row').filter({ hasText: 'binary.dat' })).toBeVisible()
  expect(state.uploads.at(-1)?.bytes.equals(original)).toBe(true)
  await page.getByRole('button', { name: '按行添加', exact: true }).click()
  await expect(page.locator('.material-display-button').filter({ hasText: '原有随机素材功能保留' })).toBeVisible()
})

test('PDF 全层级书签与文字层翻页正确，长期续期保持当前页', async ({ context, page }) => {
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
  await viewer.screenshot({ path: 'test-results/library-files-pdf.png' })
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
  await row.getByRole('button', { name: '移到回收站' }).click()
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: '回收站', exact: true }).click()
  row = page.locator('.library-file-row').filter({ hasText: '任意原件.bin' })
  await row.getByRole('button', { name: '恢复', exact: true }).click()
  await page.getByRole('button', { name: '返回文件', exact: true }).click()
  await row.getByRole('button', { name: '移动', exact: true }).click()
  await row.getByRole('button', { name: '确认移动', exact: true }).click()
  await expect(row).toHaveCount(0)
  expect(state.files.find((file) => file.id === 2)?.groupId).toBe(2)
})

test('窄屏文件查看器保留目录和资源且没有横向溢出', async ({ context, page }) => {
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
  await viewer.screenshot({ path: 'test-results/library-files-mobile.png' })
})

test('Word 九级完整源目录从无书签 PDF 导航到阅读副本，保持真实行号', async ({ context, page }) => {
  await mockLibrary(context)
  await openFiles(page)
  await page.locator('.library-file-open').filter({ hasText: '完整Word.docx' }).click()
  const viewer = page.getByRole('dialog', { name: '查看文件：完整Word.docx' })
  await expect(viewer.locator('.library-pdf-text-layer')).toContainText('Selectable first page', { timeout: 15_000 })
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"][aria-level="9"]')).toBeVisible()
  await viewer.getByRole('treeitem', { name: /Word 标题 9/ }).click()
  await expect(viewer.locator('#library-file-4-line-17')).toBeVisible()
  await expect(viewer.locator('.library-file-sidebar [role="treeitem"]')).toHaveCount(9)
  await expect(viewer.locator('.library-selected-resource > h3')).toHaveText('reading.md')
})