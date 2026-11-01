import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { LibraryFile, LibraryFileDetail } from '../../src/libraryFileTypes'
import { mockFeedbackApp } from './feedback-fixture'

const FAILURE = '无法读取当前文件，请重试。原文件保持保存。'
const BODY = '# 如何建立可持续的学习流程\n\n原文完整保留。\n\n## 收集与整理\n\n先收集资料。\n\n## 主动回忆与反馈\n\n完成后复盘。'
const DATE = '2026-10-28 10:00:00'

test.use({ actionTimeout: 5000 })

/** 正文首次失败，详情、完整目录和资源均保留；用真实文件库入口验证恢复。 */
async function prepare(context: BrowserContext, theme: 'light' | 'dark') {
  await mockFeedbackApp(context)
  await context.addInitScript((mode) => {
    localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify(mode))
    localStorage.setItem('random-token-studio-workspace-module', 'materials')
  }, theme)
  const file: LibraryFile = { id: 1, groupId: 1, fileName: '学习流程.md', relativePath: '学习流程.md', mimeType: 'text/markdown', fileSize: Buffer.byteLength(BODY), contentHash: 'figma-file-error', revision: 1, previewKind: 'markdown', previewStatus: 'ready', createdAt: DATE, updatedAt: DATE }
  const detail: LibraryFileDetail = {
    file, content: null, originalUrl: '/api/library-files/1/original?ticket=fixture',
    preview: { kind: 'markdown', status: 'ready', url: '/api/library-files/1/preview?ticket=fixture', resourcePath: file.relativePath },
    outline: [{ id: 'intro', title: '如何建立可持续的学习流程', level: 1, target: 'line:1' }, { id: 'collect', title: '收集与整理', level: 2, target: 'line:5' }, { id: 'recall', title: '主动回忆与反馈', level: 2, target: 'line:9' }],
    resources: [{ id: 11, fileId: 1, role: 'resource', relativePath: 'images/复盘图.png', fileName: '复盘图.png', mimeType: 'image/png', fileSize: 128, url: '/api/library-files/1/resources/11?ticket=fixture' }, { id: 12, fileId: 1, role: 'snapshot', relativePath: '学习流程.pdf', fileName: '学习流程.pdf', mimeType: 'application/pdf', fileSize: 256, url: '/api/library-files/1/resources/12?ticket=fixture' }],
  }
  const reads = { text: 0, detail: 0 }
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    if (command === 'load_material_page') return route.fulfill({ json: { items: [], total: 0, limit: 120, offset: 0, hasMore: false } })
    if (command === 'load_library_file_capabilities') return route.fulfill({ json: { maxFileBytes: 128 * 1024 * 1024, maxTextBytes: 8 * 1024 * 1024 } })
    if (command === 'list_library_files') return route.fulfill({ json: { items: [file], total: 1, limit: 40, offset: 0, hasMore: false } })
    if (command === 'get_library_file') { reads.detail += 1; return route.fulfill({ json: detail }) }
    return route.fallback()
  })
  await context.route('**/api/library-files/1/preview?**', (route) => {
    reads.text += 1
    return reads.text === 1 ? route.fulfill({ status: 503, json: { error: FAILURE } }) : route.fulfill({ contentType: 'text/markdown; charset=utf-8', body: BODY })
  })
  await context.route('**/api/library-files/1/original?**', (route) => route.fulfill({ contentType: 'text/markdown', headers: { 'content-disposition': 'attachment; filename="learning.md"' }, body: BODY }))
  return { file, reads }
}

async function openViewer(page: Page, fileName: string, theme: 'light' | 'dark') {
  const initialData = page.waitForResponse('**/api/load_app_data', { timeout: 15_000 })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  const data = await (await initialData).json()
  // 公共 fixture 固定浅色；本场景保留真实主题保存入口，并返回本次提交的设置。
  await page.route('**/api/save_app_settings', (route) => route.fulfill({ json: { ...data, settings: route.request().postDataJSON().settings } }))
  await expect(page.locator('main.app-ready')).toBeVisible()
  if (theme === 'dark') {
    await page.getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('button', { name: '切换到深色模式', exact: true }).click()
  }
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-add-disclosure > summary').click()
  await page.getByRole('button', { name: '文件保存', exact: true }).click()
  const opener = page.locator('.library-file-open').filter({ hasText: fileName })
  await opener.click()
  const viewer = page.getByRole('dialog', { name: `查看文件：${fileName}`, exact: true })
  await expect(viewer).toBeVisible()
  return { viewer, opener }
}

for (const scene of [{ width: 1440, height: 1000, theme: 'light' }, { width: 1440, height: 1000, theme: 'dark' }, { width: 390, height: 844, theme: 'light' }] as const) {
  test(`Figma file body error retains the directory and retries at ${scene.width}px ${scene.theme}`, async ({ context, page }, info) => {
    await page.setViewportSize({ width: scene.width, height: scene.height })
    await page.emulateMedia({ colorScheme: scene.theme, reducedMotion: 'reduce' })
    const { file, reads } = await prepare(context, scene.theme)
    const { viewer, opener } = await openViewer(page, file.fileName, scene.theme)
    const alert = viewer.getByRole('alert')
    const retry = viewer.getByRole('button', { name: '重试', exact: true })
    await expect(alert).toContainText(FAILURE)
    await expect(page.locator('html')).toHaveAttribute('data-theme', scene.theme)
    const sidebar = viewer.locator('.library-file-sidebar')
    await expect(sidebar.getByRole('treeitem')).toHaveCount(3)
    await expect(sidebar.locator('.library-resource-link')).toHaveCount(2)
    await expect(viewer.getByRole('button', { name: '下载原文件', exact: true })).toBeEnabled()
    expect(reads.text).toBe(1)
    const closeGlyph = await viewer.getByRole('button', { name: '关闭文件查看器', exact: true }).locator('.native-asset-icon').evaluate(async (element) => {
      const rect = element.getBoundingClientRect()
      const mask = getComputedStyle(element).maskImage.match(/url\(["']?(.*?)["']?\)/)?.[1]
      return { width: rect.width, height: rect.height, loaded: Boolean(mask && (await fetch(mask)).ok) }
    })
    expect(closeGlyph).toEqual({ width: 18, height: 18, loaded: true })

    const geometry = await viewer.evaluate((element) => {
      const box = (selector: string) => {
        const node = element.querySelector<HTMLElement>(selector)!
        const rect = node.getBoundingClientRect()
        const style = getComputedStyle(node)
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom, overflow: node.scrollWidth - node.clientWidth, font: style.fontSize, line: style.lineHeight, padding: style.padding, color: style.color, background: style.backgroundColor }
      }
      return { panel: box('.library-file-viewer'), header: box('.library-file-viewer-header'), layout: box('.library-file-viewer-layout'), sidebar: box('.library-file-sidebar'), content: box('.library-file-content'), error: box('[role="alert"] > .library-file-preview-warning') }
    })
    await info.attach('error-geometry.json', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' })
    await viewer.screenshot({ path: info.outputPath('file-error.png') })
    if (scene.width === 1440) {
      expect.soft(geometry.panel).toMatchObject({ x: 60, y: 50, width: 1320, height: 900 })
      expect.soft(geometry.header.height).toBe(83)
      expect.soft(geometry.sidebar.width).toBe(318)
      expect.soft(geometry.content.width).toBe(954)
      expect.soft(geometry.content.x - geometry.sidebar.x - geometry.sidebar.width).toBe(16)
      expect.soft(geometry.error).toMatchObject({ font: '12px', line: '18px', padding: '10px' })
      expect.soft(geometry.error.background).not.toBe('rgba(0, 0, 0, 0)')
      const retryBox = await retry.boundingBox()
      expect.soft(retryBox!.y).toBeGreaterThanOrEqual(geometry.error.bottom)
      expect.soft(retryBox!.width).toBe(64)
      await expect.soft(retry).toHaveClass(/native-button-primary/)
    } else {
      expect.soft(geometry.panel.x).toBe(0)
      expect.soft(geometry.panel.width).toBe(390)
      expect.soft(geometry.panel.overflow).toBeLessThanOrEqual(1)
      expect.soft(geometry.content.overflow).toBeLessThanOrEqual(1)
      await alert.scrollIntoViewIfNeeded()
      await expect(alert).toBeInViewport()
      await retry.scrollIntoViewIfNeeded()
      expect.soft((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    await retry.click()
    await expect(viewer.locator('.library-file-content .display-markdown')).toContainText('原文完整保留。')
    await expect(alert).toHaveCount(0)
    expect(reads.text).toBe(2)
    await expect(sidebar.getByRole('treeitem')).toHaveCount(3)
    await expect(sidebar.locator('.library-resource-link')).toHaveCount(2)
    await viewer.screenshot({ path: info.outputPath('file-recovered.png') })
    const download = page.waitForEvent('download')
    await viewer.getByRole('button', { name: '下载原文件', exact: true }).click()
    expect((await download).suggestedFilename()).toMatch(/\.md$/)
    await viewer.getByTitle('关闭文件查看器', { exact: true }).click()
    await expect(viewer).toBeHidden()
    await expect(opener).toBeFocused()
  })
}