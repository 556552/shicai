import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function prepareSyncCenter(context: BrowserContext, page: Page) {
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-offline-sync-paused-v1', 'true'))
  await context.route('**/api/load_sync_conflict_snapshots', async (route) => {
    const payload = route.request().postDataJSON() as { entries: Array<{ entityKey: string }> }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(payload.entries.map(({ entityKey }) => ({
        entityKey, target: 'material',
        snapshot: { revision: 2, value: '服务器内容', enabled: true, weight: 9 },
      }))),
    })
  })
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible()
}

async function appendConflict(page: Page, itemId: number, description: string) {
  return page.evaluate(async ({ itemId, description }) => {
    const queue = await import('../../src/modules/offlineEditQueue.ts')
    const { entry } = await queue.appendOfflineEditQueue({
      target: 'material', command: 'update_item', entityKey: `material:${itemId}`, expectedRevision: 1,
      payload: { id: itemId, value: '本机内容', enabled: true, weight: 1 }, description,
      ancestor: { revision: 1, value: '共同祖先', enabled: true, weight: 1 },
    })
    await queue.updateOfflineEditQueueEntry(entry.id, { status: 'conflict', serverRevision: 2 })
    window.dispatchEvent(new Event('online'))
    return entry.id
  }, { itemId, description })
}

async function removeConflict(page: Page, id: string) {
  await page.evaluate(async (entryId) => {
    const queue = await import('../../src/modules/offlineEditQueue.ts')
    await queue.removeOfflineEditQueueEntry(entryId)
    window.dispatchEvent(new Event('online'))
  }, id)
}

test('Figma sync selection follows current queue membership through removal and replacement', async ({ context, page }) => {
  await prepareSyncCenter(context, page)
  const firstId = await appendConflict(page, 1, '同步选择 A')
  const secondId = await appendConflict(page, 2, '同步选择 B')
  await page.getByRole('button', { name: '处理冲突', exact: true }).click()
  const dialog = page.locator('.sync-conflict-dialog')
  const selectAll = dialog.getByRole('checkbox', { name: /^全选 / })
  const selectB = dialog.getByRole('checkbox', { name: '选择同步选择 B', exact: true })
  await expect(selectAll).toBeChecked()

  // 旧 ID 留在组件状态时，也不能把新加入但未选择的操作显示为全选。
  await removeConflict(page, firstId)
  const thirdId = await appendConflict(page, 3, '同步选择 C')
  const selectC = dialog.getByRole('checkbox', { name: '选择同步选择 C', exact: true })
  await expect(selectC).not.toBeChecked()
  await expect(selectB).toBeChecked()
  await expect(selectAll).not.toBeChecked()
  await selectAll.check()
  await expect(selectB).toBeChecked()
  await expect(selectC).toBeChecked()

  await selectC.uncheck()
  await removeConflict(page, thirdId)
  await expect(selectC).toHaveCount(0)
  await expect(selectAll).toBeChecked()
  await appendConflict(page, 4, '同步选择 D')
  const selectD = dialog.getByRole('checkbox', { name: '选择同步选择 D', exact: true })
  await expect(selectD).not.toBeChecked()
  await expect(selectAll).not.toBeChecked()
  await removeConflict(page, secondId)
  await expect(selectB).toHaveCount(0)
  await expect(selectAll).not.toBeChecked()
  await selectAll.check()
  await expect(selectD).toBeChecked()

  await dialog.getByRole('button', { name: '放弃所选', exact: true }).click()
  await expect(dialog.locator('.sync-resolution-preview li')).toHaveCount(1)
  await expect(dialog.locator('.sync-resolution-preview li')).toContainText('同步选择 D')
  await dialog.getByRole('button', { name: '确认放弃', exact: true }).click()
  await expect(dialog.getByText('离线队列已清空', { exact: true })).toBeVisible()
  expect(await page.evaluate(async () => (await import('../../src/modules/offlineEditQueue.ts')).readOfflineEditQueue())).toEqual([])
})

test('Figma sync field selection preserves untouched server defaults in the applied payload', async ({ context, page }) => {
  await prepareSyncCenter(context, page)
  // 返回明确失败保留真实队列中的提交载荷，既可核对合并结果，也不写入后端数据。
  await context.route('**/api/update_item', (route) => route.fulfill({
    status: 422, contentType: 'application/json', body: JSON.stringify({ error: '合并载荷验收：保留队列' }),
  }))
  const id = await appendConflict(page, 1, '字段选择验收')
  await page.getByRole('button', { name: '处理冲突', exact: true }).click()
  const dialog = page.locator('.sync-conflict-dialog')
  const weightField = dialog.locator('.sync-conflict-field').filter({ has: page.getByText('权重', { exact: true }) })
  const serverWeight = weightField.getByRole('button', { name: '9', exact: true })
  await expect(serverWeight).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '本机内容', exact: true }).click()
  await expect(serverWeight).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '预览字段合并', exact: true }).click()
  await dialog.getByRole('button', { name: '确认应用合并', exact: true }).click()
  await expect.poll(() => page.evaluate(async (entryId) => {
    const entries = await (await import('../../src/modules/offlineEditQueue.ts')).readOfflineEditQueue()
    const entry = entries.find((candidate) => candidate.id === entryId)
    return { status: entry?.status, value: entry?.payload.value, weight: entry?.payload.weight }
  }, id)).toEqual({ status: 'failed', value: '本机内容', weight: 9 })
})

test('Figma sync confirmation keeps the server revision inspected in its preview', async ({ context, page }) => {
  await prepareSyncCenter(context, page)
  let revision = 2
  let snapshotReads = 0
  let submitted: Record<string, unknown> | null = null
  await context.route('**/api/load_sync_conflict_snapshots', (route) => {
    snapshotReads += 1
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ entityKey: 'material:1', target: 'material', snapshot: { revision, value: '服务器内容', enabled: true, weight: revision === 2 ? 9 : 10 } }]),
    })
  })
  // 明确失败以保留队列，只核对实际更新请求，不写入后端。
  await context.route('**/api/update_item', (route) => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: '预览版本验收：保留队列' }) })
  })
  await appendConflict(page, 1, '预览版本验收')
  await page.getByRole('button', { name: '处理冲突', exact: true }).click()
  const dialog = page.locator('.sync-conflict-dialog')
  await expect(dialog.getByRole('button', { name: '9', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '预览字段合并', exact: true }).click()

  // 预览保持打开时服务器快照刷新，不能用新 revision 提交旧的合并载荷。
  revision = 3
  const refreshed = page.waitForResponse('**/api/load_sync_conflict_snapshots')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await (await refreshed).finished()
  await expect.poll(() => snapshotReads).toBe(2)
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await dialog.getByRole('button', { name: '确认应用合并', exact: true }).click()
  await expect.poll(() => submitted).not.toBeNull()
  expect(submitted).toMatchObject({ weight: 9, expectedRevision: 2 })
})

test('sync touch selection and long operation names remain usable at large text sizes', async ({ context, page, hasTouch }, testInfo) => {
  test.skip(!hasTouch, '触屏项目验证逐项选择入口')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await prepareSyncCenter(context, page)
  const name = `同步操作_${'LongEntry_'.repeat(14)}`
  await appendConflict(page, 1, name)
  await appendConflict(page, 2, '保留的同步操作')
  // 联网回执属于测试准备，在打开弹层前关闭，保持真实的触发按钮焦点链。
  for (const close of await page.locator('.native-toast').getByRole('button', { name: '关闭', exact: true }).all()) await close.click()
  const trigger = page.getByRole('button', { name: '处理冲突', exact: true })
  await trigger.click()
  const dialog = page.locator('.sync-conflict-dialog')
  for (const [width, size, theme] of [[390, 16, 'light'], [320, 32, 'dark'], [390, 32, 'light']] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(({ size, theme }) => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = theme }, { size, theme })
    await expect(page.locator('html')).toHaveCSS('font-size', `${size}px`)
    const primaryColor = theme === 'dark' ? 'rgb(245, 245, 247)' : 'rgb(29, 29, 31)'
    await expect(dialog.locator('.sync-conflict-list h3').first()).toHaveCSS('color', primaryColor)
    const checks = dialog.locator('.sync-conflict-list .native-checkbox')
    await expect(checks.first()).toHaveCSS('opacity', '1')
    await expect.poll(() => checks.first().evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(size === 32 ? 88 : 44)
    expect(await dialog.locator('.native-dialog-header').evaluate(element => element.firstElementChild!.getBoundingClientRect().bottom <= element.getBoundingClientRect().bottom)).toBe(true)
    expect(await dialog.locator('.sync-conflict-detail').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath(`sync-${width}-${size}-${theme}.png`) })
  }
  const keep = dialog.getByRole('checkbox', { name: '选择保留的同步操作', exact: true })
  await keep.tap()
  await expect(keep).not.toBeChecked()
  await dialog.getByRole('button', { name: '放弃所选', exact: true }).click()
  await expect(dialog.locator('.sync-resolution-preview li')).toHaveCount(1)
  await expect(dialog.locator('.sync-resolution-preview li')).toContainText(name)
  expect(await dialog.locator('.native-dialog-body').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expect(dialog.getByRole('button', { name: '确认放弃', exact: true })).toHaveClass(/native-button-danger-filled/)
  await dialog.getByRole('button', { name: '返回检查', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: `选择${name}`, exact: true })).toBeChecked()
  await dialog.getByRole('button', { name: '放弃所选', exact: true }).click()
  await dialog.getByRole('button', { name: '确认放弃', exact: true }).click()
  await expect(dialog.locator('.sync-conflict-list article')).toHaveCount(1)
  await expect(dialog.locator('.sync-conflict-list')).toContainText('保留的同步操作')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(trigger).toBeFocused()
})

test('sync select-all and version cells preserve visible state and alignment at large type', async ({ context, page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await prepareSyncCenter(context, page)
  await appendConflict(page, 1, '选择状态检查')
  await appendConflict(page, 2, '保留的操作')
  for (const close of await page.locator('.native-toast').getByRole('button', { name: '关闭', exact: true }).all()) await close.click()
  await page.getByRole('button', { name: '处理冲突', exact: true }).click()
  const dialog = page.locator('.sync-conflict-dialog')
  const selectAll = dialog.getByRole('checkbox', { name: /^全选 / })
  const weight = dialog.locator('.sync-conflict-field').filter({ has: page.getByText('权重', { exact: true }) })
  const local = weight.locator('button').first()
  const server = weight.locator('button').nth(1)
  await expect(weight).toBeVisible()
  for (const [width, size, theme] of [[1440, 16, 'light'], [1440, 32, 'dark'], [390, 32, 'light'], [320, 32, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(async ({ size, theme }) => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = theme; await document.fonts.ready }, { size, theme })
    await dialog.getByRole('button', { name: '关闭', exact: true }).focus()
    await expect(selectAll).toHaveCSS('opacity', '1')
    await expect.poll(() => dialog.locator('.sync-conflict-select-all').evaluate((node) => {
      const input = node.querySelector('input')!.getBoundingClientRect(), text = node.querySelector('span')!, bounds = text.getBoundingClientRect()
      return bounds.left >= input.right && bounds.height <= parseFloat(getComputedStyle(text).lineHeight) + 1 && bounds.right <= node.getBoundingClientRect().right
    })).toBe(true)
    const controlHeight = await dialog.locator('.sync-conflict-select-all').evaluate((node) => parseFloat(getComputedStyle(node).minHeight))
    await expect.poll(() => local.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(Math.max(46, controlHeight))
    if (size === 16) {
      await expect.poll(() => dialog.locator('.sync-conflict-select-all').evaluate((node) => node.getBoundingClientRect().width)).toBe(108)
      await expect.poll(() => local.evaluate((node) => node.getBoundingClientRect().height)).toBe(46)
    }
    await server.click()
    // 测量真实文字起点，防止选中状态移除基础类后从居中跳回左对齐。
    const textInset = () => local.evaluate((node) => { const range = document.createRange(); range.selectNodeContents(node.firstChild!); return range.getBoundingClientRect().left - node.getBoundingClientRect().left })
    const before = await textInset()
    await local.click()
    await expect(local).toHaveAttribute('aria-pressed', 'true')
    expect(Math.abs(await textInset() - before)).toBeLessThanOrEqual(0.5)
    if (width === 320) {
      await weight.scrollIntoViewIfNeeded()
      await dialog.screenshot({ path: info.outputPath('sync-selection-320-dark-large.png') })
    }
  }
  await selectAll.uncheck()
  await dialog.getByRole('button', { name: '关闭', exact: true }).focus()
  await expect(selectAll).toHaveCSS('opacity', '1')
  await expect(dialog.getByRole('checkbox', { name: '选择选择状态检查', exact: true })).not.toBeChecked()
  await selectAll.check()
  await expect(dialog.getByRole('checkbox', { name: '选择保留的操作', exact: true })).toBeChecked()
  // 断网期间后端探测应保持失败，避免 5 秒恢复探测在断言途中把状态翻回在线。
  await context.route('**/api/load_app_data', (route) => route.abort())
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(dialog.locator('.sync-conflict-offline')).toContainText('当前离线')
  await expect(dialog.getByRole('button', { name: '预览字段合并', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '重试所选', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '放弃所选', exact: true }).click()
  await expect(dialog.locator('.sync-resolution-preview li')).toHaveCount(2)
  await dialog.getByRole('button', { name: '返回检查', exact: true }).click()
  await expect(selectAll).toBeChecked()
})

test('mixed sync queue and offline messages keep every action reachable at large type', async ({ context, page, browserName }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await prepareSyncCenter(context, page)
  await appendConflict(page, 1, '连接提示检查')
  const failed = await appendConflict(page, 2, '失败操作')
  const pending = await appendConflict(page, 3, '待同步操作')
  await page.evaluate(async ({ failed, pending }) => {
    const queue = await import('../../src/modules/offlineEditQueue.ts')
    await queue.updateOfflineEditQueueEntry(failed, { status: 'failed' })
    await queue.updateOfflineEditQueueEntry(pending, { status: 'pending' })
    window.dispatchEvent(new Event('online'))
  }, { failed, pending })
  for (const close of await page.locator('.native-toast').getByRole('button', { name: '关闭', exact: true }).all()) await close.click()
  const queueBanner = page.locator('.connection-banner:not(.offline)')
  const summary = queueBanner.locator(':scope > span')
  const actions = queueBanner.getByRole('group', { name: '同步队列操作' })
  // 默认字号下无需横向滚动即可看全三个操作。
  await page.setViewportSize({ width: 320, height: 844 })
  await expect(actions.getByRole('button')).toHaveCount(3)
  await expect.poll(() => actions.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  // macOS Safari 默认只用 Tab 遍历文本框，Option+Tab 才遍历全部操作控件。
  const tabKey = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  for (const [width, size, theme] of [[1440, 16, 'light'], [390, 32, 'light'], [320, 32, 'dark']] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(async ({ size, theme }) => { document.documentElement.style.fontSize = `${size}px`; document.documentElement.dataset.theme = theme; await document.fonts.ready }, { size, theme })
    await expect(summary).toContainText('待同步 1 项，冲突 1 项，失败 1 项')
    await expect(summary).toHaveCSS('font-size', `${size * 13 / 16}px`)
    await summary.focus()
    if (width < 400) {
      await summary.press('ArrowDown')
      await expect.poll(() => summary.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
    }
    await summary.press(tabKey)
    for (const name of ['同步', '重试失败', '处理冲突']) {
      const button = actions.getByRole('button', { name, exact: true })
      await expect(button).toBeFocused()
      await expect.poll(() => button.evaluate((node) => {
        const rect = node.getBoundingClientRect(), parent = node.parentElement!.getBoundingClientRect(), text = node.querySelector('span')!
        return rect.left >= parent.left - 1 && rect.right <= parent.right + 1 && text.getBoundingClientRect().height <= parseFloat(getComputedStyle(text).lineHeight) + 1
      })).toBe(true)
      if (name !== '处理冲突') await button.press(tabKey)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (size === 16) await expect.poll(() => queueBanner.evaluate((node) => node.getBoundingClientRect().height)).toBe(info.project.use.hasTouch ? 64 : 48)
  }
  // 断网期间后端探测应保持失败，避免 5 秒恢复探测在断言途中把状态翻回在线。
  await context.route('**/api/load_app_data', (route) => route.abort())
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(page.locator('.native-toast')).toBeVisible()
  await page.locator('.native-toast').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('.connection-banner')).toHaveCount(2)
  const offline = page.locator('.connection-banner.offline > span')
  // 即使短屏只放得下一行，也不应露出下一行的半截文字。
  await page.setViewportSize({ width: 320, height: 568 })
  await expect.poll(() => offline.evaluate(node => node.clientHeight % parseFloat(getComputedStyle(node).lineHeight))).toBe(0)
  await page.setViewportSize({ width: 320, height: 844 })
  await offline.focus()
  await offline.press('ArrowDown')
  await expect.poll(() => offline.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
  await expect(actions.getByRole('button', { name: '同步', exact: true })).toBeDisabled()
  await expect(actions.getByRole('button', { name: '重试失败', exact: true })).toBeDisabled()
  await expect.poll(() => page.locator('.workspace').evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(140)
  await summary.focus()
  await summary.press(tabKey)
  const resolve = actions.getByRole('button', { name: '处理冲突', exact: true })
  await expect(resolve).toBeFocused()
  await page.screenshot({ path: info.outputPath('sync-connection-320-dark-large.png') })
  await resolve.click()
  await expect(page.locator('.sync-conflict-list article')).toHaveCount(3)
  await expect(page.locator('.sync-conflict-dialog .native-dialog-title')).toContainText('离线快照')
})