import { expect, test } from '@playwright/test'
import type { ClipboardState } from '../../src/modules/clipboardTypes'
import { mockFeedbackApp } from './feedback-fixture'

test('clipboard library creation preserves drafts on cancel and failure and only selects on success', async ({ page, context }) => {
  const date = '2026-11-10 10:00:00'
  const groups = [{ id: 1, name: '原素材库', displayConfig: {}, archived: false, itemCount: 0, createdAt: date, updatedAt: date }]
  await mockFeedbackApp(context, { data: { groups } })
  // 只读测试页的替身剪贴板，不接触宿主系统剪贴板。
  await context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { readText: async () => '待整理的剪贴板正文' },
  }))
  let state: ClipboardState = {
    schemaVersion: 1, records: [], drafts: {},
    session: { selectedIds: [], targetGroupId: null, commonTags: [], activeTab: 'preview', open: false },
    preferences: { captureEnabled: false, recentGroupId: null, lockedGroupId: null, maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024 },
  }
  let revision = 0
  let saves = 0
  const scope = 'clipboard-library-create-fixture'
  const limits = { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 }
  await context.route(/\/api\/(load_clipboard_state|save_clipboard_state|add_complex_items)$/, async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON()
    if (command === 'add_complex_items') {
      saves += 1
      await route.fulfill({ status: 422, json: { error: '创建素材库不能直接保存剪贴板' } })
      return
    }
    if (command === 'save_clipboard_state') { state = payload.state; revision += 1 }
    await route.fulfill({ json: payload.summaryOnly
      ? { revision, scope, captureEnabled: false, pendingCount: state.records.filter((record) => record.status === 'pending').length }
      : { revision, scope, state, conflict: false, limits } })
  })
  const loaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  const data = await (await loaded).json()
  await expect(page.locator('main.app-ready')).toBeVisible()
  const creates: Array<{ name: string }> = []
  let release = () => {}
  const pending = new Promise<void>((resolve) => { release = resolve })
  await context.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as { name: string }
    creates.push(payload)
    if (creates.length === 1) {
      await pending
      await route.fulfill({ status: 422, json: { error: '模拟创建失败，请重试' } })
      return
    }
    groups.push({ ...groups[0], id: 3, name: payload.name })
    await route.fulfill({ json: { message: '素材库已创建', groupId: 3, data: { ...data, groups } } })
  })
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const clipboard = page.locator('.clipboard-save-dialog')
  await expect(clipboard.locator('.clipboard-content-block')).toHaveCount(1)
  await clipboard.getByRole('tab', { name: '编辑正文', exact: true }).click()
  const body = clipboard.getByRole('textbox', { name: '第 1 条素材正文', exact: true })
  await body.fill('编辑后的内容仍需我确认保存')
  const target = clipboard.getByRole('combobox', { name: '保存到素材库', exact: true })
  await expect(target).toHaveValue('1')
  const trigger = clipboard.getByRole('button', { name: '新建素材库', exact: true })
  await trigger.click()
  const create = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const name = create.getByRole('textbox', { name: '新素材库名称', exact: true })
  await expect(name).toBeFocused()
  await name.fill('取消的新库')
  for (const key of ['Enter', 'Escape']) await name.dispatchEvent('keydown', { key, keyCode: 229, bubbles: true })
  await expect(name).toHaveValue('取消的新库')
  await create.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(target).toHaveValue('1')
  await expect(body).toHaveValue('编辑后的内容仍需我确认保存')
  expect(creates).toHaveLength(0)
  expect(saves).toBe(0)
  await trigger.click()
  await name.fill('剪贴板新库')
  expect(await create.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  const submit = create.getByRole('button', { name: /^创建并选择/ })
  try {
    await submit.click()
    await expect.poll(() => creates.length).toBe(1)
    await expect(submit).toBeDisabled()
    await expect(clipboard.getByRole('button', { name: '稍后处理', exact: true, includeHidden: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(create).toBeVisible()
  } finally { release() }
  await expect(submit).toBeEnabled()
  await expect(name).toHaveValue('剪贴板新库')
  await expect(create.getByRole('alert')).toBeVisible()
  await submit.click()
  await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
  await expect(target).toHaveValue('3')
  await expect(target.locator('option:checked')).toHaveText('剪贴板新库')
  await expect(body).toHaveValue('编辑后的内容仍需我确认保存')
  await expect(clipboard.getByRole('button', { name: '保存 1 条素材', exact: true })).toBeEnabled()
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  expect(creates.map((payload) => payload.name)).toEqual(['剪贴板新库', '剪贴板新库'])
  expect(saves).toBe(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // 底部关闭与标题关闭共用退场，不能在动效开始前瞬间卸载。
  const dismissal = await clipboard.evaluateHandle((element) => {
    const root = element.closest('.native-dialog-overlay')!
    let closing = false
    const observer = new MutationObserver(() => { closing ||= root.classList.contains('closing') })
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return { finish() { observer.disconnect(); return closing } }
  })
  await clipboard.getByRole('button', { name: '稍后处理', exact: true }).click()
  await expect(clipboard).toHaveCount(0)
  expect(await dismissal.evaluate((observer) => observer.finish())).toBe(true)
})