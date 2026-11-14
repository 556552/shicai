import type { BrowserContext } from '@playwright/test'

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

// 机制库与反馈中心 E2E 共用同一套可变反馈事件桩，避免用例彼此依赖真实后端状态。
export async function mockFeedbackApp(context: BrowserContext, options: { workflowFirstRun?: boolean; data?: Record<string, unknown> } = {}) {
  const data = { ...appData(), ...options.data }
  let events: Array<Record<string, unknown>> = []
  let cursor = 0
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown> | null
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'list_import_sessions') body = []
    // 应用壳常驻读取计时器与计数器，返回完整空闲状态，避免无效响应触发后台重试。
    if (command === 'load_timer_state') body = { activeSession: null, recentRecords: [], preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false }, serverNowMs: Date.now() }
    if (command === 'load_action_counter') body = { actionWords: ['继续'], animationEnabled: true, clickCount: 0, configRevision: 1, counterEpoch: 1, createdAtMs: 1, effectPreset: 'float', hapticEnabled: false, lastClickedAtMs: null, name: '点击计数', note: '', scopeKey: 'topbar', scopeType: 'global', updatedAtMs: 1 }
    if (command === 'list_background_assets') body = { hasMore: false, items: [], limit: 80, offset: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 }, total: 0 }
    if (command === 'load_workflow_launcher_state') body = { completedAt: null, dismissedAt: null, eligibleForFirstRun: Boolean(options.workflowFirstRun), instances: [], mode: options.workflowFirstRun ? 'first-run' : 'off', onboardingVersion: 0 }
    if (command === 'dismiss_workflow_launcher') body = { message: 'workflow launcher dismissed' }
    if (command === 'load_search_index_status') body = {
      counts: { chunks: 0, documents: 0, embeddings: 0 },
      documentVersion: 'feedback-e2e-v1',
      embedding: { allowDownload: false, dimensions: 0, model: '', provider: 'disabled' },
      enabled: false,
      generation: 0,
      indexHistory: false,
      lastError: null,
      lastSuccessAt: null,
      maximumExactVectors: 0,
      modelKey: '',
      pendingCount: 0,
      rerank: { model: '', provider: 'disabled' },
      status: 'disabled',
      updatedAt: null,
    }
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
