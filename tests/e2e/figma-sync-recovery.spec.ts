import { expect, test, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function addQueuedOperation(page: Page, itemId: number, conflict: boolean) {
  return page.evaluate(async ({ itemId, conflict }) => {
    const queue = await import('../../src/modules/offlineEditQueue.ts')
    const { entry } = await queue.appendOfflineEditQueue({
      target: 'material', command: 'update_item', entityKey: `material:${itemId}`, expectedRevision: 1,
      payload: { id: itemId, value: '待恢复内容', enabled: true, weight: 1 }, description: `同步恢复 ${itemId}`,
      ancestor: { revision: 1, value: '共同祖先', enabled: true, weight: 1 },
    })
    await queue.updateOfflineEditQueueEntry(entry.id, { status: conflict ? 'conflict' : 'failed', serverRevision: conflict ? 2 : null })
    window.dispatchEvent(new Event('online'))
    return entry.id
  }, { itemId, conflict })
}

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-offline-sync-paused-v1', 'true'))
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible()
})

test('Figma sync retry reports local queue read failure and allows a successful retry', async ({ context, page }, testInfo) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await addQueuedOperation(page, 1, false)
  await page.getByRole('button', { name: '队列管理', exact: true }).click()
  const dialog = page.locator('.sync-conflict-dialog')
  await dialog.getByRole('checkbox', { name: '选择同步恢复 1', exact: true }).check()
  const retry = dialog.getByRole('button', { name: '重试所选', exact: true })

  // 模拟浏览器本地队列读取失败，仍通过真实业务入口触发重试。
  await page.evaluate(() => {
    const original = IDBIndex.prototype.getAll
    IDBIndex.prototype.getAll = function (...args) {
      if (this.objectStore.name === 'queue' && this.name === 'scope') {
        IDBIndex.prototype.getAll = original
        throw new Error('本地离线队列暂时不可读')
      }
      return original.apply(this, args)
    }
  })
  await retry.click()
  await expect(dialog.getByRole('alert')).toHaveText('本地离线队列暂时不可读')
  await expect(retry).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('sync-retry-error.png') })

  let release = () => {}
  const response = new Promise<void>((resolve) => { release = resolve })
  await context.route('**/api/update_item', async (route) => {
    await response
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ revision: 3 }) })
  })
  await retry.click()
  await expect(dialog.locator('.native-dialog-footer button[aria-busy="true"]')).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '放弃所选', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  release()
  await expect(dialog.getByText('离线队列已清空', { exact: true })).toBeVisible()
  expect(pageErrors).toEqual([])
})

for (const snapshotFailed of [false, true]) {
  test(`Figma sync retry remains available after a ${snapshotFailed ? 'failed' : 'loading'} conflict snapshot is removed`, async ({ context, page }) => {
    let release = () => {}
    const response = new Promise<void>((resolve) => { release = resolve })
    await context.route('**/api/load_sync_conflict_snapshots', async (route) => {
      await response
      await route.fulfill({ status: snapshotFailed ? 503 : 200, contentType: 'application/json', body: snapshotFailed ? JSON.stringify({ error: '快照读取失败验收' }) : '[]' })
  })
  const conflictId = await addQueuedOperation(page, 1, true)
  await addQueuedOperation(page, 2, false)
  await page.getByRole('button', { name: '处理冲突', exact: true }).click()
  const dialog = page.locator('.sync-conflict-dialog')
  await expect(dialog.getByRole('status')).toContainText('正在读取服务器快照')
  if (snapshotFailed) {
    release()
    await expect(dialog.getByRole('alert')).toContainText('服务器快照读取失败')
  }
  await page.evaluate(async (id) => {
    await (await import('../../src/modules/offlineEditQueue.ts')).removeOfflineEditQueueEntry(id)
    window.dispatchEvent(new Event('online'))
  }, conflictId)
  await expect(dialog.getByRole('checkbox', { name: '选择同步恢复 1', exact: true })).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: '选择同步恢复 2', exact: true }).check()
  await expect(dialog.getByRole('button', { name: '重试所选', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '重试所选', exact: true }).click()
  await expect(dialog.getByText('离线队列已清空', { exact: true })).toBeVisible()
  release()
  })
}