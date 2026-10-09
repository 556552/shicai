import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import type { LibraryFile, LibraryFileDetail, LibraryFileResource } from '../../src/libraryFileTypes'

const DATE = '2026-10-07 10:00:00'
const ROOT_MARKDOWN = '# 主文档\n\n原文完整结尾。'
const RESOURCE_BEFORE = '# 旧章节\n\n旧版本完整结尾。'
const RESOURCE_AFTER = '# 新章节\n\n新版本完整结尾。'
const sha256 = (source: string) => createHash('sha256').update(source).digest('hex')
test.use({ actionTimeout: 5000 })

/** 独立文件查看器恢复夹具：请求失败和资源替换均通过实际页面按钮触发。 */
async function mockViewer(context: BrowserContext, options: { mainMarkdown?: boolean; mainFailure?: boolean; resourceFailure?: boolean; resourceSource?: string } = {}) {
  const mainMarkdown = options.mainMarkdown !== false
  const initialResource = options.resourceSource ?? RESOURCE_BEFORE
  const file: LibraryFile = { id: 1, groupId: 1, fileName: mainMarkdown ? '主文档.md' : '原件.bin', mimeType: mainMarkdown ? 'text/markdown' : 'application/octet-stream', fileSize: Buffer.byteLength(ROOT_MARKDOWN), contentHash: 'root-v1', relativePath: mainMarkdown ? '资料/readme.md' : '资料/original.bin', revision: 1, createdAt: DATE, updatedAt: DATE, previewKind: mainMarkdown ? 'markdown' : 'download', previewStatus: mainMarkdown ? 'ready' : 'unsupported' }
  const resource: LibraryFileResource = { id: 11, fileId: 1, role: 'resource', relativePath: '资料/chapter.md', fileName: 'chapter.md', mimeType: 'text/markdown', fileSize: Buffer.byteLength(initialResource), sha256: sha256(initialResource), url: '/api/library-files/1/resources/11?ticket=fixture' }
  const state = { resourceSource: initialResource, mainReads: 0, resourceReads: 0 }
  const group = { id: 1, categoryId: null, name: '读取恢复测试库', displayConfig: null, itemCount: 0, enabledCount: 0, createdAt: DATE, updatedAt: DATE }
  const data = {
    activeGroupId: 1, categories: [], groups: [group], items: [], status: { ok: true, message: 'viewer fixture' },
    dbConfig: { driver: 'sqlite', path: '/tmp/library-viewer-recovery.sqlite', host: '', password: '', port: 0, user: '', database: 'fixture' },
    materialPage: { total: 0, limit: 120, offset: 0, hasMore: false }, history: [], historyPage: { total: 0, limit: 80, offset: 0, hasMore: false }, presets: [], quoteGroups: [], quoteItems: [], tagStats: [],
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, theme: 'light', language: 'zh-CN', resultDensity: 'standard', resultDisplayMode: 'auto', memoryEnabled: true, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryDesiredRetention: 0.9, memoryMaxDailyReviews: 50 },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 0, totalReviews: 0 } },
  }
  await context.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const command = url.pathname.split('/').pop()!
    if (url.pathname.startsWith('/api/library-files/')) {
      const isResource = url.pathname.includes('/resources/11')
      const count = isResource ? ++state.resourceReads : ++state.mainReads
      if (count === 1 && (isResource ? options.resourceFailure : options.mainFailure)) {
        await route.fulfill({ status: 503, json: { error: isResource ? '关联正文临时读取失败' : '主正文临时读取失败' } }); return
      }
      if (!isResource && file.previewKind === 'html') { await route.fulfill({ body: '<!doctype html><h1>新查看快照</h1>', contentType: 'text/html' }); return }
      await route.fulfill({ body: isResource ? state.resourceSource : ROOT_MARKDOWN, contentType: 'text/markdown; charset=utf-8' }); return
    }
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
    if (command === 'load_library_file_capabilities') body = { maxFileBytes: 128 * 1024 * 1024, maxTextBytes: 8 * 1024 * 1024 }
    if (command === 'list_library_files') body = { items: [file], total: 1, offset: 0, limit: 40, hasMore: false }
    if (command === 'get_library_file') {
      const detail: LibraryFileDetail = { file, resources: [resource], outline: [], originalUrl: '/api/library-files/1/original?ticket=fixture', content: options.mainFailure ? null : ROOT_MARKDOWN, preview: { kind: file.previewKind, status: file.previewStatus, url: '/api/library-files/1/original?ticket=fixture', resourcePath: file.relativePath } }
      body = detail
    }
    await route.fulfill({ json: body })
  })
  return {
    state,
    file,
    replaceResource() {
      // 路径、ID、字节数不变，只有真实内容身份改变；票据续期仍应保持阅读位置。
      expect(Buffer.byteLength(RESOURCE_AFTER)).toBe(resource.fileSize)
      state.resourceSource = RESOURCE_AFTER; resource.sha256 = sha256(RESOURCE_AFTER); file.revision += 1
    },
  }
}

async function openViewer(page: Page, fileName: string) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.material-library-card-main').filter({ hasText: '读取恢复测试库' }).click()
  // 空素材库的录入面板默认展开，避免将点击 summary 意外变为折叠。
  await page.getByRole('button', { name: '文件保存', exact: true }).click()
  await page.locator('.library-file-open').filter({ hasText: fileName }).click()
  const viewer = page.getByRole('dialog', { name: `查看文件：${fileName}` })
  await expect(viewer).toBeVisible()
  return viewer
}

for (const mainMarkdown of [true, false]) {
  test(`关联 Markdown 在${mainMarkdown ? 'Markdown' : '其他格式'}主文档中均可切换原文与阅读`, async ({ context, page }) => {
    const fixture = await mockViewer(context, { mainMarkdown })
    const viewer = await openViewer(page, fixture.file.fileName)
    await viewer.getByRole('button', { name: /资料\/chapter.md.*原资源/ }).click()
    await expect(viewer.locator('.library-selected-resource .display-markdown')).toContainText('旧版本完整结尾')
    await viewer.getByRole('button', { name: '查看 Markdown 原文', exact: true }).click()
    await expect(viewer.locator('.library-selected-resource .library-file-source')).toHaveText(RESOURCE_BEFORE)
    await expect(viewer.locator('.library-selected-resource .display-markdown')).toHaveCount(0)
    await viewer.getByRole('button', { name: '阅读文档', exact: true }).click()
    await expect(viewer.locator('.library-selected-resource .display-markdown')).toContainText('旧版本完整结尾')
    await viewer.getByRole('button', { name: '查看 Markdown 原文', exact: true }).click()
    await viewer.getByRole('button', { name: '返回文档', exact: true }).click()
    await expect(viewer.locator('.library-selected-resource')).toHaveCount(0)
    await expect(viewer.getByRole('button', { name: '阅读文档', exact: true })).toHaveCount(0)
    if (mainMarkdown) {
      await expect(viewer.locator('.library-file-content .display-markdown')).toContainText('原文完整结尾')
      await expect(viewer.getByRole('button', { name: '查看 Markdown 原文', exact: true })).toBeVisible()
    } else await expect(viewer.locator('.library-file-fallback')).toContainText('原文件已完整保存')
    expect(fixture.state.resourceReads).toBe(1)
  })
}

test('同 ID、同路径、同大小关联正文被替换后原地刷新更新正文与完整目录', async ({ context, page }) => {
  const fixture = await mockViewer(context)
  const viewer = await openViewer(page, fixture.file.fileName)
  await viewer.getByRole('button', { name: /资料\/chapter.md.*原资源/ }).click()
  await expect(viewer.locator('.library-selected-resource')).toContainText('旧版本完整结尾')
  await expect(viewer.getByRole('treeitem', { name: '旧章节 第 1 级标题', exact: true })).toBeVisible()
  fixture.replaceResource()
  await Promise.all([page.waitForResponse('**/api/get_library_file'), viewer.getByRole('button', { name: '刷新文件详情' }).click()])
  await expect(viewer.locator('.library-selected-resource')).toContainText('新版本完整结尾')
  await expect(viewer.locator('.library-selected-resource')).not.toContainText('旧版本完整结尾')
  await expect(viewer.getByRole('treeitem', { name: '新章节 第 1 级标题', exact: true })).toBeVisible()
  await expect(viewer.getByRole('treeitem', { name: '旧章节 第 1 级标题', exact: true })).toHaveCount(0)
  await expect(viewer.getByRole('treeitem', { name: '主文档 第 1 级标题', exact: true })).toHaveCount(0)
  expect(fixture.state.resourceReads).toBe(2)
})

test('主 Markdown 首次正文 503 后点击重试可恢复完整正文及目录', async ({ context, page }) => {
  const fixture = await mockViewer(context, { mainFailure: true })
  const viewer = await openViewer(page, fixture.file.fileName)
  await expect(viewer.getByRole('alert')).toContainText('主正文临时读取失败')
  await viewer.getByRole('button', { name: /资料\/chapter.md.*原资源/ }).click()
  await expect(viewer.locator('.library-selected-resource .display-markdown')).toContainText('旧版本完整结尾')
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  await viewer.getByRole('button', { name: '返回文档', exact: true }).click()
  await expect(viewer.getByRole('alert')).toContainText('主正文临时读取失败')
  await viewer.getByRole('button', { name: '重试', exact: true }).click()
  await expect(viewer.locator('.library-file-content .display-markdown')).toContainText('原文完整结尾')
  await expect(viewer.getByRole('treeitem', { name: '主文档 第 1 级标题', exact: true })).toBeVisible()
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  expect(fixture.state.mainReads).toBe(2)
})

test('关联 Markdown 首次正文 503 后点击刷新重试可恢复正文及目录', async ({ context, page }) => {
  const fixture = await mockViewer(context, { resourceFailure: true })
  const viewer = await openViewer(page, fixture.file.fileName)
  await viewer.getByRole('button', { name: /资料\/chapter.md.*原资源/ }).click()
  await expect(viewer.getByRole('alert')).toContainText('关联正文临时读取失败')
  await viewer.getByRole('button', { name: '刷新文件详情' }).click()
  await expect(viewer.locator('.library-selected-resource .display-markdown')).toContainText('旧版本完整结尾')
  await expect(viewer.getByRole('treeitem', { name: '旧章节 第 1 级标题', exact: true })).toBeVisible()
  await expect(viewer.getByRole('treeitem', { name: '主文档 第 1 级标题', exact: true })).toHaveCount(0)
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  expect(fixture.state.resourceReads).toBe(2)
})

test('关联正文读取失败后点击局部重试恢复正文及自己的完整目录', async ({ context, page }) => {
  const fixture = await mockViewer(context, { resourceFailure: true })
  const viewer = await openViewer(page, fixture.file.fileName)
  await viewer.getByRole('button', { name: /资料\/chapter.md.*原资源/ }).click()
  await expect(viewer.getByRole('alert')).toContainText('关联正文临时读取失败')
  await viewer.getByRole('button', { name: '重试读取资源', exact: true }).click()
  await expect(viewer.locator('.library-selected-resource .display-markdown')).toContainText('旧版本完整结尾')
  await expect(viewer.getByRole('treeitem', { name: '旧章节 第 1 级标题', exact: true })).toBeVisible()
  await expect(viewer.getByRole('treeitem', { name: '主文档 第 1 级标题', exact: true })).toHaveCount(0)
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  expect(fixture.state.resourceReads).toBe(2)
})

test('重复选择当前关联文档及点击本章片段链接保留完整目录', async ({ context, page }) => {
  const fixture = await mockViewer(context, { resourceSource: `${RESOURCE_BEFORE}\n\n[本章位置](chapter.md#旧章节)` })
  const viewer = await openViewer(page, fixture.file.fileName)
  const resource = viewer.getByRole('button', { name: /资料\/chapter.md.*原资源/ })
  const heading = viewer.getByRole('treeitem', { name: '旧章节 第 1 级标题', exact: true })
  await resource.click()
  await expect(heading).toBeVisible()
  await resource.click()
  await expect(heading).toBeVisible()
  await viewer.getByRole('link', { name: '本章位置', exact: true }).click()
  await expect(heading).toBeVisible()
  await expect(heading).toHaveAttribute('aria-selected', 'true')
  expect(fixture.state.resourceReads).toBe(1)
})

test('正文读取失败后切换查看快照清除旧正文错误', async ({ context, page }) => {
  const fixture = await mockViewer(context, { mainFailure: true })
  const viewer = await openViewer(page, fixture.file.fileName)
  await expect(viewer.getByRole('alert')).toContainText('主正文临时读取失败')
  fixture.file.previewKind = 'html'; fixture.file.revision += 1
  await viewer.getByRole('button', { name: '刷新文件详情' }).click()
  await expect(viewer.locator('iframe')).toBeVisible()
  await expect(viewer.frameLocator('iframe').getByRole('heading', { name: '新查看快照', exact: true })).toBeVisible()
  await expect(viewer.getByRole('alert')).toHaveCount(0)
})