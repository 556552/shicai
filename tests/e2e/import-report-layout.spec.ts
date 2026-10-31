import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixtureScript = ''
let fixtureStyles = ''

test.beforeAll(async () => {
  // 真实报告组件保留虚拟列表、嵌套弹层与按钮事件；无需后台或完整生产构建。
  fixtureScript = (await build({
    stdin: { contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { ImportReportDialog } from './src/modules/importReportDialog'
      const root = createRoot(document.getElementById('root'))
      window.renderReport = (count) => {
        const items = Array.from({ length: count }, (_, index) => ({
          id: index + 1, clientItemId: 'reference-' + index, title: 'long_reference_' + 'a'.repeat(160) + '-' + (index + 1),
          status: 'failed', itemType: 'text', retryCount: 1, errorMessage: 'Error: ' + 'ArchivePayload'.repeat(28), textPreview: '完整预览内容', sourceMeta: {},
        }))
        const session = { id: 1, sourceFileName: 'archive_' + 'abcdefghijklmnop'.repeat(12) + '.pdf', status: 'failed', savedCount: 0, skippedCount: 0, failedCount: count, totalCount: count, uploadedCount: count, priority: 0, retryCount: 1, estimatedBytes: 2048, targetGroupName: '默认素材库', items }
        root.render(<ImportReportDialog busy={false} session={session} filter="all" search="" items={items} counts={{ failed: count, pending: 0, saved: 0, skipped: 0, rolled_back: 0 }} ocrQualityText="" onSearchChange={() => {}} onFilterChange={() => {}} onClose={() => {}} onRetryFailed={() => {}} onRetryItem={() => {}} onExportJson={() => {}} onExportCsv={() => {}} />)
      }
      window.renderReport(400)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic',
    define: { 'import.meta.env': '{}' }, loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' },
  })).outputFiles[0].text
  fixtureStyles = (await Promise.all(['src/index.css', ...['tokens', 'shell', 'controls', 'primitives', 'panels', 'results', 'dialogs', 'identity', 'typography', 'motion', 'accessibility', 'mobile', 'import-tasks'].map(name => `src/styles/apple-${name}.css`)]
    .map(path => readFile(path, 'utf8')))).join('\n').replaceAll('../assets/', '/src/assets/')
})

for (const [width, rootFontSize] of [[1280, 16], [390, 16], [320, 32], [390, 32]] as const) for (const theme of rootFontSize === 32 ? ['light'] as const : ['light', 'dark'] as const) {
  test(`import report keeps long content readable and virtual rows stable at ${width}px in ${theme} with ${rootFontSize}px root type`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.route('**/__import_report__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><body><div id="root"></div></body></html>' }))
    await page.goto('/__import_report__')
    await page.addStyleTag({ content: fixtureStyles })
    await page.addScriptTag({ type: 'module', content: fixtureScript })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, rootFontSize)
    await expect(page.locator('html')).toHaveCSS('font-size', `${rootFontSize}px`)
    const report = page.getByRole('dialog', { name: '导入报告', exact: true })
    await expect(report.locator('.import-report-identity > strong')).toHaveCSS('font-size', `${rootFontSize}px`)
    const list = report.locator('.import-report-list')
    await expect(list).toHaveClass(/virtualized/)
    const rows = list.locator('.import-report-item')
    expect(await rows.count()).toBeLessThan(400)
    expect(await list.evaluate(element => element.clientHeight)).toBeGreaterThanOrEqual(184)
    const positions = await rows.evaluateAll(elements => elements.slice(0, 2).map(element => element.getBoundingClientRect().top))
    expect(positions[1] - positions[0]).toBe(92)
    const controls = await rows.evaluateAll(elements => elements.slice(0, 2).flatMap(element => Array.from(element.querySelectorAll('button'), button => {
      const rect = button.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    })))
    for (const [index, first] of controls.entries()) for (const second of controls.slice(index + 1)) {
      expect(first.right <= second.left + 1 || second.right <= first.left + 1 || first.bottom <= second.top + 1 || second.bottom <= first.top + 1).toBe(true)
    }
    await expect(report.locator('.native-dialog-body')).toBeVisible()
    expect(await report.locator('.native-dialog-body').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    expect(await list.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await testInfo.attach('report-long-content', { body: await report.screenshot(), contentType: 'image/png' })

    await list.evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect(rows.last().locator('strong')).toHaveText(/-400$/)
    const details = rows.last().getByRole('button', { name: /查看导入明细/ })
    await details.click()
    const detail = page.getByRole('dialog', { name: '导入明细', exact: true })
    await expect(detail.getByRole('alert')).toHaveText('Error: ' + 'ArchivePayload'.repeat(28))
    await expect(detail.locator('dd').first()).toHaveText('long_reference_' + 'a'.repeat(160) + '-400')
    expect(await detail.locator('.native-dialog-body').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await testInfo.attach('report-item-detail', { body: await detail.screenshot(), contentType: 'image/png' })
    await page.keyboard.press('Escape')
    await expect(detail).toHaveCount(0)
    await expect(details).toBeFocused()

    await page.evaluate(() => (window as unknown as { renderReport: (count: number) => void }).renderReport(1))
    await expect(rows).toHaveCount(1)
    await expect(list).not.toHaveClass(/virtualized/)
    expect(await list.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    const retry = rows.first().getByRole('button', { name: '重试此项', exact: true })
    await expect(retry).toHaveClass(/primary/)
    const normal = await retry.evaluate(element => getComputedStyle(element).backgroundColor)
    await retry.hover()
    await expect.poll(() => retry.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(normal)
    const hovered = await retry.evaluate(element => getComputedStyle(element).backgroundColor)
    await page.mouse.down()
    await expect.poll(() => retry.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(hovered)
    await page.mouse.up()
  })
}