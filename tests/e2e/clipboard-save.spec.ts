import { expect, test, type BrowserContext } from '@playwright/test'
import type { ClipboardState } from '../../src/modules/clipboardTypes'
import { emptyClipboardState } from '../../src/modules/clipboardState'

async function clipboardFixture(context: BrowserContext, failFirstSave = false) {
  const date = '2026-10-10 12:00:00'
  const groups = [1, 2].map((id) => ({ id, name: `素材库 ${id}`, displayConfig: {}, itemCount: 0, createdAt: date, updatedAt: date }))
  const data = {
    activeGroupId: 1, categories: [], groups, items: [], status: { ok: true, message: 'clipboard fixture' },
    dbConfig: { driver: 'sqlite', path: '/tmp/clipboard-fixture.sqlite', database: 'fixture', host: '', port: 0, user: '', password: '' },
    materialPage: { total: 0, limit: 120, offset: 0, hasMore: false }, history: [], historyPage: { total: 0, limit: 80, offset: 0, hasMore: false }, presets: [], quoteGroups: [], quoteItems: [], tagStats: [],
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, theme: 'light', language: 'zh-CN', resultDensity: 'standard', resultDisplayMode: 'auto', memoryEnabled: true, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryDesiredRetention: 0.9, memoryMaxDailyReviews: 50 },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { dueCount: 0, pendingCount: 0, shouldNotify: false, totalPlans: 0, totalReviews: 0 } },
  }
  let state = emptyClipboardState()
  let revision = 0
  let first = failFirstSave
  const saves: Array<{ requestId: string; groupId: number; entries: Array<{ clientId: string; title: string; text: string; images: Array<{ mimeType: string; dataBase64: string }> }> }> = []
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => '# 最新复制\n\n**保留加粗**\n\n```python\nx = 2 ** 3\n```' } })
  })
  await context.route('**/api/**', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()!
    const payload = route.request().method() === 'POST' ? route.request().postDataJSON() : {}
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'load_material_page') body = { ...data.materialPage, items: [] }
    if (command === 'load_history_page') body = { ...data.historyPage, items: [] }
    if (['load_items_for_groups', 'list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command)) body = []
    if (command === 'list_background_assets') body = { items: [], hasMore: false, limit: 80, offset: 0, total: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') body = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'load_learning_overview') body = { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] } }
    if (command === 'load_tag_center') body = { tags: [], total: 0 }
    if (command === 'load_workflow_launcher_state') body = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'manual', onboardingVersion: 0 }
    if (command === 'load_clipboard_state') body = payload?.summaryOnly ? { revision, scope: 'fixture-clipboard', pendingCount: state.records.filter((record) => record.status === 'pending').length } : { revision, scope: 'fixture-clipboard', state, conflict: false, limits: { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 } }
    if (command === 'save_clipboard_state') {
      const conflict = payload.expectedRevision !== revision || payload.expectedScope !== 'fixture-clipboard'
      if (!conflict) { state = payload.state as ClipboardState; revision += 1 }
      body = { revision, scope: 'fixture-clipboard', state, conflict, limits: { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 } }
    }
    if (command === 'add_complex_items') {
      saves.push(payload)
      if (first) { first = false; await route.fulfill({ status: 503, json: { error: '模拟网络失败' } }); return }
      body = { message: `已新增 ${payload.entries.length} 条复杂素材`, insertedIds: payload.entries.map((_: unknown, index: number) => 100 + index), insertedValues: payload.entries.map((entry: { text: string }) => entry.text), outcomes: payload.entries.map((entry: { clientId: string }, index: number) => ({ clientId: entry.clientId, status: 'saved', itemId: 100 + index })), data }
    }
    await route.fulfill({ json: body })
  })
  return { saves, state: () => state, remoteEdit: () => {
    state = structuredClone(state)
    state.drafts[state.records[0].id].text = '另一设备的编辑内容'
    revision += 1
  } }
}

test('多选分块编辑、锁定素材库和跨会话恢复', async ({ page, context }, testInfo) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  // 等待首屏后的小型领域入口就绪，使铃铛可在点击时直接发起读取。
  await expect.poll(async () => page.locator('.native-icon-action[title="读取并保存剪贴板内容"]').count()).toBe(1)
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  await dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' }).evaluate((element) => {
    const data = new DataTransfer(); data.setData('text/plain', '# 第二条\n\n第二条完整正文')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await dialog.getByRole('button', { name: '选择剪贴板内容' }).click()
  await dialog.getByRole('checkbox', { name: '选择 第二条' }).check()
  await dialog.getByRole('button', { name: '使用所选 2 条' }).click()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(2)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill('修改后独立正文，保留 **加粗**')
  await dialog.getByRole('combobox', { name: '保存到素材库', exact: true }).selectOption('2')
  await dialog.getByRole('button', { name: '锁定此素材库，下次打开继续使用' }).click()
  await page.screenshot({ path: testInfo.outputPath('clipboard-editor.png') })
  await dialog.getByRole('button', { name: '保存 2 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].groupId).toBe(2)
  expect(fixture.saves[0].entries.map((entry) => entry.text)).toContain('修改后独立正文，保留 **加粗**')
  expect(fixture.saves[0].entries.map((entry) => entry.text).some((text) => text.includes('x = 2 ** 3'))).toBe(true)
  await expect.poll(() => fixture.state().preferences.recentGroupId).toBe(2)
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('combobox', { name: '保存到素材库', exact: true })).toHaveValue('2')
  const overflow = await dialog.evaluate((element) => element.scrollWidth > element.clientWidth + 1)
  expect(overflow).toBe(false)
})

test('保存结果未知后重试复用请求编号并保留草稿', async ({ page, context }) => {
  const fixture = await clipboardFixture(context, true)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.waitForTimeout(1600)
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect(dialog.getByText(/保存未完成：/)).toBeVisible()
  await dialog.getByRole('button', { name: '重试保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(2)
  expect(fixture.saves[0].requestId).toBe(fixture.saves[1].requestId)
  await expect.poll(() => fixture.state().records[0].status).toBe('saved')
})

test('图片字节同步并随各块一起保存', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  await dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' }).evaluate((element) => {
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII='), (character) => character.charCodeAt(0))
    const data = new DataTransfer(); data.items.add(new File([bytes], '剪贴板图片.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await dialog.getByRole('button', { name: '添加最新一条', exact: true }).click()
  await expect(dialog.getByRole('img', { name: '剪贴板图片.png' })).toBeVisible()
  await dialog.getByRole('button', { name: '保存 2 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  const image = fixture.saves[0].entries.flatMap((entry) => entry.images)[0]
  expect(image.mimeType).toBe('image/png')
  expect(image.dataBase64.startsWith('iVBOR')).toBe(true)
  expect(image.dataBase64).not.toContain('data:')
  await expect.poll(() => fixture.state().records.some((record) => record.images.length && record.status === 'saved')).toBe(true)
})

test('另一设备同时编辑时两个版本都保留', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect.poll(() => fixture.state().records.length).toBe(1)
  fixture.remoteEdit()
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill('本机尚未同步的编辑内容')
  await expect(dialog.getByRole('button', { name: '以当前草稿继续', exact: true })).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue('本机尚未同步的编辑内容')
  await dialog.getByRole('button', { name: '以当前草稿继续', exact: true }).click()
  await expect.poll(() => fixture.state().records.length).toBe(2)
  const texts = Object.values(fixture.state().drafts).map((draft) => draft.text)
  expect(texts).toContain('另一设备的编辑内容')
  expect(texts).toContain('本机尚未同步的编辑内容')
})