import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import type { ClipboardState } from '../../src/modules/clipboardTypes'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

async function clipboardFixture(context: BrowserContext, failFirstSave = false, maxBytes = 12 * 1024 * 1024) {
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
    preferences: { captureEnabled: false, recentGroupId: null, lockedGroupId: null, maxRecords: 100, retentionDays: 30, maxBytes },
  }
  let revision = 0
  let first = failFirstSave
  let recordsAvailable = true
  let malformedOutcomes = false
  let duplicateOutcomes = false
  let malformedClipboardState = false
  let malformedClipboardResponses = 0
  let saveHold: Promise<void> | null = null
  const deviceId = '01234567-0123-4123-8123-012345678901'
  const collectorDevices = [{ id: deviceId, label: '测试 Mac', platform: 'macos', agentVersion: '0.1.0', status: 'active', lastSeenAt: '2026-10-10T00:00:00.000Z' }]
  const limits = { maxRecords: 100, retentionDays: 30, maxBytes, maxRecordBytes: 10 * 1024 * 1024 }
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
    if (command === 'list_clipboard_collector_devices') body = { protocolVersion: 1, scope: 'fixture-clipboard', devices: collectorDevices }
    if (command === 'create_clipboard_collector_pairing') body = { protocolVersion: 1, pairing: { id: deviceId, scope: 'fixture-clipboard', expiresAt: new Date(Date.now() + 300000).toISOString() }, pairingCode: 'ABCD-1234-5678' }
    if (command === 'revoke_clipboard_collector_device') { collectorDevices[0].status = 'revoked'; body = { revoked: true, device: collectorDevices[0] } }
    if (command === 'load_clipboard_state') body = payload?.summaryOnly ? { revision, scope: 'fixture-clipboard', captureEnabled: state.preferences.captureEnabled, pendingCount: state.records.filter((record) => record.status === 'pending').length } : { revision, scope: 'fixture-clipboard', state, conflict: false, limits }
    if (command === 'save_clipboard_state') {
      const conflict = payload.expectedRevision !== revision || payload.expectedScope !== 'fixture-clipboard'
      if (!conflict && Buffer.byteLength(JSON.stringify(payload.state)) > maxBytes) { await route.fulfill({ status: 413, json: { error: '剪贴板历史容量已达上限' } }); return }
      if (!conflict) { state = payload.state as ClipboardState; revision += 1 }
      body = { revision, scope: 'fixture-clipboard', state, conflict, limits }
      if (malformedClipboardState) {
        malformedClipboardState = false; malformedClipboardResponses += 1
        body = { revision, scope: 'fixture-clipboard', state: { ...state, records: undefined }, conflict, limits }
      }
    }
    if (command === 'add_complex_items') {
      saves.push(payload)
      if (saveHold) { const pending = saveHold; saveHold = null; await pending }
      if (first) { first = false; await route.fulfill({ status: 503, json: { error: '模拟网络失败' } }); return }
      const outcomes = payload.entries.map((entry: { clientId: string }, index: number) => ({ clientId: entry.clientId, status: duplicateOutcomes ? 'duplicate' : 'saved', itemId: 100 + index }))
      body = { message: `已新增 ${payload.entries.length} 条复杂素材`, insertedIds: payload.entries.map((_: unknown, index: number) => 100 + index), insertedValues: payload.entries.map((entry: { text: string }) => entry.text), outcomes: malformedOutcomes ? outcomes.slice(0, -1) : outcomes, data }
    }
    await route.fulfill({ json: body })
  })
  return { saves, groups, state: () => state,
    appendNativeText: (text: string, index: number, html?: string) => {
      state = structuredClone(state)
      const bytes = Buffer.from(html ?? text), eventId = `01234567-0123-4123-8123-${String(index).padStart(12, '0')}`
      const capturedAt = new Date().toISOString()
      const mimeType = html ? 'text/html' : 'text/plain'
      const original = { mimeType, role: 'original' as const, encoding: 'binary' as const, byteLength: bytes.length, dataBase64: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') }
      state.records.unshift({ id: `native:${deviceId}:${eventId}`, contentHash: `native-text-${index}`, capturedAt, title: `大段 ${index}`, plainText: text, text, html, sourceLabel: 'Word', status: 'pending', materialId: null, images: [], captureMode: 'native-clipboard', normalizationVersion: 0,
        captureMeta: { deviceId, eventId, captureHash: 'f'.repeat(64) }, sourceArtifact: { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt, primaryMimeType: mimeType, parts: html ? [original, { ...original, role: 'derived' }] : [original], files: [] } })
      revision += 1
    },
    appendNative: () => {
      state = structuredClone(state)
      const bytes = Buffer.from('{\\rtf1 原始 Word 内容}')
      state.records.unshift({ id: `native:${deviceId}:${deviceId}`, contentHash: 'native-rtf-hash', capturedAt: new Date().toISOString(), title: 'Word 原文', plainText: '原生标题\n保留加粗\nx = 2 ** 3', html: '<h2>原生标题</h2><p><strong>保留加粗</strong></p><pre><code>x = 2 ** 3</code></pre>', text: '原生标题\n保留加粗\nx = 2 ** 3', sourceLabel: 'Word', status: 'pending', materialId: null, images: [], captureMode: 'native-clipboard', normalizationVersion: 0,
        captureMeta: { deviceId, eventId: deviceId, captureHash: 'f'.repeat(64) }, sourceArtifact: { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt: new Date().toISOString(), primaryMimeType: 'text/rtf', parts: [{ mimeType: 'text/rtf', role: 'original', encoding: 'binary', byteLength: bytes.length, dataBase64: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') }], files: [] } })
      revision += 1
      return bytes
    },
    setRecordsAvailable: (available: boolean) => { recordsAvailable = available },
    setMalformedOutcomes: (malformed: boolean) => { malformedOutcomes = malformed },
    setDuplicateOutcomes: (duplicate: boolean) => { duplicateOutcomes = duplicate },
    malformedClipboardResponseCount: () => malformedClipboardResponses,
    malformNextClipboardSave: () => { malformedClipboardState = true },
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

async function helperReleaseFixture(context: BrowserContext, mode: 'valid' | 'damaged' | 'missing' | 'mismatch' = 'valid') {
  const bytes = Buffer.from('PK\u0003\u0004configured-mac-helper-fixture')
  let downloads = 0
  let authenticated = false
  let currentBytes = bytes
  let currentVersion = '0.1.0'
  let currentName = 'ShicaiClipboardHelper-configured.zip'
  let releases = 0
  await context.route('**/api/clipboard-helper/release', async (route) => {
    releases += 1
    const serverURL = mode === 'mismatch' ? 'https://another.example.test' : new URL(route.request().url()).origin
    await route.fulfill({ json: mode === 'missing' ? { available: false, reason: '管理员尚未发布 Mac 助手安装包' } : { available: true, release: {
      protocolVersion: 1, version: currentVersion, fileName: currentName, byteLength: currentBytes.length, sha256: createHash('sha256').update(currentBytes).digest('hex'),
      serverURL, minimumMacOS: '13.0', architectures: ['arm64', 'x86_64'], distribution: 'development',
    } } })
  })
  await context.route('**/api/clipboard-helper/download', async (route) => {
    downloads += 1
    authenticated = route.request().headers()['x-access-token'] === 'fixture-helper-download-token'
    await route.fulfill({ contentType: 'application/zip', headers: { 'content-length': String(currentBytes.length) }, body: mode === 'damaged' ? Buffer.alloc(currentBytes.length) : currentBytes })
  })
  return { bytes, downloads: () => downloads, releases: () => releases, authenticated: () => authenticated, update: (next: Buffer) => { currentBytes = next; currentVersion = '0.2.0'; currentName = 'ShicaiClipboardHelper-updated.zip' } }
}

async function openCollectorPanel(page: import('@playwright/test').Page) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByText('Mac 采集助手（可选）', { exact: true }).click()
  return dialog.getByRole('region', { name: 'Mac 采集助手管理', exact: true })
}

// 仅替换隔离测试页面的原生接口，永不读取开发机或线上用户的剪贴板。
async function holdClipboardReads(page: Page) {
  await page.evaluate(() => {
    const reads: Array<(items: ClipboardItem[]) => void> = []
    class TestClipboard extends EventTarget {
      onclipboardchange = null
      read() { return new Promise<ClipboardItem[]>((resolve) => reads.push(resolve)) }
      async readText(): Promise<string> { throw new DOMException('No text fallback', 'NotAllowedError') }
      get heldReadCount() { return reads.length }
      resolveHeldRead(index: number, text: string) { reads[index]?.([{ types: ['text/plain'], getType: async () => new Blob([text], { type: 'text/plain' }) } as unknown as ClipboardItem]) }
    }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: new TestClipboard() })
  })
}

async function settleHeldRead(page: Page, index: number, text: string) {
  await page.evaluate(({ index, text }) => {
    const clipboard = navigator.clipboard as Clipboard & { resolveHeldRead: (index: number, text: string) => void }
    clipboard.resolveHeldRead(index, text)
  }, { index, text })
}

test('原生读取挂起时主动粘贴仍能接管并保存', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await holdClipboardReads(page)
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeDisabled()
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  const input = dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' })
  await expect(input).toBeEnabled()
  await input.evaluate((element) => {
    const data = new DataTransfer(); data.setData('text/plain', '主动粘贴恢复正文')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeEnabled()
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].entries[0].text).toBe('主动粘贴恢复正文')
  await settleHeldRead(page, 0, '原生迟到内容不能覆盖主动粘贴')
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByText('原生迟到内容不能覆盖主动粘贴', { exact: true })).toHaveCount(0)
})

test('读取超时恢复重试且不接纳迟到的原生结果', async ({ page, context }) => {
  await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await holdClipboardReads(page)
  await page.clock.install()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeDisabled()
  // 越过可配置上限；不真实等待浏览器权限，也不绑定部署者的具体配置。
  await page.clock.fastForward(120001)
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeEnabled()
  await expect(dialog.getByText(/剪贴板.*超时/)).toBeVisible()
  await settleHeldRead(page, 0, '超时后的迟到内容')
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(0)
  await expect(dialog.getByText(/剪贴板.*超时/)).toBeVisible()
})

test('关闭重开隔离旧读取且旧完成不释放新读取状态', async ({ page, context }) => {
  await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await holdClipboardReads(page)
  const bell = page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true })
  await bell.click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeDisabled()
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await bell.click()
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeDisabled()
  await expect.poll(() => page.evaluate(() => (navigator.clipboard as Clipboard & { heldReadCount: number }).heldReadCount)).toBe(2)
  await settleHeldRead(page, 0, '上次窗口的迟到结果')
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeDisabled()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(0)
  await settleHeldRead(page, 1, '新会话复制正文')
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeEnabled()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材标题', exact: true })).toHaveValue('新会话复制正文')
})

test('连续主动粘贴保留每份快照并按粘贴顺序接入', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  const input = dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' })
  await expect(input).toBeEnabled()
  await page.evaluate(() => {
    const original = Blob.prototype.arrayBuffer
    const testWindow = window as unknown as { releaseClipboardImage: () => void }
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'held-first.png') return original.call(this)
      return new Promise<ArrayBuffer>((resolve, reject) => { testWindow.releaseClipboardImage = () => { void original.call(this).then(resolve, reject) } })
    }
  })
  await input.evaluate((element) => {
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII='), (character) => character.charCodeAt(0))
    const data = new DataTransfer(); data.setData('text/plain', '第一条带图片正文'); data.items.add(new File([bytes], 'held-first.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { releaseClipboardImage?: () => void }).releaseClipboardImage)).toBe('function')
  await expect(input).toBeEnabled()
  await input.evaluate((element) => {
    const data = new DataTransfer(); data.setData('text/plain', '第二条纯文字正文')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await page.evaluate(() => (window as unknown as { releaseClipboardImage: () => void }).releaseClipboardImage())
  await expect.poll(() => fixture.state().records.length).toBe(2)
  expect(fixture.state().records.map((record) => record.text)).toEqual(['第二条纯文字正文', '第一条带图片正文'])
  expect(fixture.state().records[1].images).toHaveLength(1)
  await expect(dialog.getByRole('button', { name: /^读取当前剪贴板/ })).toBeEnabled()
})

test('自动复制事件合并最新检查且停用后拒绝在途结果', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await holdClipboardReads(page)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } })
  })
  await dialog.getByText('剪贴板设置', { exact: true }).click()
  const enabled = dialog.getByRole('checkbox', { name: '自动检查新复制内容', exact: true })
  await enabled.check()
  await expect.poll(() => fixture.state().preferences.captureEnabled).toBe(true)
  await page.evaluate(() => { for (let i = 0; i < 3; i += 1) navigator.clipboard.dispatchEvent(new Event('clipboardchange')) })
  await expect.poll(() => page.evaluate(() => (navigator.clipboard as Clipboard & { heldReadCount: number }).heldReadCount)).toBe(1)
  await settleHeldRead(page, 0, '第一轮自动复制正文')
  await expect.poll(() => page.evaluate(() => (navigator.clipboard as Clipboard & { heldReadCount: number }).heldReadCount)).toBe(2)
  await expect.poll(() => fixture.state().records.length).toBe(2)
  await enabled.uncheck()
  await settleHeldRead(page, 1, '停用后的迟到内容')
  await expect.poll(() => fixture.state().preferences.captureEnabled).toBe(false)
  await dialog.getByRole('button', { name: '选择剪贴板内容' }).click()
  await expect(dialog.getByText(/^已记录 2 条/)).toBeVisible()
  await expect(dialog.getByRole('checkbox', { name: '选择 停用后的迟到内容' })).toHaveCount(0)
})

test('无复制事件支持时回到网页自动识别，仅已授权时读取并合并恢复事件', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await context.addInitScript(() => {
    const clipboard = { reads: 0, text: '手动读取的初始正文', permission: 'prompt', visible: true,
      readText() { this.reads += 1; return Promise.resolve(this.text) } }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: () => Promise.resolve({ state: clipboard.permission }) } })
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => clipboard.visible })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => clipboard.visible ? 'visible' : 'hidden' })
  })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByText('剪贴板设置', { exact: true }).click()
  const enabled = dialog.getByRole('checkbox', { name: '自动检查新复制内容', exact: true })
  await enabled.check()
  await expect.poll(() => fixture.state().preferences.captureEnabled).toBe(true)
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => (navigator.clipboard as Clipboard & { reads: number }).reads)).toBe(1)
  await page.evaluate(() => {
    const clipboard = navigator.clipboard as Clipboard & { permission: string; text: string }
    clipboard.permission = 'granted'; clipboard.text = '回到网页后自动识别的内容'
    window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow'))
  })
  await expect.poll(() => fixture.state().records.some((record) => record.text === '回到网页后自动识别的内容')).toBe(true)
  expect(await page.evaluate(() => (navigator.clipboard as Clipboard & { reads: number }).reads)).toBe(2)
  await page.evaluate(() => {
    const clipboard = navigator.clipboard as Clipboard & { visible: boolean; text: string }
    clipboard.visible = false; clipboard.text = '恢复显示后识别的内容'
    window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => (navigator.clipboard as Clipboard & { reads: number }).reads)).toBe(2)
  await page.evaluate(() => {
    (navigator.clipboard as Clipboard & { visible: boolean }).visible = true
    window.dispatchEvent(new Event('pageshow')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus'))
  })
  await expect.poll(() => fixture.state().records.some((record) => record.text === '恢复显示后识别的内容')).toBe(true)
  expect(await page.evaluate(() => (navigator.clipboard as Clipboard & { reads: number }).reads)).toBe(3)
  await page.evaluate(() => {
    (navigator.clipboard as Clipboard & { permission: string }).permission = 'denied'
    window.dispatchEvent(new Event('focus'))
  })
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => (navigator.clipboard as Clipboard & { reads: number }).reads)).toBe(3)
  await enabled.uncheck()
  await page.evaluate(() => {
    (navigator.clipboard as Clipboard & { permission: string }).permission = 'granted'
    window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('pageshow'))
  })
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => (navigator.clipboard as Clipboard & { reads: number }).reads)).toBe(3)
})

test('本机缓存挂起后恢复主动粘贴和导出，未读取的旧缓存不被覆盖', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await context.addInitScript(() => {
    const factory = indexedDB
    const original = factory.open.bind(factory)
    const counter = { opens: 0 }
    ;(window as unknown as { clipboardCacheCounter: typeof counter }).clipboardCacheCounter = counter
    const open = (name: string, version?: number) => {
      if (name !== 'random-token-studio-clipboard') return original(name, version)
      counter.opens += 1
      return {} as IDBOpenDBRequest
    }
    // WebKit 的全局工厂不保证保留实例赋值；绑定真实方法并只替换剪贴板库的 open。
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: new Proxy(factory, { get(target, key) {
      if (key === 'open') return open
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    } }) })
  })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.clock.install()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { clipboardCacheCounter: { opens: number } }).clipboardCacheCounter.opens)).toBe(1)
  await page.clock.fastForward(120001)
  await expect(dialog.getByText(/本机草稿读取失败：.*超时/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: '主动粘贴', exact: true })).toBeEnabled()
  await pasteText(dialog, '缓存挂起后仍保留的新内容')
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await page.clock.fastForward(3000)
  expect(await page.evaluate(() => (window as unknown as { clipboardCacheCounter: { opens: number } }).clipboardCacheCounter.opens)).toBe(1)
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载剪贴板草稿', exact: true }).first().click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { clipboardCacheCounter: { opens: number } }).clipboardCacheCounter.opens)).toBe(2)
  await page.clock.fastForward(120001)
  const download = await downloaded
  const exported = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(exported.state.records.some((record: { text: string }) => record.text === '缓存挂起后仍保留的新内容')).toBe(true)
  expect(fixture.saves).toHaveLength(0)
})

test('剪贴板领域懒加载期间切换身份时丢弃旧读取快照', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  await context.route('**/src/modules/ClipboardWorkspaceFeature.tsx*', async (route) => { await held; await route.fallback() })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await holdClipboardReads(page)
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (navigator.clipboard as Clipboard & { heldReadCount: number }).heldReadCount)).toBe(1)
  await page.evaluate(() => {
    localStorage.setItem('random-token-studio:offline-queue-dataset-generation-v1', '01234567-0123-4123-8123-012345678999')
    window.dispatchEvent(new Event('random-token-studio:offline-queue-scope-changed'))
  })
  release()
  await settleHeldRead(page, 0, '旧身份的迟到剪贴板正文')
  await expect(page.getByRole('dialog', { name: '保存剪贴板内容' })).toHaveCount(0)
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect.poll(() => page.evaluate(() => (navigator.clipboard as Clipboard & { heldReadCount: number }).heldReadCount)).toBe(2)
  await settleHeldRead(page, 1, '新身份的当前内容')
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材标题', exact: true })).toHaveValue('新身份的当前内容')
  expect(fixture.state().records.some((record) => record.text === '旧身份的迟到剪贴板正文')).toBe(false)
})

test('AI 富文本识别保留段落代码表格和复制范围，不展示冗余星号', async ({ page, context }, testInfo) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  const html = '<h1>范围外标题</h1><!--StartFragment--><h2>AI 复制示例</h2><div>第一段</div><div>第二段</div><p><strong>重点A</strong><strong>重点B</strong></p><pre><code class="language-python">first<br>second</code></pre><table><tr><th>序号</th><th>链接</th></tr><tr><td>1</td><td><a href="https://example.test/reference">参考资料</a><br>说明</td></tr><tr><td>2</td><td>第二条</td></tr></table><!--EndFragment--><p>范围外尾部</p>'
  await dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' }).evaluate((element, value) => {
    const data = new DataTransfer(); data.setData('text/html', value)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, html)
  await expect.poll(() => fixture.state().records.length).toBe(2)
  await dialog.getByRole('button', { name: '添加最新一条', exact: true }).click()
  const block = dialog.locator('.clipboard-content-block').last()
  const body = block.getByRole('region', { name: '第 2 条正文，独立滚动', exact: true })
  await expect(body.getByRole('heading', { name: 'AI 复制示例', exact: true })).toBeVisible()
  await expect(body.getByText('第一段', { exact: true })).toBeVisible()
  await expect(body.getByText('第二段', { exact: true })).toBeVisible()
  await expect(body.getByText('重点A重点B', { exact: true })).toBeVisible()
  await expect(body.getByRole('table').getByRole('cell', { name: '1', exact: true })).toBeAttached()
  await expect(body.getByRole('table').getByRole('cell', { name: '2', exact: true })).toBeAttached()
  await expect(body.getByRole('link', { name: '参考资料', exact: true })).toHaveAttribute('href', 'https://example.test/reference')
  await expect(body.locator('td br')).toHaveCount(1)
  expect(await body.locator('pre code').textContent()).toContain('first\nsecond')
  expect(await body.textContent()).not.toContain('****')
  expect(await body.textContent()).not.toContain('范围外')
  await body.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('clipboard-format-recognition.png') })
  await dialog.getByRole('tab', { name: '复制原文', exact: true }).click()
  await expect(block.locator('pre')).toContainText('范围外标题')
})

test('素材库名称筛选保留当前目标和锁定，清空及重开恢复候选', async ({ page, context }, testInfo) => {
  const fixture = await clipboardFixture(context)
  fixture.groups[0].name = '资料分析笔记'
  fixture.groups[1].name = 'AI 学习笔记'
  fixture.groups.push({ ...fixture.groups[0], id: 3, name: '820 工作素材' }, { ...fixture.groups[1], id: 4, name: 'AI 已归档素材', archived: true }, { ...fixture.groups[0], id: 5, name: '长名称素材库'.repeat(12) })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  const search = dialog.getByRole('searchbox', { name: '筛选素材库', exact: true })
  const library = dialog.getByRole('combobox', { name: '保存到素材库', exact: true })
  await expect(library).toHaveValue('1')
  await search.fill('  ai  ')
  await expect(library.locator('option')).toHaveText(['请选择素材库', '资料分析笔记（当前选择）', 'AI 学习笔记'])
  await expect(library).toHaveValue('1')
  await expect(dialog.getByText('匹配 1 个素材库 当前保存位置保持不变。', { exact: true })).toBeVisible()
  await search.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })
  await expect(search).toHaveValue('  ai  ')
  await expect(dialog).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(dialog).toBeVisible()
  await expect(library.locator('option')).toHaveCount(5)
  await expect(library.locator('option[value="4"]')).toHaveCount(0)
  await search.fill('AI')
  await library.selectOption('2')
  await dialog.getByRole('button', { name: '锁定此素材库，下次打开继续使用' }).click()
  await search.fill('不存在的素材库')
  await expect(library).toHaveValue('2')
  await expect(library.locator('option')).toHaveText(['请选择素材库', 'AI 学习笔记（当前选择）'])
  await expect(dialog.getByText(/没有匹配的素材库，请调整或清除筛选。/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: '保存 1 条素材', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: '解除素材库锁定', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '清除搜索', exact: true }).click()
  await expect(search).toHaveValue('')
  await library.selectOption('5')
  expect(await dialog.evaluate((element) => element.scrollWidth > element.clientWidth + 1)).toBe(false)
  await expect(dialog.getByRole('button', { name: '解除素材库锁定', exact: true })).toBeInViewport()
  await search.fill('820')
  await library.selectOption('3')
  await expect.poll(() => fixture.state().preferences.lockedGroupId).toBe(3)
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  await page.getByRole('button', { name: /剪贴板待保存/ }).click()
  await expect(search).toHaveValue('')
  await expect(library).toHaveValue('3')
  await search.fill('ai')
  await library.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('clipboard-library-filter.png') })
  await dialog.getByRole('button', { name: '保存 1 条素材', exact: true }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].groupId).toBe(3)
})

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


test('助手新增期间本机编辑自动合并，原有选择和锁定不变', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await expect.poll(() => fixture.state().session.activeTab).toBe('edit')
  const initial = fixture.state().session.selectedIds[0]
  fixture.appendNative()
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill('用户正在编辑的内容')
  await expect.poll(() => fixture.state().records.length).toBe(2)
  await expect.poll(() => fixture.state().drafts[initial].text).toBe('用户正在编辑的内容')
  expect(fixture.state().session.selectedIds).toEqual([initial])
  await expect(dialog.getByRole('button', { name: '以当前草稿继续', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue('用户正在编辑的内容')
  expect(fixture.state().records.find((record) => record.captureMode === 'native-clipboard')?.text).toContain('**保留加粗**')
})

test('原生 Word 快照按既有富文本渲染并下载完整原始 RTF', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  const bytes = fixture.appendNative()
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.locator('.clipboard-block-preview strong')).toHaveText('保留加粗')
  await expect(dialog.locator('.clipboard-block-preview')).toContainText('x = 2 ** 3')
  await dialog.getByRole('tab', { name: '复制原文' }).click()
  await dialog.getByText('下载原始格式（1 项）', { exact: true }).click()
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: /text\/rtf · 原件/ }).click()
  const download = await downloaded
  expect(download.suggestedFilename()).toBe('clipboard-1-original.rtf')
  expect(await readFile((await download.path())!)).toEqual(bytes)
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].entries[0].text).toContain('**保留加粗**')
})

test('接近历史容量的原生记录预览和保存不复制未编辑正文草稿', async ({ page, context }) => {
  const fixture = await clipboardFixture(context, false, 65536)
  for (const index of [1, 2]) fixture.appendNativeText(`# 大段 ${index}\n\n\`\`\`text\n${String(index).repeat(8500)}\n\`\`\``, index)
  expect(Buffer.byteLength(JSON.stringify(fixture.state()))).toBeLessThan(65536)
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '选择剪贴板内容' }).click()
  await dialog.getByRole('checkbox', { name: '选择 大段 1', exact: true }).check()
  await dialog.getByRole('button', { name: '使用所选 2 条' }).click()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(2)
  await dialog.getByRole('button', { name: '保存 2 条素材', exact: true }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  await expect.poll(() => fixture.state().records.every((record) => record.status === 'saved')).toBe(true)
  expect(fixture.saves[0].entries.map((entry) => entry.text)).toHaveLength(2)
  expect(fixture.state().drafts).toEqual({})
  expect(Buffer.byteLength(JSON.stringify(fixture.state()))).toBeLessThan(65536)
})

test('HTML 原生内容超限后清理历史并重新打开会重试整理', async ({ page, context }) => {
  const fixture = await clipboardFixture(context, false, 65536)
  fixture.appendNativeText(`# 大段 1\n\n\`\`\`text\n${'f'.repeat(5000)}\n\`\`\``, 1)
  fixture.appendNativeText('', 2, `<h2>恢复后的标题</h2><p>${'h'.repeat(12000)}</p>`)
  expect(Buffer.byteLength(JSON.stringify(fixture.state()))).toBeLessThan(65536)
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByText(/整理后的格式超过历史容量/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: '保存 1 条素材', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '选择剪贴板内容' }).click()
  await dialog.getByRole('button', { name: '删除“大段 1”的记录及草稿', exact: true }).click()
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await dialog.getByRole('button', { name: '使用所选 1 条', exact: true }).click()
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  await page.getByRole('button', { name: '剪贴板待保存 1 条', exact: true }).click()
  await expect(dialog.locator('.clipboard-block-preview h2')).toHaveText('恢复后的标题')
  await dialog.getByRole('button', { name: '保存 1 条素材', exact: true }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  expect(fixture.saves[0].entries[0].text).toContain('h'.repeat(12000))
})

test('助手配对和撤销保留网页自动检查、读取与主动粘贴', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByText('剪贴板设置', { exact: true }).click()
  const checkbox = dialog.getByRole('checkbox', { name: '自动检查新复制内容', exact: true })
  await checkbox.check()
  await expect.poll(() => fixture.state().preferences.captureEnabled).toBe(true)
  await dialog.getByText('Mac 采集助手（可选）', { exact: true }).click()
  await expect(dialog.getByRole('button', { name: '撤销 测试 Mac', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '生成助手配对码', exact: true }).click()
  await expect(dialog.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载配对文件', exact: true }).click()
  const download = await downloaded
  const packageValue = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(packageValue.serverURL).toMatch(/^http:\/\/127\.0\.0\.1:/)
  expect(packageValue.pairingCode).toBe('ABCD-1234-5678')
  await dialog.getByRole('button', { name: '撤销 测试 Mac', exact: true }).click()
  await dialog.getByRole('button', { name: '确认撤销设备', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '撤销 测试 Mac', exact: true })).toHaveCount(0)
  await expect(checkbox).toBeChecked()
  await expect(dialog.getByRole('button', { name: '读取当前剪贴板', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: '主动粘贴', exact: true })).toBeEnabled()
})

test('本机存储不可用提供重试与草稿下载，网页操作仍可继续', async ({ page, context }) => {
  await clipboardFixture(context)
  await context.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined }) })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: '重试同步与本机存储', exact: true })).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载剪贴板草稿', exact: true }).first().click()
  const download = await downloaded
  const exported = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(exported.state.records[0].text).toContain('保留加粗')
  await dialog.getByRole('button', { name: '保存 1 条素材' }).click()
  await expect(dialog.getByText(/保存结果已确认/)).toBeVisible()
})

test('助手追加通过剪贴板 SSE 更新历史，无需等定时轮询', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  let sendEvent: (() => Promise<void>) | undefined
  let firstStream = true
  await context.route('**/api/events*', (route) => {
    // 首屏数据会确定数据库作用域；先结束初始流，后续流再承载该数据集的助手事件。
    if (firstStream) { firstStream = false; return route.fulfill({ contentType: 'text/event-stream', body: ': initial stream\n\n' }) }
    return new Promise<void>((resolve) => {
    sendEvent = async () => {
      await route.fulfill({ contentType: 'text/event-stream', body: 'event: invalidate\ndata: ' + JSON.stringify({ type: 'invalidate', command: 'append_clipboard_captures', eventId: 100, resources: [{ name: 'clipboard', version: 100 }] }) + '\n\n' })
      resolve()
    }
    })
  })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect.poll(() => fixture.state().records.length).toBe(1)
  await expect.poll(() => Boolean(sendEvent)).toBe(true)
  fixture.appendNative()
  await sendEvent!()
  await dialog.getByRole('button', { name: '选择剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: '选择 原生标题', exact: true })).toBeVisible({ timeout: 5000 })
  await expect(dialog.getByRole('button', { name: '以当前草稿继续', exact: true })).toHaveCount(0)
})

test('损坏缓存保留原数据直到下载并主动恢复写入', async ({ page, context }) => {
  await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await expect(dialog.getByText(/已同步到当前工作区/)).toBeVisible()
  await page.waitForTimeout(1100)
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('random-token-studio-clipboard', 1)
    request.onsuccess = () => {
      const transaction = request.result.transaction('states', 'readwrite')
      const store = transaction.objectStore('states')
      const keys = store.getAllKeys()
      keys.onsuccess = () => {
        const current = store.get(keys.result[0])
        current.onsuccess = () => store.put({ ...current.result, state: { broken: '需要保留的原始缓存' } }, keys.result[0])
      }
      transaction.oncomplete = () => { request.result.close(); resolve() }
      transaction.onabort = () => reject(transaction.error)
    }
    request.onerror = () => reject(request.error)
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByText(/本机剪贴板草稿格式损坏/)).toBeVisible()
  await page.waitForTimeout(1300)
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载剪贴板草稿', exact: true }).first().click()
  const download = await downloaded
  const exported = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(exported.rawCacheRecovery.state.broken).toBe('需要保留的原始缓存')
  await expect(dialog.getByText(/确认文件已保存后/)).toBeVisible()
  await dialog.getByRole('button', { name: '重试同步与本机存储', exact: true }).click()
  await expect(dialog.getByText(/本机剪贴板草稿格式损坏/)).toHaveCount(0)
})

test('极大历史设置和长标签不污染缓存，断网刷新仍恢复编辑稿', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  const edited = '超出设置范围也必须保留的编辑稿'
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill(edited)
  await dialog.getByText('剪贴板设置', { exact: true }).click()
  await dialog.getByRole('spinbutton', { name: '历史保留条数', exact: true }).fill('1e308')
  await dialog.getByRole('spinbutton', { name: '历史保留天数', exact: true }).fill('99999')
  await dialog.getByRole('spinbutton', { name: '历史容量（MB）', exact: true }).fill('1e308')
  await expect(dialog.getByRole('spinbutton', { name: '历史容量（MB）', exact: true })).toHaveValue('24')
  await dialog.getByRole('textbox', { name: '统一添加标签', exact: true }).fill(['a'.repeat(150), ...Array.from({ length: 90 }, (_, index) => `标签${index}`)].join(','))
  await expect.poll(() => fixture.state().session.commonTags.length).toBe(80)
  expect(fixture.state().session.commonTags[0]).toBe('a'.repeat(32))
  expect(fixture.state().preferences).toMatchObject({ maxRecords: 1000, retentionDays: 3650, maxBytes: 24 * 1024 * 1024 })
  await expect(dialog.getByText(/已同步到当前工作区/)).toBeVisible()
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  fixture.setRecordsAvailable(false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue(edited)
  await expect(dialog.getByText(/本机剪贴板草稿格式损坏/)).toHaveCount(0)
})

test('畸形同步成功响应不覆盖编辑稿或污染本机缓存', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('tab', { name: '编辑正文' }).click()
  await expect.poll(() => fixture.state().session.activeTab).toBe('edit')
  fixture.malformNextClipboardSave()
  const edited = '服务端返回畸形JSON时仍必须保留的正文'
  await dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true }).fill(edited)
  await expect.poll(fixture.malformedClipboardResponseCount).toBe(1)
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue(edited)
  expect(errors).toEqual([])
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  fixture.setRecordsAvailable(false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: '第 1 条素材正文', exact: true })).toHaveValue(edited)
  await expect(dialog.getByText(/本机剪贴板草稿格式损坏/)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('工作区历史已满保留本机内容，清理后可继续同步和保存', async ({ page, context }) => {
  const fixture = await clipboardFixture(context, false, 65536)
  await denyClipboard(context)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.getByRole('button', { name: '主动粘贴', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '主动粘贴', exact: true }).click()
  for (const index of [1, 2, 3]) {
    await dialog.getByRole('textbox', { name: '主动粘贴剪贴板内容' }).evaluate((element, value) => {
      const data = new DataTransfer(); data.setData('text/plain', value)
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, `# 低容量复制 ${index}\n\n\`\`\`text\n${String(index).repeat(5000)}\n\`\`\``)
    await expect(dialog.getByText(/已收录当前内容/)).toBeVisible()
    await dialog.getByRole('button', { name: '选择剪贴板内容', exact: true }).click()
    await expect(dialog.getByRole('checkbox', { name: `选择 低容量复制 ${index}`, exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: `使用所选 1 条`, exact: true }).click()
  }
  await expect(dialog.getByText(/剪贴板历史容量已达上限/)).toBeVisible()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('button', { name: '选择剪贴板内容', exact: true }).click()
  await dialog.getByRole('button', { name: '删除“低容量复制 3”的记录及草稿', exact: true }).click()
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await dialog.getByRole('checkbox', { name: '选择 低容量复制 2', exact: true }).check()
  await dialog.getByRole('button', { name: '使用所选 2 条', exact: true }).click()
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(2)
  await dialog.getByRole('button', { name: '保存 2 条素材', exact: true }).click()
  await expect.poll(() => fixture.saves.length).toBe(1)
  await expect.poll(() => fixture.state().records.every((record) => record.status === 'saved')).toBe(true)
  expect(fixture.saves[0].entries.every((entry) => entry.text.includes('```text'))).toBe(true)
})

test('目标素材库全部已有相同内容，重新打开仍默认最近确认的素材库', async ({ page, context }) => {
  const fixture = await clipboardFixture(context)
  fixture.setDuplicateOutcomes(true)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
  await expect(dialog.locator('.clipboard-content-block')).toHaveCount(1)
  await dialog.getByRole('combobox', { name: '保存到素材库', exact: true }).selectOption('2')
  await dialog.getByRole('button', { name: '保存 1 条素材', exact: true }).click()
  await expect.poll(() => fixture.state().records[0]?.status).toBe('duplicate')
  await expect.poll(() => fixture.state().preferences.recentGroupId).toBe(2)
  expect(fixture.state().preferences.lockedGroupId).toBeNull()
  await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
  await page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true }).click()
  await expect(dialog.getByRole('combobox', { name: '保存到素材库', exact: true })).toHaveValue('2')
})

test('网页下载已配置助手并保留配对入口，文件完整校验且携带现有访问身份', async ({ page, context }) => {
  await clipboardFixture(context)
  const fixture = await helperReleaseFixture(context)
  await context.addInitScript(() => { window.__RTS_ACCESS_TOKEN__ = 'fixture-helper-download-token' })
  const panel = await openCollectorPanel(page)
  await expect(panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeEnabled()
  await expect(panel.getByText(/已预填当前服务器地址/)).toBeVisible()
  await expect(panel.getByText(/尚未完成 Apple 公证/)).toBeVisible()
  const pending = page.waitForEvent('download')
  await panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true }).click()
  const downloaded = await pending
  expect(downloaded.suggestedFilename()).toBe('ShicaiClipboardHelper-configured.zip')
  expect(await readFile((await downloaded.path())!)).toEqual(fixture.bytes)
  expect(fixture.authenticated()).toBe(true)
  expect(fixture.downloads()).toBe(1)
  await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
  await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: '下载配对文件', exact: true })).toBeEnabled()
})

test('助手包校验失败时不保存文件，已生成的配对信息仍可使用', async ({ page, context }) => {
  await clipboardFixture(context)
  await helperReleaseFixture(context, 'damaged')
  const panel = await openCollectorPanel(page)
  await expect(panel.getByRole('button', { name: '生成助手配对码', exact: true })).toBeEnabled()
  await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
  await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  const files: string[] = []
  page.on('download', (download) => files.push(download.suggestedFilename()))
  await panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true }).click()
  await expect(panel.getByRole('alert')).toContainText('完整性校验失败')
  expect(files).toEqual([])
  await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: '下载配对文件', exact: true })).toBeEnabled()
  await expect(panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeEnabled()
})

for (const mode of ['missing', 'mismatch'] as const) test(`助手${mode === 'missing' ? '尚未发布' : '服务器不匹配'}时禁止下载安装包但保留配对功能`, async ({ page, context }) => {
  await clipboardFixture(context)
  const fixture = await helperReleaseFixture(context, mode)
  const panel = await openCollectorPanel(page)
  await expect(panel.getByRole('button', { name: '生成助手配对码', exact: true })).toBeEnabled()
  await expect(panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeDisabled()
  await expect(panel.getByText(mode === 'missing' ? /管理员尚未发布/ : /服务器与当前工作区不一致/)).toBeVisible()
  await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
  await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  expect(fixture.downloads()).toBe(0)
})

for (const stalled of ['devices', 'release'] as const) test(`助手${stalled === 'devices' ? '设备' : '发布'}读取停滞不会阻塞另一入口或生成配对`, async ({ page, context }) => {
  await clipboardFixture(context)
  await helperReleaseFixture(context)
  let release!: () => void
  const hold = new Promise<void>((resolve) => { release = resolve })
  await context.route(stalled === 'devices' ? '**/api/list_clipboard_collector_devices' : '**/api/clipboard-helper/release', async (route) => { await hold; await route.fallback() })
  try {
    const panel = await openCollectorPanel(page)
    if (stalled === 'devices') await expect(panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeEnabled({ timeout: 2000 })
    else await expect(panel.getByText('测试 Mac', { exact: true })).toBeVisible({ timeout: 2000 })
    await expect(panel.getByRole('button', { name: '生成助手配对码', exact: true })).toBeEnabled({ timeout: 2000 })
    await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
    await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  } finally { release() }
})

test('助手下载前重新确认新发布文件，主动刷新发布状态不清空配对信息', async ({ page, context }) => {
  await clipboardFixture(context)
  const fixture = await helperReleaseFixture(context)
  const panel = await openCollectorPanel(page)
  await expect(panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeEnabled()
  await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
  await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  const next = Buffer.from('PK\u0003\u0004new-release-with-another-length')
  fixture.update(next)
  const pending = page.waitForEvent('download')
  await panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true }).click()
  const file = await pending
  expect(await readFile((await file.path())!)).toEqual(next)
  expect(file.suggestedFilename()).toBe('ShicaiClipboardHelper-updated.zip')
  await expect(panel.getByText(/版本 0.2.0/)).toBeVisible()
  expect(fixture.releases()).toBeGreaterThanOrEqual(2)
  await panel.getByRole('button', { name: '刷新安装包', exact: true }).click()
  await expect(panel.getByRole('button', { name: '刷新安装包', exact: true })).toBeEnabled()
  await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
})

test('助手下载支持取消并重试，重复点击只发起一次且不阻塞配对', async ({ page, context }) => {
  await clipboardFixture(context)
  await helperReleaseFixture(context)
  let release!: () => void
  const hold = new Promise<void>((resolve) => { release = resolve })
  let requests = 0
  await context.route('**/api/clipboard-helper/download', async (route) => {
    requests += 1
    if (requests === 1) { await hold; await route.abort().catch(() => undefined) }
    else await route.fallback()
  })
  try {
    const panel = await openCollectorPanel(page)
    const button = panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })
    await expect(button).toBeEnabled()
    const files: string[] = []
    page.on('download', (file) => files.push(file.suggestedFilename()))
    await button.evaluate((element) => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click() })
    await expect.poll(() => requests).toBe(1)
    await expect(panel.getByRole('button', { name: '生成助手配对码', exact: true })).toBeEnabled()
    await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
    await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
    await panel.getByRole('button', { name: '取消下载', exact: true }).click()
    await expect(button).toBeEnabled()
    await expect(panel.getByRole('alert')).toContainText('已取消助手下载')
    expect(files).toEqual([])
    const pending = page.waitForEvent('download')
    await button.click()
    await pending
    expect(requests).toBe(2)
    await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
  } finally { release() }
})

for (const exit of ['close', 'identity'] as const) test(`助手下载${exit === 'close' ? '关闭再打开' : '切换身份'}时取消旧请求且不会误保存`, async ({ page, context }) => {
  await clipboardFixture(context)
  const fixture = await helperReleaseFixture(context)
  let release!: () => void
  const hold = new Promise<void>((resolve) => { release = resolve })
  let requests = 0
  await context.route('**/api/clipboard-helper/download', async (route) => {
    requests += 1
    if (requests === 1) { await hold; await route.fulfill({ body: fixture.bytes, contentType: 'application/zip' }).catch(() => undefined) }
    else await route.fallback()
  })
  try {
    const panel = await openCollectorPanel(page)
    const dialog = page.getByRole('dialog', { name: '保存剪贴板内容' })
    await expect(panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeEnabled()
    await panel.getByRole('button', { name: '生成助手配对码', exact: true }).click()
    await expect(panel.getByText('ABCD-1234-5678', { exact: true })).toBeVisible()
    const files: string[] = []
    page.on('download', (file) => files.push(file.suggestedFilename()))
    await panel.getByRole('button', { name: '下载已配置 Mac 助手', exact: true }).click()
    await expect.poll(() => requests).toBe(1)
    if (exit === 'identity') await page.evaluate(async () => { const modulePath = '/src/backend.ts'; const backend = await import(modulePath); backend.saveAccessToken('fixture-next-identity') })
    else await dialog.getByText('Mac 采集助手（可选）', { exact: true }).click()
    await expect(panel).not.toBeVisible()
    if (exit === 'identity') {
      await expect(dialog).not.toBeVisible()
      await page.getByRole('button', { name: /读取并保存剪贴板内容|剪贴板待保存 \d+ 条/ }).click()
    }
    await dialog.getByText('Mac 采集助手（可选）', { exact: true }).click()
    const reopened = dialog.getByRole('region', { name: 'Mac 采集助手管理', exact: true })
    await expect(reopened.getByRole('button', { name: '下载已配置 Mac 助手', exact: true })).toBeEnabled()
    await expect(reopened.getByText('ABCD-1234-5678', { exact: true })).not.toBeVisible()
    release()
    await expect(reopened.getByRole('button', { name: '取消下载', exact: true })).not.toBeVisible()
    expect(files).toEqual([])
    const pending = page.waitForEvent('download')
    await reopened.getByRole('button', { name: '下载已配置 Mac 助手', exact: true }).click()
    await pending
    expect(requests).toBe(2)
  } finally { release() }
})