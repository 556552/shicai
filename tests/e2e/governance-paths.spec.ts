import { mockFeedbackApp } from './feedback-fixture'
import { expect, test, type Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { SqliteConnection } from '../../server/db/sqlite.mjs'
import { runSchemaMigrations } from '../../server/db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from '../../server/runtime/schema.mjs'
import { loadRecycleBin, restoreRecycleEntry } from '../../server/runtime/recycle-bin.mjs'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'

const FIXTURE_DATE = '2026-06-25 00:00:00'

function baseAppData() {
  const items = [
    material(1, '既有素材'),
    material(2, '移动端关键路径素材'),
  ]

  return {
    dbConfig: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'test' },
    status: { ok: true, message: 'fixture' },
    settings: {
      defaultGroupId: 1,
      defaultAllowRepeat: true,
      defaultOutputFormat: 'lines',
      autoDeduplicate: true,
      includeIndex: true,
      resultDisplayMode: 'auto',
      resultDensity: 'standard',
      theme: 'system',
      language: 'zh-CN',
      memoryEnabled: true,
      memoryAutoAddHistory: false,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    groups: [{
      id: 1,
      name: '治理样例库',
      displayConfig: {
        version: 2,
        presetId: 'general',
        defaultMode: 'auto',
        preferReaderForLongText: true,
        forceRawWhenLowConfidence: false,
        actionWords: [],
        resultWords: [],
        fieldLabels: [],
        fieldMappings: [],
        templates: {},
        reader: { fontScale: 'standard', lineHeight: 'standard', highlightKeywords: [] },
        featureFlags: { diagnostics: false, visualScoring: false, worker: false, safeRenderer: true },
      },
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
      itemCount: items.length,
      enabledCount: items.length,
    }],
    activeGroupId: 1,
    items,
    materialPage: { total: items.length, limit: 120, offset: 0, hasMore: false },
    history: [],
    historyPage: { total: 0, limit: 100, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE, itemCount: 0 }],
    quoteItems: [],
    tagStats: [],
    memory: {
      summary: {
        totalPlans: 0,
        totalReviews: 0,
        reviewedCount: 0,
        pendingCount: 0,
        dueCount: 0,
        overdueCount: 0,
        todayDueCount: 0,
        leechCount: 0,
        recallRate: 0,
        completionRate: 0,
        shouldNotify: false,
        notificationDate: '',
        notificationText: '',
      },
      dueReviews: [],
      upcomingReviews: [],
      dayCounts: [],
    },
  }
}

async function mockApp(page: Page, options: { failFirstImport?: boolean } = {}) {
  let data = baseAppData()
  let addItemsAttempts = 0
  // 公共后台接口也走隔离桩，避免真实服务 401 把已登录的测试工作区踢回验证页。
  await mockFeedbackApp(page.context(), { data })

  // 回收站验证已有工作区，不让隔离后端的首次引导异步遮挡治理操作。
  await page.route('**/api/load_workflow_launcher_state', (route) => route.fulfill({
    json: { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 },
  }))
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 治理页面仍会加载公共后台配置；开发服务验收必须隔离这些请求，避免真实连接失败提示遮挡分页。
  for (const command of ['list_smart_views', 'load_config_templates']) {
    await page.route(`**/api/${command}`, (route) => route.fulfill({ json: [] }))
  }
  await page.route('**/api/load_automation_state', (route) =>
    route.fulfill({ json: { initialized: true, version: 1, tasks: {} } }),
  )
  await page.route('**/api/load_open_capabilities', (route) =>
    route.fulfill({ json: { settings: { webhook: { enabled: false, url: '', secret: '', events: [] } } } }),
  )
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/save_app_settings', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 中文注释：浏览器恢复先读取服务端文件预算，再打开系统文件选择器。
  await page.route('**/api/load_library_file_capabilities', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ maxZipRestoreBytes: 160 * 1024 * 1024, maxJsonRestoreBytes: 24 * 1024 * 1024 }),
    }),
  )
  await page.route('**/api/import_text_file', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        fileName: 'backup.json',
        content: JSON.stringify({ version: 4, exportedAt: FIXTURE_DATE }),
      }),
    }),
  )
  await page.route('**/api/load_material_page', (route) => {
    const body = route.request().postDataJSON() as { groupId?: number; limit?: number; offset?: number }
    const groupId = Number(body.groupId ?? data.activeGroupId)
    const offset = Math.max(0, Number(body.offset ?? 0))
    const limit = Math.max(1, Number(body.limit ?? data.items.length))
    const items = data.items.filter((item) => item.groupId === groupId)
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: items.slice(offset, offset + limit),
        total: items.length,
        limit,
        offset,
        hasMore: offset + limit < items.length,
      }),
    })
  })
  await page.route('**/api/load_items_for_groups', (route) => {
    const body = route.request().postDataJSON() as { groupIds?: number[] }
    const groupIds = new Set(body.groupIds ?? [data.activeGroupId].filter((id): id is number => id !== null))
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(data.items.filter((item) => groupIds.has(item.groupId))),
    })
  })
  await page.route('**/api/load_history_page', (route) => {
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: data.history, total: data.history.length, limit: 100, offset: 0, hasMore: false }),
    })
  })
  await page.route('**/api/generate_random_selection', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'fallback to client' }) }),
  )
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  await page.route('**/api/add_items', (route) => {
    addItemsAttempts += 1
    if (options.failFirstImport && addItemsAttempts === 1) {
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: '导入写入失败' }) })
      return
    }

    const body = route.request().postDataJSON() as { rawText?: string }
    const values = `${body.rawText ?? ''}`.split(/\r\n|\r|\n/).map((value) => value.trim()).filter(Boolean)
    const inserted = values.map((value, index) => material(100 + index, value))
    data = {
      ...data,
      items: [...inserted, ...data.items],
      groups: data.groups.map((group) => ({
        ...group,
        itemCount: group.itemCount + inserted.length,
        enabledCount: (group.enabledCount ?? group.itemCount) + inserted.length,
      })),
    }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ message: `已新增 ${inserted.length} 条素材`, data }),
    })
  })
  await page.route('**/api/restore_backup', (route) => {
    const restoredItem = material(200, '恢复后的素材')
    data = {
      ...baseAppData(),
      groups: [{ ...baseAppData().groups[0], name: '恢复素材库', itemCount: 1, enabledCount: 1 }],
      items: [restoredItem],
      materialPage: { total: 1, limit: 120, offset: 0, hasMore: false },
    }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ message: '备份已恢复', data }),
    })
  })
  // 高级设置同时挂载报表，空结果也必须遵守数组/汇总协议。
  await page.route('**/api/load_analytics_report', (route) => route.fulfill({ json: {
    generatedAt: FIXTURE_DATE, rangeDays: 90, materialGrowth: [], randomHits: [], tagUsage: [], quoteClicks: [], libraryPerformance: [],
    importSuccess: { totals: { status: null, sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 }, byStatus: [], trend: [] },
    memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } },
    historyFrequency: { trend: [], byHour: [], byGroup: [] },
  } }))
  await page.route('**/api/ops_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(opsStatus()) }),
  )
  await page.route('**/api/load_recycle_bin', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_operation_journal', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/list_background_assets', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [],
        total: 0,
        limit: 80,
        offset: 0,
        hasMore: false,
        summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
      }),
    }),
  )
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }),
  )

  return {
    addItemsAttempts: () => addItemsAttempts,
  }
}

async function openGovernanceApp(page: Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.workspace, .app-error-fallback').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
}

async function openFirstMaterialLibrary(page: Page) {
  const library = page.locator('[data-material-group-id]:visible .material-library-card-main').first()
  await expect(library).toBeVisible()
  await library.click()
}

test('material input keeps state after failed save and succeeds on retry', async ({ page }) => {
  const api = await mockApp(page, { failFirstImport: true })
  await openGovernanceApp(page)

  await openFirstMaterialLibrary(page)
  const libraryDialog = page.locator('.material-library-dialog')
  await expect(libraryDialog).toBeVisible()
  await libraryDialog.getByText('添加素材', { exact: true }).click()
  const input = libraryDialog.getByRole('textbox', { name: '按行添加素材，每行一条' })
  await input.fill('导入新增素材\n既有素材')
  await libraryDialog.getByRole('button', { name: '保存素材', exact: true }).click()
  await expect(page.getByText('导入写入失败')).toBeVisible()
  await expect(input).toHaveValue('导入新增素材\n既有素材')

  await libraryDialog.getByRole('button', { name: '保存素材', exact: true }).click()
  expect(api.addItemsAttempts()).toBe(2)
  await expect(page.getByText('导入新增素材').first()).toBeVisible()
})

test('managed backup actions serialize and failed restore keeps its confirmation', async ({ page }) => {
  await mockApp(page)
  const backup = { id: 'one', fileName: 'sample.json', createdAt: '2026-10-01', sizeBytes: 1024, verification: { status: 'valid', message: '已校验' } }
  await page.route('**/api/list_managed_backups', (route) => route.fulfill({ json: [backup, { ...backup, id: 'two' }] }))
  let release = () => {}
  const pending = new Promise<void>((resolve) => { release = resolve })
  let previews = 0
  await page.route('**/api/preview_managed_backup', async (route) => {
    previews += 1
    await pending
    await route.fulfill({ json: { backup, checksum: 'verified', differences: [], warnings: [] } })
  })
  const restores: unknown[] = []
  await page.route('**/api/restore_managed_backup', (route) => {
    restores.push(route.request().postDataJSON())
    return route.fulfill({ status: 409, json: { error: '恢复点已变更' } })
  })
  await openAdvancedSettings(page)
  const rows = page.locator('.backup-point-row')
  await rows.first().getByRole('button', { name: '恢复', exact: true }).click()
  await expect(rows.last().getByRole('button', { name: '校验' })).toBeDisabled()
  release()
  const dialog = page.getByRole('dialog', { name: '确认恢复服务端备份' })
  await dialog.getByRole('button', { name: '确认恢复到此点' }).click()
  await expect(dialog.getByRole('alert')).toContainText('恢复点已变更')
  await expect(dialog).toContainText(backup.fileName)
  expect(previews).toBe(1)
  expect(restores).toEqual([expect.objectContaining({ backupId: backup.id, expectedChecksum: 'verified' })])
})

test('backup restore confirms overwrite and refreshes app data', async ({ page }, testInfo) => {
  await mockApp(page)
  await openGovernanceApp(page)

  if (testInfo.project.use.isMobile) {
    await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /设置/ }).click()
  } else {
    await page.getByLabel('打开设置').click()
  }
  const settingsDialog = page.getByRole('dialog', { name: '系统设置' })
  await expect(settingsDialog).toBeVisible()
  // 中文注释：设置层级切换是 WAI-ARIA radiogroup（NativeSegmentedControl），按 radio 角色定位。
  await settingsDialog.getByRole('radio', { name: '高级' }).click()
  const fileChooserPromise = page.waitForEvent('filechooser')
  await settingsDialog.getByRole('button', { name: /导入恢复/ }).click()
  const fileChooser = await fileChooserPromise
  await fileChooser.setFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 4, exportedAt: FIXTURE_DATE })),
  })
  const restoreDialog = page.getByRole('dialog', { name: '恢复影响预览', exact: true })
  await expect(restoreDialog).toContainText('确认恢复所选备份')
  const restoreResponse = page.waitForResponse('**/api/restore_backup')
  await restoreDialog.getByRole('button', { name: '确认恢复所选备份', exact: true }).click()
  await restoreResponse

  await page.getByRole('button', { name: '关闭系统设置' }).click()
  if (testInfo.project.use.isMobile) {
    await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  } else {
    await page.locator('.workspace-module-nav').getByRole('button', { name: /素材库/ }).click()
  }
  await expect(page.locator('[data-material-group-id]:visible').first()).toContainText('恢复素材库')
  await openFirstMaterialLibrary(page)
  await expect(page.locator('.material-library-dialog')).toContainText('恢复后的素材')
})

test('mobile viewport can switch to generator and complete generation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApp(page)
  await openGovernanceApp(page)

  await expect(page.locator('.mobile-nav')).toBeVisible()
  await page.locator('.mobile-nav').getByRole('button', { name: /生成/ }).click()
  await dismissGenerationNavigationScope(page)
  await expect(page.locator('.generator-workspace-page')).toBeVisible()
  await page.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await page.getByTestId('generation-submit').click()
  await expect(page.locator('.generator-workspace-page .result-header strong')).toContainText('1 条')
  await expect(page.locator('.generator-workspace-page .media-result-card').first()).toContainText(/既有素材|移动端关键路径素材/)

  const overflowReport = await page.locator('main').evaluate((main) => {
    const viewportWidth = window.innerWidth
    const pageOverflow = main.scrollWidth - main.clientWidth
    const offenders = [main, ...Array.from(main.querySelectorAll<HTMLElement>('*'))]
      .map((element) => {
        const rect = element.getBoundingClientRect()
        const overflow = Math.max(rect.right - viewportWidth, -rect.left)
        return {
          className: element.className.toString(),
          tagName: element.tagName.toLowerCase(),
          text: element.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) ?? '',
          overflow: Math.round(overflow),
        }
      })
      .filter((item) => item.overflow > 2)
      .sort((left, right) => right.overflow - left.overflow)
      .slice(0, 8)
    return { pageOverflow, offenders }
  })
  expect(overflowReport.pageOverflow, JSON.stringify(overflowReport.offenders)).toBeLessThanOrEqual(2)
})

function material(id: number, value: string) {
  return {
    id,
    groupId: 1,
    itemType: 'text',
    title: null,
    value,
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `governance-${id}`,
    assetCount: 0,
    createdAt: FIXTURE_DATE,
    updatedAt: FIXTURE_DATE,
  }
}

function opsStatus() {
  return {
    ok: true,
    service: 'random-token-studio',
    startedAt: FIXTURE_DATE,
    time: FIXTURE_DATE,
    uptimeSeconds: 60,
    database: { ok: true, latencyMs: 1, host: '127.0.0.1', database: 'test' },
    disk: { ok: true, freeBytes: 1024 * 1024 * 1024, totalBytes: 2 * 1024 * 1024 * 1024, usedPercent: 50 },
    backup: null,
    backupFiles: [],
    restoreDrills: [],
    alertHistory: [],
    imageStorage: { ok: true, fileCount: 0, totalBytes: 0 },
    displayObservations: {
      ok: true,
      totalCount: 0,
      feedbackCount: 0,
      lowQualityCount: 0,
      averageScore: 0,
      topRiskFlags: [],
      recent: [],
    },
    alerts: [],
    logs: { accessLogPath: '', errorLogPath: '' },
  }
}


async function mockPagedRecycleBin(page: Page) {
  await mockApp(page)
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['回收测试库'])
  await conn.query('INSERT INTO material_items (group_id, value, deleted_at) VALUES ?', [Array.from({ length: 215 }, (_, index) => [
    group.insertId, index === 0 ? '最早的待恢复素材' : `分页记录 ${index + 1}`, '2026-11-01 12:00:00',
  ])])
  await conn.execute("INSERT INTO quote_groups (name, deleted_at) VALUES ('独立语录库', '2026-11-01 12:00:00')")
  const searches: string[] = []
  let releaseSlowSearch: (() => void) | undefined
  let failSearch = false
  let slowFinished = false
  await page.route('**/api/load_recycle_bin', async (route) => {
    const payload = route.request().postDataJSON()
    if (payload.paged) searches.push(payload.searchTerm ?? '')
    if (payload.searchTerm === '慢搜索') {
      await new Promise<void>((resolve) => { releaseSlowSearch = resolve })
      await route.fulfill({ json: { items: [{ targetType: 'material_item', targetId: 999, label: '过时响应', summary: '', deletedAt: FIXTURE_DATE, deletedBy: null }], nextCursor: null, hasMore: false } })
      slowFinished = true
      return
    }
    if (failSearch && payload.paged) {
      await route.fulfill({ status: 400, json: { error: '回收站查询临时失败' } })
      return
    }
    await route.fulfill({ json: await loadRecycleBin(conn, payload.paged ? payload : payload.limit) })
  })
  await page.route('**/api/restore_recycle_entry', async (route) => {
    const payload = route.request().postDataJSON()
    await restoreRecycleEntry(conn, payload.targetType, payload.targetId)
    await route.fulfill({ json: { message: '恢复成功', data: baseAppData() } })
  })
  return { conn, searches, slowFinished: () => slowFinished, release: () => releaseSlowSearch?.(), fail: (value: boolean) => { failSearch = value } }
}

async function openAdvancedSettings(page: Page) {
  await openGovernanceApp(page)
  if (await page.locator('.mobile-nav').isVisible()) {
    await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /设置/ }).click()
  } else {
    await page.getByLabel('打开设置').click()
  }
  const settings = page.getByRole('dialog', { name: '系统设置' })
  await settings.getByRole('radio', { name: '高级', exact: true }).click()
  return settings
}

async function openRecycleBin(page: Page) {
  const settings = await openAdvancedSettings(page)
  await settings.getByRole('radio', { name: '回收站', exact: true }).click()
  return settings.locator('.governance-center')
}

test('recycle bin pages beyond 200 records, filters on the server and refreshes after restoring an old record', async ({ page }) => {
  const api = await mockPagedRecycleBin(page)
  try {
    const governance = await openRecycleBin(page)
    await expect(governance.getByRole('button', { name: '下一页', exact: true })).toBeVisible({ timeout: 2500 })
    await expect(governance.locator('.governance-row')).toHaveCount(80)
    await governance.getByRole('button', { name: '下一页', exact: true }).click()
    await expect(governance.getByText('第 2 页 · 本页 80 条')).toBeVisible()
    await governance.getByRole('button', { name: '下一页', exact: true }).click()
    await expect(governance.locator('.governance-row')).toHaveCount(56)
    await expect(governance.getByText('最早的待恢复素材', { exact: true })).toBeVisible()
    await expect(governance.getByRole('button', { name: '下一页', exact: true })).toBeDisabled()
    await governance.getByRole('button', { name: '上一页', exact: true }).click()
    await expect(governance.locator('.governance-row')).toHaveCount(80)
    await governance.getByRole('checkbox').nth(0).check()
    await governance.getByRole('checkbox').nth(1).check()
    await governance.getByRole('button', { name: '批量恢复 2', exact: true }).click()
    await expect(governance.getByText('第 2 页 · 本页 80 条')).toBeVisible()
    await expect(governance.getByRole('button', { name: '批量恢复', exact: true })).toBeDisabled()
    const search = governance.getByRole('searchbox', { name: '搜索治理记录' })
    await search.fill('最早的待恢复素材')
    await expect(governance.locator('.governance-row')).toHaveCount(1)
    await governance.getByRole('button', { name: '恢复', exact: true }).click()
    await expect(governance.getByText('没有匹配的回收站记录')).toBeVisible()
    await search.fill('')
    await expect(governance.getByText('第 1 页 · 本页 80 条')).toBeVisible()
    await governance.getByRole('combobox', { name: '类型' }).selectOption('quote_group')
    await expect(governance.locator('.governance-row')).toHaveCount(1)
    await expect(governance.getByText('独立语录库', { exact: true })).toBeVisible()
  } finally { api.release(); await api.conn.end() }
})

test('recycle search cancels outdated results and supports retry after errors', async ({ page }) => {
  const api = await mockPagedRecycleBin(page)
  try {
    const governance = await openRecycleBin(page)
    const search = governance.getByRole('searchbox', { name: '搜索治理记录' })
    await search.fill('慢搜索')
    await expect.poll(() => api.searches.includes('慢搜索')).toBe(true)
    await search.fill('最早的待恢复素材')
    await expect(governance.locator('.governance-row')).toHaveCount(1)
    api.release()
    await expect.poll(api.slowFinished).toBe(true)
    await expect(governance.getByText('最早的待恢复素材', { exact: true })).toBeVisible()
    await expect(governance.getByText('过时响应')).toHaveCount(0)
    api.fail(true)
    await search.fill('失败查询')
    await expect(governance.getByText('回收站读取失败')).toBeVisible()
    api.fail(false)
    await governance.getByRole('button', { name: '重试', exact: true }).click()
    await expect(governance.getByText('没有匹配的回收站记录')).toBeVisible()
    await expect(governance.getByText('回收站读取失败')).toHaveCount(0)
  } finally { api.release(); await api.conn.end() }
})