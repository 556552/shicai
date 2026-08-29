import type { Page } from '@playwright/test'

const EMPTY_FEEDBACK_STATE = {
  clearedAt: null,
  cursor: 0,
  events: [],
  hasMore: false,
  reset: false,
  settings: {},
  settingsConfigured: false,
  version: 1,
}

const EMPTY_ANALYTICS_REPORT = {
  generatedAt: '2026-06-25T00:00:00.000Z',
  rangeDays: 90,
  materialGrowth: [],
  importSuccess: {
    totals: {
      status: null,
      sessions: 0,
      totalCount: 0,
      savedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      attemptedCount: 0,
      successRate: 0,
    },
    byStatus: [],
    trend: [],
  },
  randomHits: [],
  tagUsage: [],
  memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } },
  quoteClicks: [],
  historyFrequency: { trend: [], byHour: [], byGroup: [] },
  libraryPerformance: [],
}

const EMPTY_LIST_COMMANDS = new Set([
  'list_import_sessions',
  'list_auto_tag_rules',
  'list_smart_views',
  'load_config_templates',
  'load_operation_journal',
  'load_recycle_bin',
])

/**
 * Keeps isolated UI fixtures away from the real E2E database. Register this first;
 * Playwright gives the command-specific routes installed afterwards precedence.
 */
export async function installMockApiFallback(page: Page) {
  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const body = command === 'load_feedback_state'
      ? EMPTY_FEEDBACK_STATE
      : command === 'load_analytics_report'
        ? EMPTY_ANALYTICS_REPORT
      : command === 'load_tag_center'
        ? { tags: [], total: 0, summary: { materialCount: 0, quoteCount: 0 } }
        : command && EMPTY_LIST_COMMANDS.has(command)
          ? []
          : { ok: true }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.route('**/api/events', (route) => route.fulfill({
    contentType: 'text/event-stream',
    body: ': mock event stream\n\n',
  }))
}
