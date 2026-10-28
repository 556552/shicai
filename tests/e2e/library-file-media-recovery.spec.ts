import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { invokeLibraryViewerAction } from './library-file-actions'
import type { LibraryFile, LibraryFileDetail, LibraryFileResource } from '../../src/libraryFileTypes'
import { mockFeedbackApp } from './feedback-fixture'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64')
const DATE = '2026-10-27 10:00:00'
const FAILURE = '无法读取当前文件，请重试。原文件保持保存。'

test.setTimeout(12_000)

function audioFixture() {
  const bytes = Buffer.alloc(44 + 16000)
  bytes.write('RIFF', 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(bytes.length - 44, 40)
  return bytes
}

/** 复用应用壳 fixture，文件读取保留服务器的稳定 session URL，避免靠换票据掩盖重试缺口。 */
async function prepare(context: BrowserContext, kind: LibraryFile['previewKind'], resourceImage = false) {
  await mockFeedbackApp(context)
  const extension = { image: 'png', audio: 'wav', html: 'html' }[kind as 'image' | 'audio' | 'html'] || 'md'
  const mimeType = { image: 'image/png', audio: 'audio/wav', html: 'text/html' }[kind as 'image' | 'audio' | 'html'] || 'text/markdown'
  const file: LibraryFile = { id: 1, groupId: 1, fileName: `恢复预览.${extension}`, relativePath: `恢复预览.${extension}`, mimeType, fileSize: 128, contentHash: 'media-recovery', revision: 1, previewKind: kind, previewStatus: 'ready', createdAt: DATE, updatedAt: DATE }
  const mediaPath = resourceImage ? '/api/library-files/1/resources/11' : '/api/library-files/1/preview'
  const resources: LibraryFileResource[] = resourceImage ? [{ id: 11, fileId: 1, role: 'resource', relativePath: 'images/recovery.png', fileName: 'recovery.png', mimeType: 'image/png', fileSize: PNG.length, url: `${mediaPath}?ticket=fixture` }] : []
  const stats = { mediaReads: 0, detailReads: 0 }
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    if (command === 'load_material_page') return route.fulfill({ json: { items: [], total: 0, limit: 120, offset: 0, hasMore: false } })
    if (command === 'load_library_file_capabilities') return route.fulfill({ json: { maxFileBytes: 128 * 1024 * 1024, maxTextBytes: 8 * 1024 * 1024 } })
    if (command === 'list_library_files') return route.fulfill({ json: { items: [file], total: 1, limit: 40, offset: 0, hasMore: false } })
    if (command === 'get_library_file') {
      stats.detailReads += 1
      const payload = route.request().postDataJSON()
      const session = String(payload.readSession || 's'.repeat(43))
      const url = `/api/library-files/1/preview?ticket=session.${session}`
      const detail: LibraryFileDetail = { file, resources: resources.map((resource) => ({ ...resource, url: resource.url.replace('ticket=fixture', `ticket=session.${session}`) })), outline: [], originalUrl: `/api/library-files/1/original?ticket=session.${session}`, readSession: session, content: kind === 'markdown' ? '# 原文档\n\n正文保留。' : null, preview: { kind, status: 'ready', url, resourcePath: file.relativePath } }
      return route.fulfill({ json: detail })
    }
    await route.fallback()
  })
  await context.route(`**${mediaPath}?**`, async (route) => {
    stats.mediaReads += 1
    if (stats.mediaReads === 1) return route.fulfill({ status: 503, contentType: 'text/plain', body: '临时文件读取失败' })
    if (kind === 'html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><h1>已恢复的 HTML 正文</h1>' })
    if (kind === 'audio') return route.fulfill({ contentType: 'audio/wav', body: audioFixture(), headers: { 'accept-ranges': 'bytes' } })
    return route.fulfill({ contentType: 'image/png', body: PNG })
  })
  return { file, stats, mediaPath }
}

async function openViewer(page: Page, fileName: string) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.material-library-card-main').filter({ hasText: '反馈测试素材库' }).click()
  await page.locator('.material-add-disclosure > summary').click()
  await page.getByRole('button', { name: '文件保存', exact: true }).click()
  await page.locator('.library-file-open').filter({ hasText: fileName }).click()
  return page.getByRole('dialog', { name: `查看文件：${fileName}` })
}

async function imageWidth(image: Locator) {
  return image.evaluate((element: HTMLImageElement) => element.naturalWidth)
}

const diagnostics = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  diagnostics.set(page, errors)
  page.on('pageerror', (error) => errors.push(error.message))
})
test.afterEach(async ({ page }) => {
  expect(diagnostics.get(page)).toEqual([])
})

test('主图片失败后显式刷新在稳定 URL 下重新读取并恢复', async ({ context, page }, info) => {
  const { file, stats } = await prepare(context, 'image')
  const viewer = await openViewer(page, file.fileName)
  await expect.poll(() => stats.mediaReads).toBe(1)
  await expect(viewer.getByRole('alert')).toContainText(FAILURE)
  if (info.project.name === 'chromium') await viewer.screenshot({ path: info.outputPath('image-failure.png') })
  await invokeLibraryViewerAction(viewer, '刷新文件详情')
  await expect.poll(() => stats.detailReads).toBe(2)
  await expect.poll(() => imageWidth(viewer.locator('.library-file-image img')), { timeout: 3000 }).toBeGreaterThan(0)
  expect(stats.mediaReads).toBe(2)
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  if (info.project.name === 'chromium') await viewer.screenshot({ path: info.outputPath('image-recovered.png') })
})

test('主 HTML 显式刷新在稳定 URL 下重新读取并恢复', async ({ context, page }) => {
  const { file, stats } = await prepare(context, 'html')
  const viewer = await openViewer(page, file.fileName)
  await expect.poll(() => stats.mediaReads).toBe(1)
  await invokeLibraryViewerAction(viewer, '刷新文件详情')
  await expect.poll(() => stats.detailReads).toBe(2)
  await expect.poll(() => stats.mediaReads, { timeout: 3000 }).toBe(2)
  await expect(viewer.frameLocator('iframe').getByRole('heading', { name: '已恢复的 HTML 正文' })).toBeVisible()
})

test('关联图片读取失败显示局部提示并能原位重试', async ({ context, page }) => {
  const { file, stats } = await prepare(context, 'markdown', true)
  const viewer = await openViewer(page, file.fileName)
  await viewer.getByRole('button', { name: /images\/recovery.png.*原资源/ }).click()
  const preview = viewer.locator('.library-selected-resource')
  await expect(preview.getByRole('alert')).toContainText(FAILURE)
  await preview.getByRole('button', { name: '重试预览', exact: true }).click()
  await expect.poll(() => imageWidth(preview.locator('.library-resource-image'))).toBeGreaterThan(0)
  await expect(preview.getByRole('alert')).toHaveCount(0)
  expect(stats.mediaReads).toBe(2)
  expect(stats.detailReads).toBe(1)
})

test('主音频读取失败显示局部提示并能原位重试', async ({ context, page }) => {
  const { file, stats } = await prepare(context, 'audio')
  const viewer = await openViewer(page, file.fileName)
  await expect(viewer.getByRole('alert')).toContainText(FAILURE)
  await viewer.getByRole('button', { name: '重试预览', exact: true }).click()
  await expect.poll(() => viewer.locator('audio').evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThanOrEqual(1)
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  expect(stats.mediaReads).toBe(2)
  expect(stats.detailReads).toBe(1)
})