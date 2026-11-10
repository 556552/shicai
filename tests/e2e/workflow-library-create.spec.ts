import { expect, test } from '@playwright/test'
import type { WorkflowInstallPayload } from '../../src/modules/workflowTypes'
import { mockFeedbackApp } from './feedback-fixture'

test('workflow library creation confirms drafts and keeps installation and undo locked on every device', async ({ context, page }) => {
  await mockFeedbackApp(context)
  const requests: WorkflowInstallPayload[] = []
  let allowSuccess = false
  let releaseInstall!: () => void
  const installing = new Promise<void>((resolve) => { releaseInstall = resolve })
  await context.route('**/api/install_workflow', async (route) => {
    const payload = route.request().postDataJSON() as WorkflowInstallPayload
    requests.push(payload)
    if (!allowSuccess) {
      await installing
      await route.fulfill({ status: 503, json: { error: '模拟安装失败，保留草稿重试' } })
      return
    }
    await route.fulfill({ json: { reused: false, message: '已创建工作流', instance: {
      id: 10, workflowKey: payload.workflowKey, workflowVersion: 1, name: payload.name,
      status: 'ready', currentStep: 'ready', groupId: 10, groupName: payload.groupName,
      contentMode: payload.contentMode, installedItemIds: [1, 2], setup: {}, config: {}, definition: {},
      completedAt: '', archivedAt: null, createdAt: '', updatedAt: '',
    } } })
  })
  let undoRequests = 0
  let releaseUndo!: () => void
  const undoing = new Promise<void>((resolve) => { releaseUndo = resolve })
  await context.route('**/api/undo_workflow_install', async (route) => {
    undoRequests += 1
    await undoing
    await route.fulfill({ status: 503, json: { error: '模拟撤销失败，已创建的工作流仍保留' } })
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20_000 })
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('random-token-studio:open-workflow-launcher', { detail: { sceneId: 'draw-lots' } })))
  const overlay = page.locator('.workflow-launcher-overlay')
  const dialog = page.locator('.workflow-launcher-dialog')
  const name = dialog.getByRole('textbox', { name: '素材库名称', exact: true })
  await name.fill('工作流重试库')
  await dialog.getByRole('button', { name: /使用我的内容/ }).click()
  await dialog.locator('.workflow-setup textarea').fill('候选甲\n候选乙')
  expect(requests).toEqual([])

  // 同一事件轮中的连点与外部重开，不能先于 React 的 busy 提交重置请求编号。
  await dialog.getByRole('button', { name: '开始使用', exact: true }).evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
    window.dispatchEvent(new CustomEvent('random-token-studio:open-workflow-launcher', { detail: { sceneId: 'roll-call' } }))
  })
  try {
    await expect.poll(() => requests.length).toBe(1)
    await expect(dialog).toHaveAttribute('data-dialog-busy', 'true')
    await expect(dialog.locator('.native-dialog-title')).toHaveText('抽签')
    await expect(name).toHaveValue('工作流重试库')
    await expect(dialog.getByRole('button', { name: /用示例快速体验/ })).toBeDisabled()
    const close = dialog.getByRole('button', { name: '关闭', exact: true })
    await expect(close).toBeDisabled()
    await page.keyboard.press('Escape')
    await overlay.dispatchEvent('click')
    await close.dispatchEvent('click')
    await expect(overlay).toHaveCount(1)
    await expect(overlay).not.toHaveClass(/closing/)
    expect(requests).toHaveLength(1)
  } finally { releaseInstall() }
  await expect(dialog.getByRole('alert')).toContainText('模拟安装失败')
  await expect(name).toHaveValue('工作流重试库')
  await expect(dialog.locator('.workflow-setup textarea')).toHaveValue('候选甲\n候选乙')
  allowSuccess = true
  await dialog.getByRole('button', { name: '开始使用', exact: true }).click()
  await expect(dialog.locator('.workflow-success')).toBeVisible()
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual(requests[0])
  expect(requests[0].requestId).toBeTruthy()
  expect(requests[1].groupName).toBe('工作流重试库')

  await dialog.getByRole('button', { name: '撤销本次创建', exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  try {
    await expect.poll(() => undoRequests).toBe(1)
    await expect(dialog).toHaveAttribute('data-dialog-busy', 'true')
    await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await overlay.dispatchEvent('click')
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('random-token-studio:open-workflow-launcher', { detail: { sceneId: 'roll-call' } })))
    await expect(dialog.locator('.workflow-success')).toBeVisible()
    await expect(overlay).not.toHaveClass(/closing/)
    expect(undoRequests).toBe(1)
  } finally { releaseUndo() }
  await expect(dialog.getByRole('status')).toContainText('模拟撤销失败')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(overlay).toHaveCount(0)
})