import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'

let fixtureScript = ''
let fixtureStyles = ''

test.beforeAll(async () => {
  // 真实报告组件保留虚拟列表、嵌套弹层与按钮事件；无需后台或完整生产构建。
  fixtureScript = (await build({
    stdin: { contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { ImportTasksSheet } from './src/modules/importTasksSheet'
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
      window.renderTasks = (count = 1) => {
        const session = { id: 1, sourceFileName: '导入任务_' + 'ArchiveSource'.repeat(12) + '.pdf', status: 'failed', savedCount: 2, skippedCount: 1, failedCount: 4, totalCount: 7, uploadedCount: 7, priority: 0, retryCount: 1, estimatedBytes: 2048, targetGroupId: 1, targetGroupName: '资料素材库', updatedAt: '2026-11-03T10:00:00Z', errorMessage: 'Error: ' + 'ArchivePayload'.repeat(20), items: [] }
        const noop = () => {}
        root.render(<ImportTasksSheet statusOk groupName="资料素材库" onClose={noop} onOpenDocumentImport={() => window.taskAction = 'new'} tasks={{ sessions: Array.from({ length: count }, (_, index) => ({ ...session, id: index + 1 })), runningCount: 0, recentCount: count, searchTerm: '', cleanupScope: 'finished', busy: false, onSearchTermChange: noop, onCleanupScopeChange: noop, onCleanup: () => window.taskAction = 'cleanup', onRefresh: () => window.taskAction = 'refresh', onPriorityChange: noop, onResume: noop, onPause: noop, onCancel: noop, onRetryFailed: noop, onOpenReport: () => window.taskAction = 'report', onOpenTargetGroup: noop, onRollback: noop }} />)
      }
      window.renderReport(400)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic',
    define: { 'import.meta.env': '{}' }, loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' },
  })).outputFiles[0].text
  fixtureStyles = (await Promise.all(['src/index.css', ...['tokens', 'shell', 'controls', 'primitives', 'panels', 'results', 'dialogs', 'identity', 'typography', 'motion', 'accessibility', 'mobile', 'import-tasks'].map(name => `src/styles/apple-${name}.css`)]
    .map(path => readFile(path, 'utf8')))).join('\n').replaceAll('../assets/', '/src/assets/')
})

async function loadImportFixture(page: Page) {
  await page.addStyleTag({ content: fixtureStyles })
  await page.addScriptTag({ type: 'module', content: fixtureScript })
  // 内联模块异步执行，等报告和任务入口都注册好再切换数据。
  await page.waitForFunction(() => 'renderReport' in window && 'renderTasks' in window)
}

for (const [width, rootFontSize] of [[1280, 16], [390, 16], [320, 32], [390, 32]] as const) for (const theme of rootFontSize === 32 ? ['light'] as const : ['light', 'dark'] as const) {
  test(`import report keeps long content readable and virtual rows stable at ${width}px in ${theme} with ${rootFontSize}px root type`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.route('**/__import_report__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>' }))
    await page.goto('/__import_report__')
    await loadImportFixture(page)
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, rootFontSize)
    await expect(page.locator('html')).toHaveCSS('font-size', `${rootFontSize}px`)
    const report = page.getByRole('dialog', { name: '导入报告', exact: true })
    await expect(report.locator('.import-report-identity > strong')).toHaveCSS('font-size', `${rootFontSize}px`)
    expect(await report.locator('.native-search-input').evaluate(node => {
      const input = node.getBoundingClientRect(), shell = node.parentElement!.getBoundingClientRect()
      return input.top >= shell.top && input.bottom <= shell.bottom
    })).toBe(true)
    const list = report.locator('.import-report-list')
    await expect(list).toHaveClass(/virtualized/)
    const rows = list.locator('.import-report-item')
    expect(await rows.count()).toBeLessThan(400)
    expect(await list.evaluate(element => element.clientHeight)).toBeGreaterThanOrEqual(184)
    // 大字号摘要和按钮必须留在各自虚拟行内，滚动步长同时匹配实际行高。
    const expectedStep = rootFontSize === 32 ? 145 : 92
    await expect.poll(() => rows.evaluateAll(elements => elements[1].getBoundingClientRect().top - elements[0].getBoundingClientRect().top)).toBe(expectedStep)
    expect(await rows.evaluateAll(elements => elements.slice(0, 2).every(element => {
      const row = element.getBoundingClientRect(), text = element.firstElementChild!.getBoundingClientRect()
      return text.top >= row.top && text.bottom <= row.bottom
    }))).toBe(true)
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
    await report.screenshot({ path: testInfo.outputPath('report-long-content.png') })

    await list.evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect(rows.last().locator('strong')).toHaveText(/-400$/)
    await list.scrollIntoViewIfNeeded()
    await report.screenshot({ path: testInfo.outputPath('report-scrolled.png') })
    const details = rows.last().getByRole('button', { name: /查看导入明细/ })
    await details.click()
    const detail = page.getByRole('dialog', { name: '导入明细', exact: true })
    await expect(detail.getByRole('alert')).toHaveText('Error: ' + 'ArchivePayload'.repeat(28))
    await expect(detail.locator('dd').first()).toHaveText('long_reference_' + 'a'.repeat(160) + '-400')
    expect(await detail.locator('.native-dialog-body').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await detail.screenshot({ path: testInfo.outputPath('report-item-detail.png') })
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

test('少量导入报告和任务按内容收紧窗口', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.route('**/__import_report__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>' }))
  await page.goto('/__import_report__')
  await loadImportFixture(page)
  await page.evaluate(() => (window as unknown as { renderReport: (count: number) => void }).renderReport(1))
  const report = page.getByRole('dialog', { name: '导入报告', exact: true })
  const list = report.locator('.import-report-list')
  await expect(list.locator('.import-report-item')).toHaveCount(1)
  await expect.poll(() => list.evaluate(element => element.clientHeight - element.lastElementChild!.getBoundingClientRect().height)).toBeLessThanOrEqual(1)
  await expect(report.locator('.native-dialog-footer').getByRole('button', { name: '关闭', exact: true })).toBeInViewport()
  await page.screenshot({ path: info.outputPath('report-compact.png') })
  await page.evaluate(() => (window as unknown as { renderReport: (count: number) => void }).renderReport(0))
  await expect(list.locator('.native-empty-state')).toBeVisible()
  expect((await list.boundingBox())!.height).toBeGreaterThan(100)
  await expect(report.locator('.native-dialog-footer').getByRole('button', { name: '关闭', exact: true })).toBeInViewport()
  await page.evaluate(() => (window as unknown as { renderTasks: () => void }).renderTasks())
  const tasks = page.getByRole('dialog', { name: '导入任务', exact: true })
  const body = tasks.locator('.native-dialog-body')
  await expect.poll(() => body.evaluate(element => element.getBoundingClientRect().bottom - element.lastElementChild!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(13)
  await page.screenshot({ path: info.outputPath('tasks-compact.png') })
  await tasks.getByRole('button', { name: '报告', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { taskAction: string }).taskAction)).toBe('report')
})

test('import task controls remain separate and reachable with large type and long diagnostics', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/__import_report__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>' }))
  await page.goto('/__import_report__')
  await loadImportFixture(page)
  await page.evaluate(() => (window as unknown as { renderTasks: () => void }).renderTasks())
  const dialog = page.getByRole('dialog', { name: '导入任务', exact: true })
  for (const [width, size, theme] of [[1280, 16, 'light'], [390, 16, 'dark'], [320, 32, 'dark'], [390, 32, 'light']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(({ size, theme }) => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = theme }, { size, theme })
    await expect(dialog.locator('.native-dialog-title')).toHaveCSS('font-size', `${size * 20 / 16}px`)
    const header = dialog.locator('.native-dialog-header')
    expect(await header.evaluate(node => node.firstElementChild!.getBoundingClientRect().bottom <= node.getBoundingClientRect().bottom)).toBe(true)
    if (width === 1280) {
      // 标题栏由长库名和关闭按钮撑开，短内容不再固定占用 99px。
      await expect.poll(() => header.evaluate(node => {
        const style = getComputedStyle(node)
        const content = Math.max(...Array.from(node.children, child => child.getBoundingClientRect().height))
        return Math.abs(node.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - content)
      })).toBeLessThanOrEqual(1)
      await expect.poll(() => dialog.evaluate(node => node.getBoundingClientRect().width)).toBe(1120)
    }
    const tools = dialog.locator('.import-task-panel-head')
    // 选框应覆盖整列，避免箭头落在填充背景外。
    expect(await tools.locator('.import-cleanup-select').evaluate(node =>
      Math.abs(node.getBoundingClientRect().width - node.closest('.native-menu-field')!.getBoundingClientRect().width),
    )).toBeLessThanOrEqual(1)
    const controls = await tools.locator('input,select,button').evaluateAll(nodes => nodes.map(node => {
      const rect = node.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height }
    }))
    for (const [index, first] of controls.entries()) for (const second of controls.slice(index + 1)) {
      expect(first.right <= second.left + 1 || second.right <= first.left + 1 || first.bottom <= second.top + 1 || second.bottom <= first.top + 1).toBe(true)
    }
    if (width < 400 || info.project.use.hasTouch) for (const control of controls) expect(control.height).toBeGreaterThanOrEqual(size / 16 * 44)
    expect(await dialog.locator('.native-dialog-body').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await dialog.screenshot({ path: info.outputPath(`tasks-${width}-${size}-${theme}.png`) })
  }
  for (const [name, action] of [['批量清理任务', 'cleanup'], ['刷新任务', 'refresh'], ['报告', 'report']] as const) {
    await dialog.getByRole('button', { name, exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { taskAction: string }).taskAction)).toBe(action)
  }
  // 粘性工具栏应遮住滚过的长诊断，不能把正文透印在搜索/清理控件间。
  await expect(dialog.locator('.import-task-panel-head')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await dialog.screenshot({ path: info.outputPath('tasks-scrolled-long-diagnostics.png') })
})

test('短横屏报告空态及非虚拟明细保留内容高度', async ({ page }, info) => {
  await page.route('**/__import_report__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><body><div id="root"></div></body></html>' }))
  await page.goto('/__import_report__')
  await loadImportFixture(page)
  for (const [width, height, fontSize] of [[667, 375, 16], [844, 390, 32]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    for (const count of [0, 1, 400]) {
      await page.evaluate(value => (window as unknown as { renderReport: (count: number) => void }).renderReport(value), count)
      const list = page.locator('.import-report-list')
      // 空态和少量条目必须有实际可视高度，不能只验证节点仍留在 DOM 中。
      await expect.poll(() => list.evaluate(element => element.clientHeight)).toBeGreaterThan(0)
      await list.scrollIntoViewIfNeeded()
      if (count === 0) await expect(list.locator('.native-empty-state')).toBeInViewport()
      else {
        if (count === 400) {
          // 等字号驱动的行高测量完成后再滚到底，避免按旧步长停在倒数几行。
          await expect.poll(() => list.locator('.import-report-item').evaluateAll(rows => rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top)).toBe(fontSize === 32 ? 145 : 92)
        }
        const detail = list.getByRole('button', { name: /^查看导入明细：/ }).last()
        if (count === 400) await expect.poll(async () => {
          // 连续滚到末尾，等待虚拟窗口替换后的滚动边界稳定。
          await list.evaluate(element => { element.scrollTop = element.scrollHeight })
          return detail.getAttribute('aria-label')
        }).toMatch(/-400$/)
        await detail.click()
        await expect(page.locator('.import-report-detail-dialog')).toBeVisible()
        await page.locator('.import-report-detail-dialog').getByRole('button', { name: '关闭', exact: true }).click()
        await expect(page.locator('.import-report-detail-dialog')).toBeHidden()
      }
      await page.screenshot({ path: info.outputPath(`report-landscape-${width}-${count}.png`) })
    }
  }
})

test('短横屏长导入队列的末项操作不被吸顶工具栏遮挡', async ({ page }, info) => {
  await page.route('**/__import_report__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><body><div id="root"></div></body></html>' }))
  await page.goto('/__import_report__')
  await loadImportFixture(page)
  await page.evaluate(() => (window as unknown as { renderTasks: (count: number) => void }).renderTasks(30))
  for (const [width, height, fontSize] of [[667, 375, 16], [844, 390, 32]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px`; (window as unknown as { taskAction: string }).taskAction = '' }, fontSize)
    // 真实点击验证遮挡；有节点或滚到末尾都不足以证明可操作。
    await page.locator('.import-task-item').last().getByRole('button', { name: '报告', exact: true }).click({ timeout: 5000 })
    await expect.poll(() => page.evaluate(() => (window as unknown as { taskAction: string }).taskAction)).toBe('report')
    await page.screenshot({ path: info.outputPath(`tasks-landscape-last-${width}.png`) })
  }
})