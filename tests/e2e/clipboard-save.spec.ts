import { expect, test, type BrowserContext, type Locator } from '@playwright/test'
import type { ClipboardState } from '../../src/modules/clipboardTypes'

async function clipboardFixture(context: BrowserContext, failFirstSave = false) {
  const date = '2026-10-10 12:00:00'
  const groups = [1, 2].map((id) => ({ id, name: `素材库 ${id}`, displayConfig: {}, archived: false, itemCount: 0, createdAt: date, updatedAt: date }))
  const data = {
    activeGroupId: 1, categories: [], groups, items: [], status: { ok: true, message: 'clipboard fixture' },
    dbConfig: { driver: 'sqlite', path: '/tmp/clipboard-fixture.sqlite', database: 'fixture', host: '', port: 0, user: '', password: '' },
    materialPage: { total: 0, limit: 120, offset: 0, hasMore: false }, history: [], historyPage: { total: 0, limit: 80, offset: 0, hasMore: false }, presets: [], quoteGroups: [], quoteItems: [], tagStats: [],
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, theme: 'light', language: 'zh-CN', resultDensity: 'standard', resultDisplayMode: 'auto', memoryEnabled: true, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryDesiredRetention: 0.9, memoryMaxDailyReviews: 50 },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { dueCount: 0, pendingCount: 0, shouldNotify: false, totalPlans: 0, totalReviews: 0 } },
  }
  // 浏览器领域模块依赖 Vite 环境；Node 侧仅构造协议种子，不导入运行时模块。
  let state: ClipboardState = {
    schemaVersion: 1, records: [], drafts: {},
    session: { selectedIds: [], targetGroupId: null, commonTags: [], activeTab: 'preview', open: false },
    preferences: { captureEnabled: false, recentGroupId: null, lockedGroupId: null, maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024 },
  }
  let revision = 0
  let first = failFirstSave
  let recordsAvailable = true
  let malformedOutcomes = false
  let saveHold: Promise<void> | null = null
  const saves: Array<{ requestId: string; groupId: number; entries: Array<{ clientId: string; title: string; text: string; tags: string[]; images: Array<{ mimeType: string; dataBase64: string }> }> }> = []
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => '# 最新复制\n\n**保留加粗**\n\n```python\nx = 2 ** 3\n```' } })
  })
  await context.route('**/api/**', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()!
    const payload = route.request().method() === 'POST' ? route.request().postDataJSON() : {}
    if (!recordsAvailable && ['load_clipboard_state', 'save_clipboard_state'].includes(command)) {
      await route.fulfill({ status: 503, json: { error: '同步记录暂时不可用' } }); return
    }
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
    if (command === 'load_clipboard_state') body = payload?.summaryOnly ? { revision, scope: 'fixture-clipboard', captureEnabled: state.preferences.captureEnabled, pendingCount: state.records.filter((record) => record.status === 'pending').length } : { revision, scope: 'fixture-clipboard', state, conflict: false, limits: { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 } }
    if (command === 'save_clipboard_state') {
      const conflict = payload.expectedRevision !== revision || payload.expectedScope !== 'fixture-clipboard'
      if (!conflict) { state = payload.state as ClipboardState; revision += 1 }
      body = { revision, scope: 'fixture-clipboard', state, conflict, limits: { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 } }
    }
    if (command === 'add_complex_items') {
      saves.push(payload)
      if (saveHold) { const pending = saveHold; saveHold = null; await pending }
      if (first) { first = false; await route.fulfill({ status: 503, json: { error: '模拟网络失败' } }); return }
      const outcomes = payload.entries.map((entry: { clientId: string }, index: number) => ({ clientId: entry.clientId, status: 'saved', itemId: 100 + index }))
      body = { message: `已新增 ${payload.entries.length} 条复杂素材`, insertedIds: payload.entries.map((_: unknown, index: number) => 100 + index), insertedValues: payload.entries.map((entry: { text: string }) => entry.text), outcomes: malformedOutcomes ? outcomes.slice(0, -1) : outcomes, data }
    }
    await route.fulfill({ json: body })
  })
  return { saves, state: () => state,
    setRecordsAvailable: (available: boolean) => { recordsAvailable = available },
    setMalformedOutcomes: (malformed: boolean) => { malformedOutcomes = malformed },
    lockUnavailableGroup: () => { state.preferences.lockedGroupId = 2; groups[1].archived = true },
    holdNextSave: () => { let release!: () => void; saveHold = new Promise<void>((resolve) => { release = resolve }); return release },
    remoteEdit: () => {
    state = structuredClone(state)
    state.drafts[state.records[0].id].text = '另一设备的编辑内容'
    revision += 1
  } }
}

async function denyClipboard(context: BrowserContext) {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => { throw new DOMException('Clipboard access denied', 'NotAllowedError') } } })
  })
}

async function pasteText(dialog: Locator, text: string) {
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  await dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' }).evaluate((element, value) => {
    const data = new DataTransfer(); data.setData('text/plain', value)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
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
  await expect.poll(() => fixture.state().records[0]?.status).toBe('saved')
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

test('读取权限拒绝仍可主动粘贴，空正文阻止保存且编辑不被失败读取覆盖', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByText(/也可以在窗口内主动粘贴/)).toBeVisible()
  await pasteText(dialog, '# 手动保存\n\n权限拒绝也不会阻碍主动粘贴')
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  const editor = dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })
  await editor.fill(' ')
  await expect(dialog.getByRole('button', { name: '保存 1 条素材' })).toBeDisabled()
  await editor.fill('保留手动编辑后的正文')
  await dialog.getByRole('button', { name: '读取当前剪贴板', exact: true }).click()
  await expect(dialog.getByText(/也可以在窗口内主动粘贴/)).toBeVisible()
  await expect(editor).toHaveValue('保留手动编辑后的正文')
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].entries[0].text).toBe('保留手动编辑后的正文')
})

test('首次同步不可用仍缓存草稿，刷新后恢复并在重连后保存', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  fixture.setRecordsAvailable(false)
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByRole('button', { name: '主动粘贴', exact: true })).toBeEnabled()
  await pasteText(dialog, '# 离线草稿\n\n网络不可用时的正文')
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill('离线编辑后需要保留的完整正文')
  // 等待领域的一次本机落盘节流；不等待任何远程保存成功。
  await page.waitForTimeout(1300)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue('离线编辑后需要保留的完整正文')
  expect(fixture.saves).toHaveLength(0)
  fixture.setRecordsAvailable(true)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => fixture.state().records.length).toBe(1)
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].entries[0].text).toBe('离线编辑后需要保留的完整正文')
})

test('远程更新后的干净记录也能在服务不可用时从本机恢复', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect.poll(() => fixture.state().records.length).toBe(1)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await expect.poll(() => fixture.state().session.activeTab).toBe('edit')
  await expect(dialog.getByText(/已同步到当前工作区/)).toBeVisible()
  fixture.remoteEdit()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue('另一设备的编辑内容')
  await page.waitForTimeout(1100)
  fixture.setRecordsAvailable(false)
  await denyClipboard(context)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue('另一设备的编辑内容')
})

test('锁定素材库归档后阻止保存，重选时同步更换锁定目标', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  fixture.lockUnavailableGroup()
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByText('目标素材库不可用，请重新选择。内容仍保留。')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '保存 1 条素材' })).toBeDisabled()
  expect(fixture.saves).toHaveLength(0)
  await dialog.getByRole('combobox', { name: '保存到素材库', exact: true }).selectOption('1')
  await expect(dialog.getByRole('button', { name: '解除素材库锁定' })).toBeVisible()
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.state().preferences.lockedGroupId).toBe(1)
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].groupId).toBe(1)
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('combobox', { name: '保存到素材库', exact: true })).toHaveValue('1')
})

test('保存过程中禁用编辑、关闭和再次读取，避免重复提交', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  const release = fixture.holdNextSave()
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '读取当前剪贴板', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '稍后处理', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '保存 1 条素材' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  release()
  await expect.poll(() => fixture.state().records[0]?.status).toBe('saved')
  expect(fixture.saves).toHaveLength(1)
})

test('逐条结果缺失时不误报成功，恢复后使用同一请求编号重试', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  fixture.setMalformedOutcomes(true)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await pasteText(dialog, '# 结果未知的第二条\n\n完整保留第二条内容')
  await dialog.getByRole('button', { name: '添加最新一条', exact: true }).click()
  const tagPrefix = '共同前缀'.repeat(10)
  await dialog.getByRole('textbox', { name: '统一添加标签', exact: true }).fill(`${tagPrefix}甲, ${tagPrefix}乙`)
  await dialog.getByRole('button', { name: '保存 2 条素材' }).click()
  await expect(dialog.getByText(/保存未完成：/)).toBeVisible()
  await expect(dialog.getByText('已新增 2 条复杂素材')).toHaveCount(0)
  expect(fixture.state().records.every((record) => record.status === 'pending')).toBe(true)
  fixture.setMalformedOutcomes(false)
  await dialog.getByRole('button', { name: '重试保存 2 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(2)
  expect(fixture.saves[1].entries).toEqual(fixture.saves[0].entries)
  expect(fixture.saves[0].entries.every((entry) => entry.tags.length === 1 && entry.tags[0].length === 32)).toBe(true)
  expect(fixture.saves[0].requestId).toBe(fixture.saves[1].requestId)
  await expect.poll(() => fixture.state().records.every((record) => record.status === 'saved')).toBe(true)
})

test('已保存内容重新编辑并移出所选后，清理历史仍保留改稿', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.state().records[0]?.status).toBe('saved')
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill('保存后另行修改、尚未再次保存的正文')
  await dialog.getByRole('button', { name: '移除第 1 条内容', exact: true }).click()
  await dialog.getByRole('button', { name: '选择剪贴板内容' }).click()
  // 唯一的已保存记录带有新改稿，不能被批量清理作为已处理内容删除。
  await expect(dialog.locator('.clipboard-history-cleanup button')).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '选择 最新复制', exact: true }).check()
  await dialog.getByRole('button', { name: '使用所选 1 条' }).click()
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue('保存后另行修改、尚未再次保存的正文')
})

test('受限浏览器没有安全上下文加密 API 时仍能主动粘贴并保存', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await denyClipboard(context)
  await context.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, 'subtle', { configurable: true, get: () => undefined })
    Object.defineProperty(Crypto.prototype, 'randomUUID', { configurable: true, value: undefined })
  })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByRole('button', { name: '主动粘贴', exact: true })).toBeEnabled()
  await pasteText(dialog, '# 受限浏览器\n\n主动粘贴的正文也能保存')
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  await expect.poll(() => fixture.state().records[0]?.status).toBe('saved')
})