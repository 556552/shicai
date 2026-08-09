import { expect, test, type BrowserContext } from '@playwright/test'

const FIXTURE_DATE = '2026-08-09 10:00:00'
const feedbackSettings = {
  adaptiveInterventionsEnabled: true,
  allowExperimentalInterventions: false,
  captureSystemNotices: true,
  coachEnabled: true,
  coachingMode: 'balanced',
  enabled: true,
  fadeOutEnabled: true,
  promptAfterGeneration: true,
  quietHoursEnd: 8,
  quietHoursStart: 22,
  researchDesign: 'off',
  retentionDays: 0,
  researchModeEnabled: false,
  sensitiveMode: false,
  trainingReminders: false,
}

function appData() {
  const item = {
    assetCount: 0,
    contentHash: 'feedback-e2e-item',
    createdAt: FIXTURE_DATE,
    enabled: true,
    groupId: 1,
    id: 1,
    itemType: 'text',
    tags: [],
    title: null,
    updatedAt: FIXTURE_DATE,
    value: '反馈端到端测试素材',
    weight: 1,
  }
  return {
    activeGroupId: 1,
    categories: [{ createdAt: FIXTURE_DATE, groupCount: 1, id: 1, itemCount: 1, name: '反馈测试', parentId: null, sortOrder: 0, updatedAt: FIXTURE_DATE }],
    dbConfig: { database: 'fixture', driver: 'sqlite', host: '', password: '', path: '/tmp/feedback-e2e.sqlite3', port: 0, user: '' },
    groups: [{ categoryId: 1, createdAt: FIXTURE_DATE, displayConfig: null, enabledCount: 1, id: 1, itemCount: 1, name: '反馈测试素材库', sortOrder: 0, updatedAt: FIXTURE_DATE }],
    history: [],
    historyPage: { hasMore: false, limit: 100, offset: 0, total: 0 },
    items: [item],
    materialPage: { hasMore: false, limit: 120, offset: 0, total: 1 },
    memory: {
      dayCounts: [], dueReviews: [], upcomingReviews: [],
      summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 0, totalReviews: 0 },
    },
    presets: [],
    quoteGroups: [{ createdAt: FIXTURE_DATE, id: 1, itemCount: 0, name: '默认语录库', updatedAt: FIXTURE_DATE }],
    quoteItems: [],
    settings: { autoDeduplicate: true, defaultAllowRepeat: true, defaultGroupId: 1, defaultOutputFormat: 'lines', includeIndex: true, language: 'zh-CN', memoryAutoAddHistory: false, memoryDesiredRetention: 0.9, memoryEnabled: true, memoryMaxDailyReviews: 50, memoryNotifyTime: '19:00', resultDensity: 'standard', resultDisplayMode: 'auto', theme: 'light' },
    status: { message: 'feedback fixture', ok: true },
    tagStats: [],
  }
}

async function mockFeedbackApp(context: BrowserContext) {
  const data = appData()
  let events: Array<Record<string, unknown>> = []
  let cursor = 0
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown> | null
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'list_import_sessions') body = []
    if (command === 'list_background_assets') body = { hasMore: false, items: [], limit: 80, offset: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 }, total: 0 }
    if (command === 'load_feedback_state') body = { clearedAt: null, cursor, events, hasMore: false, reset: false, settings: feedbackSettings, settingsConfigured: true, version: 1 }
    if (command === 'append_feedback_events') {
      const incoming = Array.isArray(payload?.events) ? payload.events as Array<Record<string, unknown>> : []
      const ids = new Set(events.map((event) => event.id))
      const unique = incoming.filter((event) => !ids.has(event.id))
      events = [...events, ...unique]
      cursor += unique.length
      body = { savedCount: unique.length }
    }
    if (command === 'save_feedback_settings') body = { settings: payload?.settings ?? feedbackSettings }
    if (command === 'clear_feedback_events') {
      events = []
      cursor += 1
      body = { clearedAt: new Date().toISOString(), deletedCount: 1 }
    }
    if (command === 'import_feedback_archive') {
      const archive = payload?.archive as { events?: Array<Record<string, unknown>> } | undefined
      const incoming = archive?.events ?? []
      const existingIds = new Set(events.map((event) => event.id))
      const unique = incoming.filter((event) => !existingIds.has(event.id))
      events = payload?.mode === 'replace' ? [...incoming] : [...events, ...unique]
      cursor += unique.length || 1
      body = {
        importedCount: payload?.mode === 'replace' ? incoming.length : unique.length,
        skippedCount: incoming.length - unique.length,
        state: { clearedAt: null, cursor, events, hasMore: false, reset: false, settings: feedbackSettings, settingsConfigured: true, version: 1 },
      }
    }
    await route.fulfill({ body: JSON.stringify(body), contentType: 'application/json' })
  })
}

test('feedback archive choices, UTF-8 password and cross-tab clearing work without browser confirms', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练' })
  await expect(feedback).toBeVisible({ timeout: 15_000 })
  await feedback.getByRole('button', { name: '卡住', exact: true }).click()
  await expect(feedback.getByText('卡住已保存，可稍后补充')).toBeVisible()

  const secondPage = await context.newPage()
  await secondPage.goto('/?feedback=1')
  const secondFeedback = secondPage.getByRole('dialog', { name: '反馈训练' })
  await secondFeedback.getByRole('radio', { name: '历史', exact: true }).click()
  await expect(secondFeedback.getByRole('region', { name: '反馈训练历史记录' })).toBeVisible()

  await feedback.getByRole('radio', { name: '更多', exact: true }).click()
  await feedback.getByRole('button', { name: /设置.*隐私、提醒和数据管理/ }).click()
  const archiveDetails = feedback.locator('details.feedback-data-management')
  await expect(archiveDetails.getByRole('button', { name: '导出反馈' })).not.toBeVisible()
  await archiveDetails.getByText('数据管理（高级）', { exact: true }).click()
  const password = archiveDetails.getByLabel('反馈归档密码')
  await password.fill('🔐🔐')
  await expect(archiveDetails.getByRole('button', { name: '导出反馈' })).toBeEnabled()
  await password.fill('密码')
  await expect(archiveDetails.getByRole('alert')).toContainText('当前为 6 字节')
  await password.fill('')

  const importedEvent = {
    context: 'learning',
    createdAt: new Date().toISOString(),
    id: 'feedback-e2e-imported',
    label: '反馈训练 · 捕捉信号',
    loopId: 'feedback-e2e-imported-loop',
    meta: { goal: '导入记录', schemaVersion: 2, training: true, trainingStage: 'signal' },
    note: '导入记录',
    phase: 'intent',
    source: 'explicit',
    value: 'captured',
  }
  await archiveDetails.locator('input[type="file"]').setInputFiles({
    buffer: Buffer.from(JSON.stringify({ events: [importedEvent], version: 2 })),
    mimeType: 'application/json',
    name: 'feedback.json',
  })
  const importChoice = page.getByRole('dialog', { name: '选择反馈归档导入方式' })
  await expect(importChoice).toBeVisible()
  await importChoice.getByRole('button', { name: '安全合并' }).click()
  await expect(feedback.getByText(/归档合并完成：新增 1 条，当前 2 条有效记录/)).toBeVisible()

  await archiveDetails.getByRole('button', { name: '清空反馈' }).click()
  const confirmation = page.getByRole('dialog', { name: '反馈数据管理' })
  await expect(confirmation).toContainText('跨标签页和设备清除反馈事件')
  await confirmation.getByRole('button', { name: '确认清空反馈' }).click()
  await expect(secondFeedback.getByText('还没有反馈训练历史')).toBeVisible()
})
