import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test.use({ reducedMotion: 'reduce' })

async function openArchive(page: Page) {
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练', exact: true })
  await feedback.getByRole('button', { name: '卡住', exact: true }).click()
  await expect(feedback.getByText('卡住已保存，可稍后补充')).toBeVisible()
  await feedback.getByRole('radio', { name: '更多', exact: true }).click()
  await feedback.getByRole('button', { name: /设置.*隐私、提醒和数据管理/ }).click()
  const archive = feedback.locator('details.feedback-data-management').filter({ hasText: '数据管理（高级）' })
  await archive.getByText('数据管理（高级）', { exact: true }).click()
  return archive
}

function exportPage() {
  return {
    archive: { events: [], exportedAt: new Date().toISOString(), version: 2 },
    cursor: 0, eventCount: 0, hasMore: false, snapshotMaxId: 0, totalEventCount: 0,
  }
}

test('feedback archive export keeps one request pending and prevents conflicting data actions', async ({ context, page }) => {
  await mockFeedbackApp(context)
  let requests = 0
  let release = () => {}
  const pending = new Promise<void>((resolve) => { release = resolve })
  await context.route('**/api/export_feedback_archive', async (route) => {
    requests += 1
    await pending
    await route.fulfill({ json: exportPage() })
  })
  const archive = await openArchive(page)
  const exportButton = archive.getByRole('button', { name: /导出归档/ })
  try {
    await exportButton.click()
    await expect.poll(() => requests).toBe(1)
    await expect(exportButton).toBeDisabled()
    await expect(exportButton).toHaveAttribute('aria-busy', 'true')
    await expect(archive.getByRole('button', { name: '导入归档', exact: true })).toBeDisabled()
    await expect(archive.getByRole('button', { name: '清空记录', exact: true })).toBeDisabled()
    await expect(archive.getByLabel('反馈归档密码', { exact: true })).toBeDisabled()
    // 连续键盘激活不会越过 busy 保护再启动一份导出。
    await exportButton.press('Enter')
    expect(requests).toBe(1)
  } finally { release() }
  const file = await page.waitForEvent('download')
  const payload = JSON.parse(readFileSync((await file.path())!, 'utf8'))
  expect(payload.version).toBe(2)
  expect(payload.integrity.algorithm).toBe('SHA-256')
  await expect(archive.getByRole('status')).toContainText('反馈归档已导出')
  await expect(exportButton).toBeEnabled()
})

test('feedback archive export reports a server error beside the controls and retries successfully', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockFeedbackApp(context)
  let unavailable = true
  await context.route('**/api/export_feedback_archive', async (route) => {
    if (unavailable) await route.fulfill({ status: 503, json: { error: '归档导出服务暂时不可用' } })
    else await route.fulfill({ json: exportPage() })
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const archive = await openArchive(page)
  const exportButton = archive.getByRole('button', { name: /导出归档/ })
  await exportButton.click()
  const status = archive.getByRole('status')
  await expect(status).toContainText('反馈归档导出失败')
  await expect(status).toContainText('归档导出服务暂时不可用')
  await status.scrollIntoViewIfNeeded()
  await expect(status).toBeInViewport()
  await expect(exportButton).toBeEnabled()
  expect(errors).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('archive-export-error.png') })
  unavailable = false
  const download = page.waitForEvent('download')
  await exportButton.click()
  expect((await download).suggestedFilename()).toMatch(/反馈.*\.json$/)
  await expect(status).toHaveText('反馈归档已导出')
  await expect(exportButton).toBeEnabled()
  expect(errors).toEqual([])
})