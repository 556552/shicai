import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [1440, 390]) {
  test(`Figma sync states protect unread versions and keep resolution actions in the footer at ${width}px`, async ({ context, page, hasTouch }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await mockFeedbackApp(context)
    await context.addInitScript(() => localStorage.setItem('random-token-studio-offline-sync-paused-v1', 'true'))
    let release = () => {}
    let response = new Promise<void>((resolve) => { release = resolve })
    let failed = false
    await context.route('**/api/load_sync_conflict_snapshots', async (route) => {
      await response
      await route.fulfill({
        status: failed ? 503 : 200,
        contentType: 'application/json',
        body: JSON.stringify(failed ? { error: '快照读取失败验收' } : [
          { entityKey: 'material:1', target: 'material', snapshot: { revision: 2, value: '服务器版本', enabled: true, weight: 1 } },
        ]),
      })
    })
    await page.goto('/')
    await expect(page.locator('.workspace')).toBeVisible()
    // 用真实 IndexedDB 队列与入口打开，避免测试专用 UI 替代系统流程。
    const id = await page.evaluate(async () => {
      const queue = await import('../../src/modules/offlineEditQueue.ts')
      const { entry } = await queue.appendOfflineEditQueue({
        target: 'material', command: 'update_item', entityKey: 'material:1', expectedRevision: 1,
        payload: { id: 1, value: '本机版本', enabled: true, weight: 1 }, description: '同步状态验收',
        ancestor: { value: '共同祖先', revision: 1, enabled: true, weight: 1 },
      })
      await queue.updateOfflineEditQueueEntry(entry.id, { status: 'conflict', serverRevision: 2 })
      window.dispatchEvent(new Event('online'))
      return entry.id
    })
    await page.getByRole('button', { name: '处理冲突', exact: true }).click()
    const dialog = page.locator('.sync-conflict-dialog')
    await expect(dialog.getByRole('status')).toContainText('正在读取服务器快照')
    await expect(dialog.locator('.sync-conflict-comparison')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '重试所选', exact: true })).toHaveCount(0)
    release()
    await expect(dialog.getByRole('button', { name: '预览字段合并', exact: true })).toBeEnabled()

    // 成功读过旧快照后再次失败，不能沿用旧版本启用合并或服务器覆盖。
    failed = true
    response = new Promise<void>((resolve) => { release = resolve })
    await page.evaluate(async (entryId) => {
      const queue = await import('../../src/modules/offlineEditQueue.ts')
      await queue.updateOfflineEditQueueEntry(entryId, { attemptCount: 2 })
      window.dispatchEvent(new Event('online'))
    }, id)
    await expect(dialog.getByRole('status')).toContainText('正在读取服务器快照')
    await expect(dialog.locator('.sync-conflict-comparison')).toHaveCount(0)
    release()
    await expect(dialog.getByRole('alert')).toContainText('服务器快照读取失败')
    await expect(dialog.getByRole('button', { name: '预览字段合并', exact: true })).toBeDisabled()
    await expect(dialog.getByRole('button', { name: '批量采用服务器', exact: true })).toBeDisabled()
    failed = false
    response = Promise.resolve()
    await dialog.getByRole('button', { name: '重新读取服务器快照', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '预览字段合并', exact: true })).toBeEnabled()

    for (const [open, confirm] of [
      ['预览字段合并', '确认应用合并'], ['批量采用本机', '确认采用本机'],
      ['批量采用服务器', '确认采用服务器'], ['放弃所选', '确认放弃'],
    ]) {
      await dialog.getByRole('button', { name: open, exact: true }).click()
      await expect(dialog.locator('.native-dialog-footer').getByRole('button', { name: confirm, exact: true })).toBeVisible()
      await expect(dialog.getByRole('button', { name: '重试所选', exact: true })).toHaveCount(0)
      await expect(dialog.locator('.native-dialog-body').getByRole('button', { name: confirm, exact: true })).toHaveCount(0)
      await dialog.getByRole('button', { name: '返回检查', exact: true }).click()
    }
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await expect(dialog.getByRole('button', { name: '预览字段合并', exact: true })).toBeDisabled()
    await expect(dialog.getByRole('button', { name: '批量采用服务器', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: '放弃所选', exact: true }).click()
    await dialog.getByRole('button', { name: '确认放弃', exact: true }).click()
    await expect(dialog.getByText('离线队列已清空', { exact: true })).toBeVisible()
    const glyph = dialog.locator('.workspace-design-glyph')
    await expect(glyph).toHaveCSS('width', '24px')
    await expect(glyph).toHaveCSS('height', '24px')
    expect(await glyph.evaluate((element) => getComputedStyle(element).maskImage)).toMatch(/^url\(/)
    if (width === 1440) {
      const size = await dialog.evaluate((element) => ({
        width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
        header: element.querySelector('.native-dialog-header')!.getBoundingClientRect().height,
        footer: element.querySelector('.native-dialog-footer')!.getBoundingClientRect().height,
      }))
      // 触控操作保留 44px 高度，底栏按 16px 上下留白随之增长。
      expect(size).toEqual({ width: 1180, height: 820, header: 83, footer: hasTouch ? 76 : 68 })
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
    const artifactRoot = process.env.FIGMA_SYSTEM_ARTIFACTS
    if (artifactRoot) await page.screenshot({ path: `${artifactRoot}/sync-empty-${width}-${testInfo.project.name}.png` })
    await dialog.locator('.native-dialog-footer').getByRole('button', { name: '关闭', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  })
}