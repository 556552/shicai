import { readFileSync } from 'node:fs'
import { openMaterialLibraryAction } from './material-library-actions'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { resolvedCssLength } from './css-length'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'
import { registeredMobileWorkspaceModules, WORKSPACE_MODULE_REGISTRY } from '../../src/modules/workspaceRegistry'
import { APPEARANCE_PRESETS, createAppearanceTokens } from '../../src/modules/appearancePalette'
import { DEFAULT_ICON_PREFERENCES, ICON_PREFERENCES_STORAGE_KEY } from '../../src/modules/iconPreferences'

const createdAt = '2026-06-27 09:00:00'
const mobileNavigationItemCount = registeredMobileWorkspaceModules('primary').length + 1
const mobileMoreItemCount = registeredMobileWorkspaceModules('more').length

type WorkspaceModuleId = 'generator' | 'history' | 'materials' | 'memory'

function workspaceModuleButton(page: Page, module: WorkspaceModuleId) {
  return page.locator(`[data-workspace-module="${module}"]`)
}

// 中文注释：历史等低频模块收进侧栏「更多」折叠分组，未展开时按钮不在 DOM——先展开分组再进入模块。
async function openWorkspaceModule(page: Page, module: WorkspaceModuleId) {
  const button = workspaceModuleButton(page, module)
  if (!(await button.count())) await page.locator('.module-nav-more-toggle').click()
  await button.click()
  // 懒加载导航完成后再操作检查器，避免把旧页面的开关状态当成新页面。
  await expect(page.locator('main.app-ready')).toHaveAttribute('data-active-workspace', module)
  if (module === 'generator') await dismissGenerationNavigationScope(page)
}

async function openInspector(page: Page) {
  const inspector = page.locator('#workspace-inspector')
  if (!(await inspector.isVisible())) {
    const trigger = page.getByRole('button', { name: '打开检查器', exact: true })
    if (await trigger.isVisible()) await trigger.click()
    else {
      await page.locator('.topbar-more-anchor').getByRole('button', { name: /^更多(?:操作)?$/, exact: true }).click()
      await page.getByRole('button', { name: '检查器', exact: true }).click()
    }
  }
  await expect(inspector).toBeVisible()
}

function appData() {
  const items = Array.from({ length: 18 }, (_, index) => ({
    id: index + 1,
    groupId: (index % 3) + 1,
    itemType: 'text',
    title: `原生验收素材 ${index + 1}`,
    value: `这是用于原生视觉验收的素材内容 ${index + 1}，包含长文本、中文标点和可读性检查。`,
    tags: ['native', 'visual'],
    enabled: true,
    weight: 1,
    contentHash: `native-${index + 1}`,
    assetCount: 0,
    createdAt,
    updatedAt: createdAt,
  }))

  const groups = [
    { id: 1, name: '默认素材库', itemCount: 6 },
    { id: 2, name: '高频考点', itemCount: 6 },
    { id: 3, name: '核心方法', itemCount: 6 },
  ].map((group) => ({ ...group, createdAt, updatedAt: createdAt }))

  const history = Array.from({ length: 4 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    groupName: '默认素材库',
    sourceLabel: '默认素材库',
    countRequested: 100,
    allowRepeat: false,
    outputFormat: 'lines',
    includeIndex: true,
    favorite: index === 0,
    ruleSnapshot: null,
    hasMedia: false,
    resultPreview: `历史结果 ${index + 1}：用于检查列表、卡片和 Inspector 的布局。`.repeat(18),
    resultLength: 756,
    createdAt,
  }))
  const memoryReview = {
    id: 1,
    planId: 1,
    historyId: 1,
    stage: 1,
    intervalMinutes: 10,
    intervalLabel: '10 分钟',
    dueAt: createdAt,
    status: 'pending',
    reviewedAt: null,
    postponedUntil: null,
    effectiveDueAt: createdAt,
    groupId: 1,
    groupName: '默认素材库',
    sourceLabel: '默认素材库',
    countRequested: 100,
    outputFormat: 'lines',
    includeIndex: true,
    memoryState: 'learning',
    difficulty: 5,
    stabilityDays: 1,
    desiredRetention: 0.9,
    reviewCount: 1,
    lapseCount: 0,
    algorithmVersion: 'fixture',
    retrievability: 90,
    rating: null,
    resultPreview: '主动回忆验收内容：需要保持卡片、指标、操作按钮和预览文本的稳定布局。'.repeat(12),
    resultLength: 480,
    historyCreatedAt: createdAt,
  }

  return {
    dbConfig: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'native_visual' },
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
      memoryAutoAddHistory: true,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    groups,
    activeGroupId: 1,
    items,
    materialPage: { total: items.length, limit: 60, offset: 0, hasMore: false },
    history,
    historyPage: { total: history.length, limit: 60, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt, updatedAt: createdAt, itemCount: 1 }],
    quoteItems: [{ id: 1, revision: 1, groupId: 1, value: '先模仿系统，再抽象成产品自己的语言。', tags: [], enabled: true, weight: 1, pinned: true, clickCount: 0, createdAt, updatedAt: createdAt }],
    tagStats: [],
    memory: {
      summary: {
        totalPlans: 2,
        totalReviews: 3,
        reviewedCount: 1,
        pendingCount: 1,
        dueCount: 1,
        overdueCount: 0,
        todayDueCount: 1,
        leechCount: 0,
        recallRate: 0.9,
        completionRate: 0.5,
        shouldNotify: false,
        notificationDate: '',
        notificationText: '',
      },
      dueReviews: [memoryReview],
      upcomingReviews: [{ ...memoryReview, id: 2, effectiveDueAt: '2026-06-28 19:00:00' }],
      dayCounts: [{ date: '2026-06-27', count: 1 }],
    },
  }
}

function paged<T>(items: T[]) {
  return { items, total: items.length, limit: 60, offset: 0, hasMore: false }
}

async function mockApp(page: Page, data = appData()) {
  const importSessions = [{
    id: 1,
    sessionKey: 'native-import',
    targetGroupId: 1,
    targetGroupName: '默认素材库',
    status: 'completed',
    sourceType: 'markdown',
    sourceFileName: 'native.md',
    sourceFileSize: 2048,
    sourceFileHash: 'native-hash',
    config: null,
    targetPolicy: null,
    priority: 0,
    lockedBy: null,
    lockedAt: null,
    heartbeatAt: null,
    nextRetryAt: null,
    retryCount: 0,
    totalCount: 3,
    preparedCount: 3,
    uploadedCount: 3,
    savedCount: 3,
    skippedCount: 0,
    failedCount: 0,
    estimatedBytes: 2048,
    checkpoint: null,
    errorMessage: '',
    startedAt: createdAt,
    completedAt: createdAt,
    deletedAt: null,
    createdAt,
    updatedAt: createdAt,
    items: [],
  }]
  const backgroundPage = {
    items: [{
      id: 1,
      title: '安静纸色',
      fileName: 'quiet-paper.webp',
      mimeType: 'image/webp',
      fileSize: 512,
      contentHash: 'native-background-1',
      palette: null,
      tags: [],
      weight: 1,
      enabled: true,
      motionPreset: 'still',
      url: '/background-assets/1',
      thumbnailUrl: '/background-assets/1/thumbnail',
      createdAt,
      updatedAt: createdAt,
    }],
    total: 1,
    limit: 60,
    offset: 0,
    hasMore: false,
    summary: { total: 1, enabledCount: 1, disabledCount: 0, totalWeight: 1 },
  }

  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const respond = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })

    if (command === 'access_status') return respond({ required: false, authenticated: true })
    if (command === 'load_app_data' || command === 'save_app_settings') return respond(data)
    if (command === 'load_action_counter') {
      return respond({
        actionWords: ['点击', '冲击', '穿越'],
        animationEnabled: true,
        clickCount: 12,
        configRevision: 1,
        counterEpoch: 1,
        createdAtMs: 1,
        effectPreset: 'float',
        hapticEnabled: false,
        lastClickedAtMs: null,
        note: '点击计数',
        scopeKey: 'topbar',
        scopeType: 'global',
        updatedAtMs: 1,
      })
    }
    if (command === 'load_material_page') return respond(paged(data.items))
    if (command === 'get_material_detail') {
      const payload = route.request().postDataJSON() as { id?: number }
      const item = data.items.find((entry) => entry.id === payload.id) ?? data.items[0]
      return respond({ item, assets: [] })
    }
    if (command === 'load_history_page') return respond(paged(data.history))
    if (command === 'load_config_templates' || command === 'list_smart_views') return respond([])
    if (command === 'load_learning_overview') {
      return respond({
        activeSession: null,
        recentSessions: [],
        stats: { todayMinutes: 0, completedSessions: 0, attemptCount: 0, averageScore: 0, confidenceGap: 0, hintRate: 0, weakErrors: [] },
      })
    }
    if (command === 'load_tag_center') return respond({ tags: [], total: 0 })
    if (command === 'list_auto_tag_rules') return respond([])
    if (command === 'load_open_capabilities') {
      return respond({ settings: { webhook: { enabled: false, url: '', secret: '', events: [] } } })
    }
    if (command === 'load_analytics_report') {
      return respond({
        generatedAt: createdAt,
        rangeDays: 90,
        materialGrowth: [],
        importSuccess: { totals: { status: null, sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 }, byStatus: [], trend: [] },
        randomHits: [],
        tagUsage: [],
        memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } },
        quoteClicks: [],
        historyFrequency: { trend: [], byHour: [], byGroup: [] },
        libraryPerformance: [],
      })
    }
    if (command === 'list_import_sessions') return respond(importSessions)
    if (command === 'check_import_capacity') {
      return respond({ ok: true, freeBytes: 1_000_000_000, totalBytes: 2_000_000_000, stagingBytes: 0, requiredBytes: 0, watermarkBytes: 0, warning: '' })
    }
    if (command === 'create_import_session') {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      return respond({ ...importSessions[0], ...payload, id: 99, items: [], targetGroupName: '默认素材库' })
    }
    if (command === 'update_import_session') {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      return respond({ ...importSessions[0], ...payload, id: 99, items: [], targetGroupName: '默认素材库' })
    }
    if (command === 'enqueue_import_session') {
      return respond({ ...importSessions[0], id: 99, status: 'queued', items: [], targetGroupName: '默认素材库' })
    }
    if (command === 'upsert_import_items') return respond({ ok: true, message: 'fixture' })
    if (command === 'list_background_assets') return respond(backgroundPage)
    if (command === 'load_recycle_bin' || command === 'load_operation_journal') return respond([])
    // 中文注释：不 mock 这条会落到兜底响应，侧栏读 counts.embeddings 时整个工作台被错误边界接走。
    // status 保持 ready 且 pendingCount 为 0，让索引轮询自然停下，不干扰后续断言。
    if (command === 'load_search_index_status') {
      return respond({
        status: 'ready',
        documentVersion: '1',
        modelKey: 'fixture-model',
        generation: 1,
        pendingCount: 0,
        lastSuccessAt: createdAt,
        lastError: null,
        updatedAt: createdAt,
        enabled: true,
        embedding: { provider: 'fixture', model: 'fixture-embed', dimensions: 8, allowDownload: false },
        rerank: { provider: 'fixture', model: 'fixture-rerank' },
        indexHistory: true,
        maximumExactVectors: 1_000,
        counts: { documents: 1, chunks: 1, embeddings: 1 },
      })
    }
    // 中文注释：资源增量同步按请求返回切片；不 mock 会落到兜底响应并弹出「缺少 resources 字段」的全局报错。
    if (command === 'load_app_resources') {
      const payload = route.request().postDataJSON() as { resources?: string[] }
      const slices: Record<string, unknown> = {
        history: { history: data.history, historyPage: data.historyPage },
        materials: { activeGroupId: data.activeGroupId, groups: data.groups, items: data.items, materialPage: data.materialPage },
        memory: { memory: data.memory },
        quotes: {
          quoteGroups: data.quoteGroups,
          quoteItems: data.quoteItems,
          quoteItemsTotal: data.quoteItems.length,
          quoteItemsTruncated: false,
        },
        settings: { presets: data.presets, settings: data.settings },
        tags: { tagStats: data.tagStats },
      }
      const resources: Record<string, unknown> = {}
      const versions: Record<string, number> = {}
      for (const name of payload.resources ?? Object.keys(slices)) {
        if (!(name in slices)) continue
        resources[name] = slices[name]
        versions[name] = 1
      }
      return respond({ resources, versions })
    }
    if (command === 'ops_status') return respond({ ok: true, service: 'fixture', startedAt: createdAt, time: createdAt, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: { ok: true } })
    if (command === 'load_history_detail' || command === 'load_memory_card_detail') {
      return respond({
        text: data.history[0].resultPreview,
        cardId: 1, front: '请回忆图片内容', answer: 'Memory', hint: '', explanation: '',
        payload: {
          version: 2,
          sequence: [1],
          items: {
            1: {
              itemId: 1,
              groupId: 1,
              itemType: 'image',
              title: '默认素材库',
              text: '',
              assetIds: command === 'load_memory_card_detail' ? [1, 2] : [1],
            },
          },
        },
        assets: [{
          id: 1,
          itemId: 1,
          fileName: 'memory.webp',
          mimeType: 'image/webp',
          fileSize: 128,
          sortOrder: 0,
          sourceMeta: null,
          dataUrl: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 320 180%22%3E%3Crect width=%22320%22 height=%22180%22 fill=%22%230b5ea8%22/%3E%3Ctext x=%2218%22 y=%2240%22 fill=%22white%22 font-size=%2220%22%3EMemory%3C/text%3E%3C/svg%3E',
          url: null,
          thumbnailUrl: null,
        }].flatMap((asset) => command === 'load_memory_card_detail'
          ? [asset, { ...asset, id: 2, fileName: 'memory-2.webp' }]
          : [asset]),
      })
    }
    if (command === 'load_quote_page') {
      const { searchTerm = '', offset = 0, limit = 100 } = route.request().postDataJSON()
      const quotes = data.quoteItems.filter((quote) => quote.value.includes(searchTerm))
      return respond({ items: quotes.slice(offset, offset + limit), total: quotes.length, offset, limit,
        hasMore: offset + limit < quotes.length, groupTotal: data.quoteItems.length,
        enabledCount: data.quoteItems.filter((quote) => quote.enabled).length,
        totalWeight: data.quoteItems.reduce((total, quote) => total + quote.weight, 0),
        pinnedCount: data.quoteItems.filter((quote) => quote.pinned).length, tags: [],
      })
    }
    if (command === 'pick_background_asset') return respond(null)
    return respond({ ok: true, message: 'fixture', data })
  })
}

async function openApp(page: Page, data = appData()) {
  await mockApp(page, data)
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'generator')
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.workspace, .app-error-fallback').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
  await expect(page.locator('.workspace')).toBeVisible()
}

async function selectBasicSettingsSection(page: Page, section: 'icons' | 'appearance' | 'theme') {
  await expect(page.locator('.system-settings-section-menu:visible, .system-settings-nav:visible')).toBeVisible()
  const menu = page.getByRole('combobox', { name: '基础设置分区', exact: true })
  if (await menu.isVisible()) await menu.selectOption(section)
  else await page.getByRole('navigation', { name: '基础设置分区' }).getByRole('button', { name: { icons: '图标偏好', appearance: '自定义配色', theme: '主题模式' }[section], exact: true }).click()
}

async function openBasicSettings(page: Page, mobile: boolean, section: 'icons' | 'appearance') {
  if (mobile) {
    await page.locator('[data-mobile-tab-value="more"]').click()
    await page.getByRole('button', { name: /^设置/ }).click()
  } else await page.getByLabel('打开设置').click()
  // 基础设置已按分区按需挂载，验收从真实导航进入目标面板。
  await selectBasicSettingsSection(page, section)
  const panel = page.getByRole('region', { name: section === 'icons' ? '界面图标' : '界面配色' })
  await expect(panel).toBeVisible()
  return panel
}

function openIconSettings(page: Page, mobile: boolean) {
  return openBasicSettings(page, mobile, 'icons')
}

function navigationIcon(page: Page) {
  return page.locator('[data-workspace-module="generator"] [data-workspace-icon="generator"]:visible, [data-mobile-tab-value="generator"] [data-workspace-icon="generator"]:visible').first()
}

function iconSample(icon: Locator) {
  return icon.evaluate(async (element) => {
    const read = () => {
      const svg = element.querySelector('svg')!
      const style = getComputedStyle(element)
      const glyph = getComputedStyle(svg)
      const rect = element.getBoundingClientRect()
      const stroke = glyph.strokeWidth.replace(/^calc\(([\d.]+(?:px)?)\)$/, '$1')
      return { symbol: element.getAttribute('data-icon-symbol'), tone: element.getAttribute('data-icon-tone'), badge: element.getAttribute('data-icon-badge'), stroke, color: glyph.color, background: style.backgroundColor, radius: style.borderRadius, width: rect.width, height: rect.height, svgClass: svg.getAttribute('class') }
    }
    // 先解析样式，等待实际存在的容器/SVG转场完成，再比较最终显示状态。
    const initial = read()
    const animations = [...element.getAnimations(), ...element.querySelector('svg')!.getAnimations()]
    if (!animations.length) return initial
    await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)))
    return read()
  })
}

async function attachIconStyleCheckpoint(name: string, icon: Locator) {
  const checkpoint = await icon.evaluate((element) => {
    const svg = element.querySelector('svg')!
    const container = getComputedStyle(element)
    const glyph = getComputedStyle(svg)
    const animations = (target: Element) => target.getAnimations().map((animation) => ({ type: animation.constructor.name, playState: animation.playState, currentTime: String(animation.currentTime) }))
    return { rootWeight: document.documentElement.dataset.iconWeight, rootStroke: document.documentElement.style.getPropertyValue('--user-icon-stroke'), previewStroke: (element as HTMLElement).style.getPropertyValue('--user-icon-stroke'), inheritedStroke: container.getPropertyValue('--user-icon-stroke'), actualStroke: glyph.strokeWidth, containerTransition: container.transitionProperty, containerDuration: container.transitionDuration, glyphTransition: glyph.transitionProperty, glyphDuration: glyph.transitionDuration, containerAnimations: animations(element), glyphAnimations: animations(svg) }
  })
  await test.info().attach(name, { body: JSON.stringify(checkpoint), contentType: 'application/json' })
}

async function expectReadableIconPreview(panel: Locator) {
  const preview = panel.getByLabel('图标预览')
  await expect(preview.locator('.workspace-order-row')).toHaveCount(WORKSPACE_MODULE_REGISTRY.length)
  const measure = () => panel.evaluate(async (element) => {
    const preview = element.querySelector('[aria-label="图标预览"]')!
    const rows = [...preview.querySelectorAll('.workspace-order-row')]
    await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)))
    return {
      rows: rows.map((row) => {
        const label = row.querySelector('strong')! as HTMLElement
        const rowRect = row.getBoundingClientRect()
        const labelRect = label.getBoundingClientRect()
        const glyphRect = row.querySelector('[data-workspace-icon]')!.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(label)
        const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
        return row.scrollWidth <= row.clientWidth + 1 && label.scrollWidth <= label.clientWidth + 1 && labelRect.left >= glyphRect.right - 1 && labelRect.right <= rowRect.right + 1 && labelRect.top >= rowRect.top - 1 && labelRect.bottom <= rowRect.bottom + 1 && lines.size === 1
      }),
    }
  })
  // 标题、说明和状态可以使用不同语义灰阶，验收实际对比度而非强制同色。
  const audit = await new AxeBuilder({ page: panel.page() }).include('.icon-settings-panel').withRules(['color-contrast', 'label']).analyze()
  expect(audit.violations).toEqual([])
  expect((await measure()).rows.every(Boolean)).toBe(true)
}

async function expectTouchableIconFooter(panel: Locator) {
  expect(await panel.locator('select,button').evaluateAll((elements) => elements.every((element) => element.getBoundingClientRect().height >= 44))).toBe(true)
  const reset = panel.getByRole('button', { name: '恢复默认图标', exact: true })
  await reset.scrollIntoViewIfNeeded()
  expect(await visibleControlGeometry(reset)).toEqual({ complete: true, hit: true, overflow: 0 })
}

function visibleControlGeometry(control: Locator) {
  return control.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const ancestors: Element[] = []
    for (let current = element.parentElement; current; current = current.parentElement) ancestors.push(current)
    // 批量读取所有裁剪边界后再计算交集，不能仅凭按钮位于viewport就判触达。
    const clips = ancestors.map((ancestor) => ({ rect: ancestor.getBoundingClientRect(), style: getComputedStyle(ancestor) }))
    const visible = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    for (const clip of clips) {
      if (/auto|scroll|hidden|clip/.test(clip.style.overflowX)) { visible.left = Math.max(visible.left, clip.rect.left); visible.right = Math.min(visible.right, clip.rect.right) }
      if (/auto|scroll|hidden|clip/.test(clip.style.overflowY)) { visible.top = Math.max(visible.top, clip.rect.top); visible.bottom = Math.min(visible.bottom, clip.rect.bottom) }
    }
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return { complete: rect.left >= visible.left - 1 && rect.right <= visible.right + 1 && rect.top >= visible.top - 1 && rect.bottom <= visible.bottom + 1, hit: hit === element || element.contains(hit), overflow: document.documentElement.scrollWidth - innerWidth }
  })
}

test('user icons preview actual symbols and styles, apply, reload and restore independently', async ({ page, browserName }) => {
  const mobile = browserName === 'webkit'
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const data = appData()
  data.settings.theme = 'light'
  await openApp(page, data)
  await page.route('**/api/save_app_settings', async (route) => {
    Object.assign(data.settings, route.request().postDataJSON().settings)
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  const panel = await openIconSettings(page, mobile)
  const live = navigationIcon(page)
  const preview = panel.getByLabel('图标预览').locator('[data-workspace-icon="generator"]')
  const before = await iconSample(live)
  const previewBefore = await iconSample(preview)
  const close = page.getByRole('button', { name: '关闭系统设置', exact: true }).locator('.native-asset-icon')
  const closeBefore = await close.evaluate((element) => ({ color: getComputedStyle(element).color, shape: getComputedStyle(element).maskImage }))
  expect(await panel.locator('select').count()).toBe(WORKSPACE_MODULE_REGISTRY.length + 3)
  await panel.getByLabel('图标线条', { exact: true }).selectOption('strong')
  await panel.getByLabel('模块图标颜色', { exact: true }).selectOption('accent')
  await panel.getByLabel('模块图标底形', { exact: true }).selectOption('circle')
  await panel.getByLabel('生成模块图标', { exact: true }).selectOption('memory')
  await expect(preview.locator('svg')).toHaveClass(/lucide-brain/)
  await expect.poll(async () => Number.parseFloat((await iconSample(preview)).stroke)).toBeGreaterThan(Number.parseFloat(previewBefore.stroke))
  await expect(preview).toHaveAttribute('data-icon-tone', 'accent')
  expect(await iconSample(live)).toEqual(before)
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(live.locator('svg')).toHaveClass(/lucide-brain/)
  await expect(live).toHaveAttribute('data-icon-tone', 'accent')
  await expect(live).toHaveAttribute('data-icon-badge', 'circle')
  await expect.poll(async () => Number.parseFloat((await iconSample(live)).stroke)).toBe(Number.parseFloat((await iconSample(preview)).stroke))
  expect(await close.evaluate((element) => ({ color: getComputedStyle(element).color, shape: getComputedStyle(element).maskImage }))).toEqual({ color: closeBefore.color, shape: closeBefore.shape })

  // 增强对比度下轻盈草稿与实际图标都保留可见线宽，预览不能绕过共享增强规则。
  await page.emulateMedia({ contrast: 'more' })
  await panel.getByLabel('图标线条', { exact: true }).selectOption('fine')
  await attachIconStyleCheckpoint('icons-fine-preview-before-stable-read', preview)
  await expect.poll(async () => Number.parseFloat((await iconSample(preview)).stroke)).toBe(2)
  const fineContrast = Number.parseFloat((await iconSample(preview)).stroke)
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  await expect.poll(async () => Number.parseFloat((await iconSample(live)).stroke)).toBe(fineContrast)
  await page.emulateMedia({ contrast: 'no-preference' })
  const circleSlot = await iconSample(live)
  await panel.getByLabel('图标线条', { exact: true }).selectOption('strong')
  await panel.getByLabel('模块图标底形', { exact: true }).selectOption('plain')
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(live).toHaveAttribute('data-icon-badge', 'plain')
  await expect.poll(async () => (await iconSample(live)).background).toBe('rgba(0, 0, 0, 0)')
  const plainSlot = await iconSample(live)
  expect({ width: plainSlot.width, height: plainSlot.height }).toEqual({ width: circleSlot.width, height: circleSlot.height })
  expect(plainSlot.background).toBe('rgba(0, 0, 0, 0)')

  await selectBasicSettingsSection(page, 'appearance')
  const colors = page.getByRole('region', { name: '界面配色' })
  await colors.getByLabel('配色方案', { exact: true }).selectOption('forest')
  await colors.getByRole('button', { name: '应用配色', exact: true }).click()
  await expect.poll(async () => (await iconSample(live)).color).not.toBe(plainSlot.color)
  await selectBasicSettingsSection(page, 'icons')
  await preview.scrollIntoViewIfNeeded()
  await expectReadableIconPreview(panel)
  await page.screenshot({ path: test.info().outputPath('icons-custom-light.png') })
  await selectBasicSettingsSection(page, 'theme')
  await page.getByRole('radio', { name: '深色', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(live.locator('svg')).toHaveClass(/lucide-brain/)
  await selectBasicSettingsSection(page, 'icons')
  await preview.scrollIntoViewIfNeeded()
  await expectReadableIconPreview(panel)
  await page.screenshot({ path: test.info().outputPath('icons-custom-dark.png') })
  const colorCache = await page.evaluate(() => localStorage.getItem('random-token-studio:appearance:v1'))
  await page.reload()
  await expect(page.locator('.workspace')).toBeVisible()
  const restored = await openIconSettings(page, mobile)
  await expect(restored.getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(restored.getByLabel('模块图标颜色', { exact: true })).toHaveValue('accent')
  await expect(restored.getByLabel('模块图标底形', { exact: true })).toHaveValue('plain')
  await expect(restored.getByLabel('生成模块图标', { exact: true })).toHaveValue('memory')
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-brain/)
  if (mobile) await expectTouchableIconFooter(restored)
  await restored.getByRole('button', { name: '恢复默认图标', exact: true }).click()
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-shuffle/)
  await expect(navigationIcon(page)).toHaveAttribute('data-icon-badge', DEFAULT_ICON_PREFERENCES.badge)
  await expect(restored.getByRole('button', { name: '恢复默认图标', exact: true })).toBeDisabled()
  expect(await page.evaluate((key) => localStorage.getItem(key), ICON_PREFERENCES_STORAGE_KEY)).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('random-token-studio:appearance:v1'))).toBe(colorCache)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await restored.getByLabel('图标预览').scrollIntoViewIfNeeded()
  await expectReadableIconPreview(restored)
  await page.screenshot({ path: test.info().outputPath('icons-restored.png') })
})

test('user icons follow other tabs while preserving pending choices and rapid reset', async ({ page, context, browserName }) => {
  const mobile = browserName === 'webkit'
  const other = await context.newPage()
  for (const current of [page, other]) {
    await current.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
    await current.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await openApp(current)
    await openIconSettings(current, mobile)
  }
  const panel = (current: Page) => current.getByRole('region', { name: '界面图标' })
  await panel(other).getByLabel('图标线条', { exact: true }).selectOption('strong')
  await panel(other).getByLabel('生成模块图标', { exact: true }).selectOption('memory')
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(panel(page).getByLabel('生成模块图标', { exact: true })).toHaveValue('memory')
  await expect(panel(page).getByRole('button', { name: '恢复默认图标', exact: true })).toBeEnabled()
  await panel(page).getByLabel('模块图标底形', { exact: true }).selectOption('circle')
  await panel(other).getByLabel('图标线条', { exact: true }).selectOption('fine')
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByRole('status')).toContainText('草稿已保留')
  await expect(panel(page).getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(panel(page).getByLabel('模块图标底形', { exact: true })).toHaveValue('circle')
  await expect(navigationIcon(page)).toHaveAttribute('data-icon-badge', 'soft-square')
  await panel(page).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByRole('status')).toContainText('图标已应用')
  await expect(panel(page).getByRole('status')).not.toContainText('其他页面')
  await expect(panel(other).getByLabel('模块图标底形', { exact: true })).toHaveValue('circle')
  await expect(panel(other).getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await panel(other).getByLabel('模块图标颜色', { exact: true }).selectOption('monochrome')
  // 不等待另一页面读取中间值，最终必须跟随最后一次恢复默认。
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await panel(other).getByRole('button', { name: '恢复默认图标', exact: true }).click()
  for (const current of [page, other]) {
    await expect(panel(current).getByLabel('图标线条', { exact: true })).toHaveValue(DEFAULT_ICON_PREFERENCES.weight)
    await expect(panel(current).getByLabel('生成模块图标', { exact: true })).toHaveValue('generator')
    await expect(panel(current).getByRole('button', { name: '应用图标', exact: true })).toBeDisabled()
    await expect(panel(current).getByRole('button', { name: '恢复默认图标', exact: true })).toBeDisabled()
    await expect(navigationIcon(current).locator('svg')).toHaveClass(/lucide-shuffle/)
  }
  await other.close()
})

test('user icons keep applied preferences and editable choices when storage writes fail', async ({ page, browserName }) => {
  const mobile = browserName === 'webkit'
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await openApp(page)
  const panel = await openIconSettings(page, mobile)
  await panel.getByLabel('图标线条', { exact: true }).selectOption('fine')
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  await attachIconStyleCheckpoint('icons-fine-applied-before-baseline', navigationIcon(page))
  await expect.poll(async () => Number.parseFloat((await iconSample(navigationIcon(page))).stroke)).toBe(1.6)
  const before = await iconSample(navigationIcon(page))
  const beforeCache = await page.evaluate((key) => localStorage.getItem(key), ICON_PREFERENCES_STORAGE_KEY)
  await panel.getByLabel('图标线条', { exact: true }).selectOption('strong')
  await panel.getByLabel('生成模块图标', { exact: true }).selectOption('memory')
  await page.evaluate((iconKey) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === iconKey && this.getItem('icon-test-full') === '1') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
    localStorage.setItem('icon-test-full', '1')
  }, ICON_PREFERENCES_STORAGE_KEY)
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('未能保存图标')
  await expect(panel.getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(panel.getByLabel('生成模块图标', { exact: true })).toHaveValue('memory')
  await expect(panel.getByRole('button', { name: '应用图标', exact: true })).toBeEnabled()
  expect(await iconSample(navigationIcon(page))).toEqual(before)
  expect(await page.evaluate((key) => localStorage.getItem(key), ICON_PREFERENCES_STORAGE_KEY)).toBe(beforeCache)
  await page.evaluate(() => localStorage.removeItem('icon-test-full'))
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('图标已应用')
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-brain/)
  await page.evaluate((iconKey) => {
    const read = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      if (key === iconKey) throw new DOMException('Denied', 'SecurityError')
      return read.call(this, key)
    }
  }, ICON_PREFERENCES_STORAGE_KEY)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-brain/)
  await expect(panel.getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(panel.getByRole('button', { name: '应用图标', exact: true })).toBeDisabled()
})

test('user icons retire converged drafts and stale save failures before following later tab changes', async ({ page, context, browserName }) => {
  const mobile = browserName === 'webkit'
  const other = await context.newPage()
  for (const current of [page, other]) {
    await current.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
    await current.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await openApp(current)
    await openIconSettings(current, mobile)
  }
  const panel = (current: Page) => current.getByRole('region', { name: '界面图标' })
  await panel(page).getByLabel('图标线条', { exact: true }).selectOption('fine')
  await page.evaluate((iconKey) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === iconKey) throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  }, ICON_PREFERENCES_STORAGE_KEY)
  await panel(page).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByRole('status')).toContainText('未能保存图标')
  await panel(other).getByLabel('图标线条', { exact: true }).selectOption('fine')
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByRole('button', { name: '应用图标', exact: true })).toBeDisabled()
  await panel(page).getByRole('status').scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('icons-converged-draft-status.png') })
  await test.info().attach('icons-converged-draft-status', { body: JSON.stringify({ status: await panel(page).getByRole('status').textContent(), draft: await panel(page).getByLabel('图标线条', { exact: true }).inputValue(), applied: await page.locator('html').getAttribute('data-icon-weight'), persisted: await page.evaluate((key) => localStorage.getItem(key), ICON_PREFERENCES_STORAGE_KEY) }), contentType: 'application/json' })
  // 另一页面已保存完全相同的草稿，旧错误与草稿身份都应结束，后续继续跟随共享偏好。
  await expect(panel(page).getByRole('status')).not.toContainText(/未能保存|草稿/)
  await panel(other).getByLabel('图标线条', { exact: true }).selectOption('strong')
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(panel(page).getByRole('button', { name: '应用图标', exact: true })).toBeDisabled()

  await panel(other).getByRole('button', { name: '恢复默认图标', exact: true }).click()
  await expect(panel(page).getByLabel('图标线条', { exact: true })).toHaveValue(DEFAULT_ICON_PREFERENCES.weight)
  await panel(page).getByLabel('图标线条', { exact: true }).selectOption('fine')
  await panel(other).getByLabel('图标线条', { exact: true }).selectOption('fine')
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByRole('button', { name: '应用图标', exact: true })).toBeDisabled()
  await expect(panel(page).getByRole('status')).not.toContainText(/未能保存|草稿/)
  await panel(other).getByLabel('图标线条', { exact: true }).selectOption('strong')
  await panel(other).getByRole('button', { name: '应用图标', exact: true }).click()
  await expect(panel(page).getByLabel('图标线条', { exact: true })).toHaveValue('strong')
  await expect(panel(page).getByRole('button', { name: '应用图标', exact: true })).toBeDisabled()
  await other.close()
})

test('user icons keep forward and backward keyboard targets visible in short settings dialogs', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  for (const viewport of [{ width: 1024, height: 600 }, { width: 568, height: 320 }, { width: 320, height: 360 }]) {
    const mobile = viewport.width < 781
    await page.setViewportSize(viewport)
    await openApp(page)
    const panel = await openIconSettings(page, mobile)
    await panel.getByLabel('图标线条', { exact: true }).selectOption('strong')
    const controls = panel.locator('select,button')
    const count = await controls.count()
    if (mobile) await expectTouchableIconFooter(panel)
    await controls.first().focus()
    // 实际按 Tab / Shift+Tab 验证滚动；直接 scrollIntoView 会掩盖焦点推进的问题。
    for (const direction of ['Tab', 'Shift+Tab']) {
      for (let step = 0; step < count; step += 1) {
        const index = direction === 'Tab' ? step : count - 1 - step
        const control = controls.nth(index)
        await expect(control).toBeFocused()
        await expect.poll(() => visibleControlGeometry(control)).toEqual({ complete: true, hit: true, overflow: 0 })
        if (step < count - 1) await page.keyboard.press(direction)
      }
    }
    await page.screenshot({ path: test.info().outputPath(`icons-keyboard-${viewport.width}x${viewport.height}.png`) })
    const close = page.getByRole('button', { name: '关闭系统设置', exact: true })
    await close.focus()
    await expect.poll(() => visibleControlGeometry(close)).toEqual({ complete: true, hit: true, overflow: 0 })
    await close.press('Enter')
    await expect(panel).toHaveCount(0)
  }
})

test('user icons retain a distinct current page and keyboard focus in forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport)
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ version: 1, weight: 'fine', tone: 'monochrome', badge: 'plain', symbols: {} })), ICON_PREFERENCES_STORAGE_KEY)
    await openApp(page)
    const navigation = viewport.width < 781 ? page.locator('.mobile-tab-bar') : page.getByRole('navigation', { name: '工作区模块', exact: true })
    const selected = navigation.locator('[aria-current="page"]').first()
    const idle = navigation.locator('.module-nav-row:not([aria-current]):visible, .mobile-nav-item:not([aria-current]):visible').first()
    await page.locator('.content-pane').click({ position: { x: 5, y: 5 } })
    await expect(selected).toHaveCSS('outline-style', 'solid')
    await expect(selected).toHaveCSS('outline-width', '2px')
    await expect(selected).toHaveCSS('outline-offset', '-2px')
    await expect(idle).toHaveCSS('outline-style', 'none')
    await page.screenshot({ path: test.info().outputPath(`icons-forced-current-page-${viewport.width}.png`) })
    await page.keyboard.press('Tab')
    await idle.focus()
    await expect(idle).toHaveCSS('outline-width', '3px')
    await expect(idle).toHaveCSS('outline-offset', '2px')
    await expect(selected).toHaveCSS('outline-width', '2px')
  }
})

test('user icons reject invalid stored records and cold-start safely when storage is denied', async ({ page, context, browserName }) => {
  const mobile = browserName === 'webkit'
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await openApp(page)
  const panel = await openIconSettings(page, mobile)
  await panel.getByLabel('图标线条', { exact: true }).selectOption('fine')
  await panel.getByLabel('生成模块图标', { exact: true }).selectOption('memory')
  await panel.getByRole('button', { name: '应用图标', exact: true }).click()
  const valid = await page.evaluate((key) => localStorage.getItem(key), ICON_PREFERENCES_STORAGE_KEY)
  const record = JSON.parse(valid!) as Record<string, unknown>
  const other = await context.newPage()
  await openApp(other)
  const invalid = ['{bad-json', JSON.stringify({ ...record, version: 99 }), JSON.stringify({ ...record, weight: 'unsupported' }), JSON.stringify({ ...record, tone: 'url(invalid)' }), JSON.stringify({ ...record, symbols: { generator: 'unknown' } }), JSON.stringify({ ...record, symbols: { unknown: 'memory' } }), JSON.stringify({ ...record, symbols: [] }), JSON.stringify({ ...record, padding: 'x'.repeat(10000) })]
  for (const cached of invalid) {
    await other.evaluate(({ key, cached }) => localStorage.setItem(key, cached), { key: ICON_PREFERENCES_STORAGE_KEY, cached: valid! })
    await expect(panel.getByLabel('图标线条', { exact: true })).toHaveValue('fine')
    await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-brain/)
    await other.evaluate(({ key, cached }) => localStorage.setItem(key, cached), { key: ICON_PREFERENCES_STORAGE_KEY, cached })
    await expect(panel.getByLabel('图标线条', { exact: true })).toHaveValue(DEFAULT_ICON_PREFERENCES.weight)
    await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-shuffle/)
    await expect(panel.getByRole('button', { name: '恢复默认图标', exact: true })).toBeDisabled()
  }
  await page.reload()
  await expect(page.locator('.workspace')).toBeVisible()
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-shuffle/)
  await other.evaluate(({ key, cached }) => localStorage.setItem(key, cached), { key: ICON_PREFERENCES_STORAGE_KEY, cached: valid! })
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-brain/)
  await page.addInitScript((iconKey) => {
    const read = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      if (key === iconKey) throw new DOMException('Denied', 'SecurityError')
      return read.call(this, key)
    }
  }, ICON_PREFERENCES_STORAGE_KEY)
  await page.reload()
  await expect(page.locator('.workspace')).toBeVisible()
  const denied = await openIconSettings(page, mobile)
  await expect(denied.getByLabel('图标线条', { exact: true })).toHaveValue(DEFAULT_ICON_PREFERENCES.weight)
  await expect(navigationIcon(page).locator('svg')).toHaveClass(/lucide-shuffle/)
  expect(errors).toEqual([])
  await other.close()
})

test('user appearance reconciles a preference change before its mount subscription', async ({ page, browserName }) => {
  const mobile = browserName === 'webkit'
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await openApp(page)
  const colors = APPEARANCE_PRESETS.find((preset) => preset.id === 'forest')!.colors!
  const appearance = { version: 1, colors, tokens: createAppearanceTokens(colors) }
  // 在面板已读取默认值、尚未注册监听时更新偏好；通知先发出，初始同步必须补回这个间隙。
  await page.evaluate((stored) => {
    const change = 'random-token-studio:appearance-change'
    const key = 'random-token-studio:appearance:v1'
    const register = window.addEventListener.bind(window)
    let injected = false
    let notifications = 0
    register(change, () => { document.documentElement.dataset.testAppearanceMountNotifications = String(++notifications) })
    Object.defineProperty(window, 'addEventListener', { configurable: true, value: (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === change && !injected) {
        injected = true
        const serialized = JSON.stringify(stored)
        localStorage.setItem(key, serialized)
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: serialized, storageArea: localStorage }))
      }
      register(type, listener, options)
    } })
  }, appearance)
  if (mobile) {
    await page.locator('[data-mobile-tab-value="more"]').click()
    await page.getByRole('button', { name: /^设置/ }).click()
  } else await page.getByLabel('打开设置').click()
  const panel = page.getByRole('region', { name: '界面配色' })
  await expect(page.locator('html')).toHaveAttribute('data-test-appearance-mount-notifications', '1')
  await expect(panel.getByLabel('配色方案', { exact: true })).toHaveValue('forest')
  await expect(panel.getByLabel('主操作色十六进制')).toHaveValue(colors.action)
  await expect(panel.getByRole('button', { name: '应用配色', exact: true })).toBeDisabled()
  await expect(panel.getByRole('button', { name: '恢复默认配色', exact: true })).toBeEnabled()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--user-appearance-action-primary'))).toBe(appearance.tokens['--user-appearance-action-primary-light'])
})

test('user appearance follows other tabs without replacing pending or invalid drafts', async ({ page, context, browserName }) => {
  const mobile = browserName === 'webkit'
  const other = await context.newPage()
  const panel = (current: Page) => current.getByRole('region', { name: '界面配色' })
  const action = (current: Page) => current.evaluate(() => document.documentElement.style.getPropertyValue('--user-appearance-action-primary'))
  const previewBackground = async () => {
    // 多页切换后的鼠标可能留在预览上；先退出 hover，再比较草稿的静态填充色。
    await other.mouse.move(0, 0)
    return panel(other).getByLabel('配色预览').locator('.primary').evaluate((element) => getComputedStyle(element).backgroundColor)
  }
  for (const current of [page, other]) {
    await current.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
    await current.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await openApp(current)
    if (mobile) {
      await current.locator('[data-mobile-tab-value="more"]').click()
      await current.getByRole('button', { name: /^设置/ }).click()
    } else await current.getByLabel('打开设置').click()
    await expect(panel(current)).toBeVisible()
  }
  await panel(other).getByLabel('配色方案', { exact: true }).selectOption('forest')
  await panel(other).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(page).getByLabel('配色方案', { exact: true })).toHaveValue('forest')
  await expect(panel(page).getByRole('button', { name: '恢复默认配色', exact: true })).toBeEnabled()
  await expect(panel(page).getByRole('button', { name: '应用配色', exact: true })).toBeDisabled()
  await expect.poll(() => action(page)).toBe(await action(other))

  await panel(page).getByLabel('主操作色十六进制').fill('#ABC')
  await panel(other).getByLabel('配色方案', { exact: true }).selectOption('plum')
  await panel(other).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(page).getByRole('status')).toContainText('草稿已保留')
  await expect(panel(page).getByLabel('主操作色十六进制')).toHaveValue('#ABC')
  await expect(panel(page).getByLabel('配色方案', { exact: true })).toHaveValue('custom')
  await expect(panel(page).getByRole('button', { name: '应用配色', exact: true })).toBeEnabled()
  await panel(page).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(page).getByRole('status')).toContainText('配色已应用')
  await expect(panel(other).getByLabel('主操作色十六进制')).toHaveValue('#aabbcc')
  await expect(panel(other).getByLabel('配色方案', { exact: true })).toHaveValue('custom')

  // 以已应用令牌验证终态，避免 WebKit 的继承颜色转场把中间帧记录为预期颜色。
  const previousPreview = await other.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.backgroundColor = document.documentElement.style.getPropertyValue('--user-appearance-action-primary')
    document.body.append(probe)
    const color = getComputedStyle(probe).backgroundColor
    probe.remove()
    return color
  })
  await expect.poll(previewBackground).toBe(previousPreview)
  await panel(other).getByLabel('主操作色十六进制').fill('#')
  await expect(panel(other).getByRole('status')).toContainText('最近有效的预览')
  await expect(panel(other).getByLabel('主操作色十六进制')).toHaveAttribute('aria-invalid', 'true')
  await expect.poll(previewBackground).toBe(previousPreview)
  await panel(page).getByLabel('配色方案', { exact: true }).selectOption('ocean')
  await panel(page).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(other).getByRole('status')).toContainText('草稿已保留')
  await expect(panel(other).getByRole('status')).toContainText('#RGB')
  await expect(panel(other).getByLabel('主操作色十六进制')).toHaveValue('#')
  await expect(panel(other).getByRole('button', { name: '应用配色', exact: true })).toBeDisabled()
  await expect.poll(previewBackground).toBe(previousPreview)

  await panel(other).getByLabel('配色方案', { exact: true }).selectOption('ocean')
  // 两次真实操作之间不等待另一页同步，检查最终状态仍跟随最后一次恢复。
  await panel(page).getByLabel('配色方案', { exact: true }).selectOption('graphite')
  await panel(page).getByRole('button', { name: '应用配色', exact: true }).click()
  await panel(page).getByRole('button', { name: '恢复默认配色', exact: true }).click()
  for (const current of [page, other]) {
    await expect(panel(current).getByLabel('配色方案', { exact: true })).toHaveValue('default')
    await expect(panel(current).getByRole('button', { name: '恢复默认配色', exact: true })).toBeDisabled()
    await expect.poll(() => action(current)).toBe('')
    expect(await current.evaluate(() => localStorage.getItem('random-token-studio:appearance:v1'))).toBeNull()
  }
  await other.close()
})

test('user appearance retires same-value drafts and stale failures after another tab saves', async ({ page, context, browserName }) => {
  const mobile = browserName === 'webkit'
  const other = await context.newPage()
  for (const current of [page, other]) {
    await current.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
    await current.emulateMedia({ reducedMotion: 'reduce' })
    await openApp(current)
    await openBasicSettings(current, mobile, 'appearance')
  }
  const panel = (current: Page) => current.getByRole('region', { name: '界面配色' })
  await panel(page).getByLabel('配色方案', { exact: true }).selectOption('forest')
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'random-token-studio:appearance:v1') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await panel(page).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(page).getByRole('status')).toContainText('未能保存配色')
  await panel(other).getByLabel('配色方案', { exact: true }).selectOption('forest')
  await panel(other).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(page).getByRole('button', { name: '应用配色', exact: true })).toBeDisabled()
  await expect(panel(page).getByRole('status')).not.toContainText(/未能保存|草稿/)
  await panel(other).getByLabel('配色方案', { exact: true }).selectOption('plum')
  await panel(other).getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel(page).getByLabel('配色方案', { exact: true })).toHaveValue('plum')
  await other.close()
})

test('user appearance keeps applied colors and editable draft when browser storage is full', async ({ page, browserName }) => {
  const mobile = browserName === 'webkit'
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await openApp(page)
  if (mobile) {
    await page.locator('[data-mobile-tab-value="more"]').click()
    await page.getByRole('button', { name: /^设置/ }).click()
  } else await page.getByLabel('打开设置').click()
  const panel = page.getByRole('region', { name: '界面配色' })
  await panel.getByLabel('配色方案', { exact: true }).selectOption('forest')
  await panel.getByRole('button', { name: '应用配色', exact: true }).click()
  const previous = await page.evaluate(() => ({
    action: document.documentElement.style.getPropertyValue('--user-appearance-action-primary'),
    stored: localStorage.getItem('random-token-studio:appearance:v1'),
  }))
  await panel.getByLabel('配色方案', { exact: true }).selectOption('plum')
  // 只令本功能的真实 Storage 写入失败，页面其余偏好与 fixture 继续正常工作。
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'random-token-studio:appearance:v1' && this.getItem('appearance-test-full') === '1') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
    localStorage.setItem('appearance-test-full', '1')
  })
  await panel.getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('未能保存配色')
  await expect(panel.getByLabel('配色方案', { exact: true })).toHaveValue('plum')
  await expect(panel.getByRole('button', { name: '应用配色', exact: true })).toBeEnabled()
  expect(await page.evaluate(() => ({
    action: document.documentElement.style.getPropertyValue('--user-appearance-action-primary'),
    stored: localStorage.getItem('random-token-studio:appearance:v1'),
  }))).toEqual(previous)
  await page.evaluate(() => localStorage.removeItem('appearance-test-full'))
  await panel.getByRole('button', { name: '应用配色', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('配色已应用')
  await expect(panel.getByRole('button', { name: '应用配色', exact: true })).toBeDisabled()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--user-appearance-action-primary'))).not.toBe(previous.action)
})

test('user appearance supports preview, custom colors, theme switching, reload and reset', async ({ page, browserName }) => {
  const mobile = browserName === 'webkit'
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const data = appData()
  data.settings.theme = 'light'
  await openApp(page, data)
  // 此测试的主题设置需实际保存，不能让 fixture 返回旧设置掩盖手动与系统外观的冲突。
  await page.route('**/api/save_app_settings', async (route) => {
    Object.assign(data.settings, route.request().postDataJSON().settings)
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  const openSettings = async () => {
    if (mobile) {
      await page.locator('[data-mobile-tab-value="more"]').click()
      await page.getByRole('button', { name: /^设置/ }).click()
    } else await page.getByLabel('打开设置').click()
    await expect(page.getByRole('dialog', { name: '系统设置' })).toBeVisible()
  }
  await openSettings()
  const panel = page.getByRole('region', { name: '界面配色' })
  const preview = panel.getByLabel('配色预览').locator('.primary')
  const previewColor = () => preview.evaluate((element) => getComputedStyle(element).backgroundColor)
  const defaultAction = await page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.backgroundColor = 'var(--semantic-action-primary)'
    document.body.append(probe)
    const color = getComputedStyle(probe).backgroundColor
    probe.remove()
    return color
  })
  await expect.poll(previewColor).toBe(defaultAction)
  await panel.getByLabel('配色方案', { exact: true }).selectOption('forest')
  const action = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--user-appearance-action-primary'))
  expect(await action()).toBe('')
  await expect.poll(previewColor).not.toBe(defaultAction)
  await panel.getByRole('button', { name: '应用配色', exact: true }).click()
  await expect.poll(action).not.toBe('')
  const light = await action()
  const revision = await page.locator('html').getAttribute('data-appearance-revision')
  // 默认预览使用产品默认令牌，不能继承已应用的自定义配色或保留旧品牌色。
  await panel.getByLabel('配色方案', { exact: true }).selectOption('default')
  await expect.poll(previewColor).toBe(defaultAction)
  expect(await action()).toBe(light)
  await expect(page.locator('html')).toHaveAttribute('data-appearance-revision', revision!)
  await panel.getByLabel('配色方案', { exact: true }).selectOption('forest')
  await panel.getByLabel('主操作色十六进制').fill('#xyz')
  await expect(panel.getByRole('button', { name: '应用配色', exact: true })).toBeDisabled()
  await expect(panel.getByRole('status')).toContainText('#RGB')
  expect(await action()).toBe(light)
  await panel.getByLabel('主操作色十六进制').fill('#fff')
  await panel.getByLabel('选中强调色十六进制').fill('#000')
  await panel.getByRole('button', { name: '应用配色', exact: true }).click()
  await expect.poll(() => page.locator('html').getAttribute('data-appearance-revision')).not.toBe(revision)
  const customLight = await action()
  await preview.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('appearance-custom-light.png') })
  await selectBasicSettingsSection(page, 'theme')
  await page.getByRole('radio', { name: '深色', exact: true }).click()
  await selectBasicSettingsSection(page, 'appearance')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(action).not.toBe(customLight)
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((meta) => meta.content).every((value) => value === document.documentElement.style.getPropertyValue('--user-appearance-canvas')))).toBe(true)
  const dark = await action()
  if (mobile) {
    const sizes = await panel.locator('button,input,select').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height))
    expect(sizes.every((height) => height >= 44)).toBe(true)
  }
  await preview.scrollIntoViewIfNeeded()
  const appearanceAudit = await new AxeBuilder({ page }).include('[aria-label="界面配色"]').withRules(['color-contrast', 'label']).analyze()
  expect(appearanceAudit.violations).toEqual([])
  await page.screenshot({ path: test.info().outputPath('appearance-custom-dark.png') })
  await page.reload()
  await expect(page.locator('.workspace')).toBeVisible()
  await expect.poll(action).toBe(dark)
  await openSettings()
  await expect(panel.getByLabel('配色方案', { exact: true })).toHaveValue('custom')
  await expect(panel.getByLabel('主操作色十六进制')).toHaveValue('#ffffff')
  await panel.getByRole('button', { name: '恢复默认配色', exact: true }).click()
  await expect.poll(action).toBe('')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('random-token-studio:appearance:v1'))).toBeNull()
  await expect(panel.getByLabel('配色方案', { exact: true })).toHaveValue('default')
  await panel.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('appearance-restored.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  if (mobile) {
    const sizes = await panel.locator('button,input,select').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height))
    expect(sizes.every((height) => height >= 44)).toBe(true)
  }
})

test('user appearance restores the access gate before full tokens load without changing its colors afterward', async ({ page }) => {
  const colors = { action: '#75519a', selection: '#905a82', tint: '#95869e' }
  const cached = { version: 1, colors, tokens: createAppearanceTokens(colors) }
  const themeTokens = readFileSync('src/styles/apple-tokens.css', 'utf8')
  await page.route('**/api/access_status', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: true, authenticated: false }) }))
  const sample = () => page.evaluate(() => Object.fromEntries(['.access-gate-shell', '.access-gate-card', '.access-gate-input', '.access-gate-submit'].map((selector) => {
    const style = getComputedStyle(document.querySelector(selector)!)
    return [selector, { color: style.color, background: style.backgroundColor, border: style.borderColor }]
  })))
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light', reducedMotion: 'reduce' })
    await page.addInitScript(({ cached, theme }) => {
      localStorage.setItem('random-token-studio:appearance:v1', JSON.stringify(cached))
      localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify(theme))
    }, { cached, theme })
    await page.goto('/')
    await page.locator('.access-gate-input').fill('fixture')
    const before = await sample()
    await page.addStyleTag({ content: themeTokens })
    expect(await sample()).toEqual(before)
  }
})

test('desktop category counts stay readable in both themes, increased contrast and custom palettes', async ({ page }, testInfo) => {
  test.skip(Boolean(testInfo.project.use.isMobile), 'desktop colour regression')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApp(page)
  await page.locator('[data-workspace-module="exam"]').click()
  const counter = page.locator('.exam-category-strip > .active > small')
  await expect(counter).toBeVisible()
  const colors = [null, APPEARANCE_PRESETS.find((preset) => preset.id === 'forest')!.colors, { action: '#ffffff', selection: '#000000', tint: '#00ff00' }]
  for (const palette of colors) {
    await page.evaluate((record) => {
      const key = 'random-token-studio:appearance:v1'
      if (record) localStorage.setItem(key, JSON.stringify(record))
      else localStorage.removeItem(key)
      window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }))
    }, palette ? { version: 1, colors: palette, tokens: createAppearanceTokens(palette) } : null)
    for (const colorScheme of ['dark', 'light'] as const) {
      for (const contrast of ['no-preference', 'more'] as const) {
        await page.emulateMedia({ colorScheme, contrast })
        // 背景与前景完成真实转场后再做文字对比度检查，避免采到中间色。
        await counter.evaluate(async (element) => {
          void getComputedStyle(element).color
          const animations = [element, element.parentElement!].flatMap((target) => target.getAnimations())
          await Promise.all(animations.filter((animation) => animation.playState === 'running' && animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined)))
        })
        const result = await new AxeBuilder({ page }).include('.exam-category-strip').withRules(['color-contrast']).analyze()
        expect(result.violations, `${colorScheme}/${contrast}/${JSON.stringify(palette)}`).toEqual([])
      }
    }
  }
})

test.describe('native visual acceptance', () => {
  test('access gate keeps semantic colors and visible focus before the full theme loads', async ({ page, browserName }) => {
    await page.route('**/api/access_status', (route) => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ required: true, authenticated: false }),
    }))
    await page.route('**/api/verify_access', (route) => route.fulfill({
      status: 401, contentType: 'application/json', body: JSON.stringify({ error: '访问密码不正确' }),
    }))
    const tokens = readFileSync(new URL('../../src/styles/apple-tokens.css', import.meta.url), 'utf8')
    const colors = () => page.evaluate(() => {
      const sample = (selector: string, pseudo?: string) => {
        const style = getComputedStyle(document.querySelector(selector)!, pseudo)
        return { color: style.color, background: style.backgroundColor, border: style.borderColor }
      }
      return {
        canvas: sample('.access-gate-shell'), card: sample('.access-gate-card'),
        label: sample('.access-gate-field label'), hint: sample('.access-gate-help p'),
        input: sample('.access-gate-input'), placeholder: sample('.access-gate-input', '::placeholder'),
        action: sample('.access-gate-submit'), notice: sample('.access-gate-notice'),
      }
    })
    // 首屏不加载完整主题；对照其延迟到达前后的实际像素颜色，防止兜底色板再次漂移。
    for (const theme of ['light', 'dark'] as const) {
      for (const contrast of ['no-preference', 'more'] as const) {
        await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light', contrast, reducedMotion: 'reduce' })
        await page.goto('/')
        const input = page.locator('.access-gate-input')
        const action = page.locator('.access-gate-submit')
        await expect(input).toBeVisible()
        await page.evaluate((value) => document.documentElement.dataset.theme = value, theme)
        await input.fill('incorrect-password')
        await action.click()
        await expect(page.locator('.access-gate-notice')).toHaveText('访问密码不正确')
        await expect(input).toHaveValue('incorrect-password')
        await input.fill('')
        await expect(action).toBeDisabled()
        const disabledBefore = await action.evaluate((element) => {
          const style = getComputedStyle(element)
          return { color: style.color, background: style.backgroundColor, opacity: style.opacity }
        })
        await input.fill('incorrect-password')
        // 真实移开指针，避免触屏模拟残留的 :hover 在样式重算时才生效。
        await input.click()
        await expect(input).toHaveCSS('outline-style', 'solid')
        await expect(input).toHaveCSS('box-shadow', 'none')
        const before = await colors()
        await page.addStyleTag({ content: tokens })
        expect(await colors(), `${theme}/${contrast}: delayed theme must preserve colors`).toEqual(before)
        await input.fill('')
        expect(await action.evaluate((element) => {
          const style = getComputedStyle(element)
          return { color: style.color, background: style.backgroundColor, opacity: style.opacity }
        })).toEqual(disabledBefore)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
      }
    }
    if (browserName === 'chromium') {
      await page.emulateMedia({ forcedColors: 'active' })
      await page.locator('.access-gate-input').fill('password')
      await page.locator('.access-gate-input').focus()
      await page.keyboard.press('Tab')
      await expect(page.locator('.access-gate-submit')).toBeFocused()
      await expect(page.locator('.access-gate-submit')).toHaveCSS('outline-style', 'solid')
      await expect(page.locator('.access-gate-submit')).toHaveCSS('border-top-width', '1px')
    }
  })

  test('mobile current navigation and background focus use their shared semantic roles', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)
    for (const theme of ['light', 'dark'] as const) {
      for (const contrast of ['no-preference', 'more'] as const) {
        await page.emulateMedia({ colorScheme: theme, contrast, reducedMotion: 'reduce' })
        await page.evaluate((value) => document.documentElement.dataset.theme = value, theme)
        const current = page.locator('.mobile-tab-bar .mobile-nav-item[aria-current="page"]')
        await expect(current).toBeVisible()
        const colors = await current.evaluate((element) => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--apple-selected)'
          probe.style.background = 'var(--apple-selection-soft)'
          element.append(probe)
          const actual = getComputedStyle(element)
          const expected = getComputedStyle(probe)
          const result = { actual: [actual.color, actual.backgroundColor], expected: [expected.color, expected.backgroundColor] }
          probe.remove()
          return result
        })
        await expect(current).toHaveCSS('color', colors.expected[0])
        await expect(current).toHaveCSS('background-color', colors.expected[1])
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByLabel('打开设置').click()
    await page.getByRole('radio', { name: '个性化', exact: true }).click()
    const preview = page.locator('.background-workspace-thumb-button').first()
    await expect(preview).toBeVisible()
    // 先用真实键盘进入导航，再聚焦预览；鼠标打开设置后 focus() 本身不会启用 :focus-visible。
    await page.keyboard.press('Tab')
    await preview.focus()
    await expect(preview).toBeFocused()
    expect(await preview.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    const focus = await preview.evaluate((element) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--semantic-focus-ring)'
      element.append(probe)
      const style = getComputedStyle(element)
      const result = { actual: style.outlineColor, expected: getComputedStyle(probe).color, width: style.outlineWidth }
      probe.remove()
      return result
    })
    // 背景样式按需到达，等待真实颜色与几何生效后验收。
    await expect(preview).toHaveCSS('outline-color', focus.expected)
    await expect(preview).toHaveCSS('outline-width', '2px')
  })

  test('color contrast remains readable in light and dark with increased contrast', async ({ page }) => {
    await openApp(page)

    for (const colorScheme of ['light', 'dark'] as const) {
      for (const contrast of ['no-preference', 'more'] as const) {
        await page.emulateMedia({ colorScheme, contrast, reducedMotion: 'reduce' })
        await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), colorScheme)
        const report = await page.evaluate(() => {
          // 用浏览器解析 light-dark/color-mix；透明文字与底板逐层合成，不能直接比较 token 字面量。
          const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
          context.canvas.width = context.canvas.height = 1
          const rgba = (color: string) => {
            context.clearRect(0, 0, 1, 1)
            context.fillStyle = color
            context.fillRect(0, 0, 1, 1)
            return [...context.getImageData(0, 0, 1, 1).data].map((channel) => channel / 255)
          }
          const composite = (foreground: number[], background: number[]) => foreground.slice(0, 3)
            .map((channel, index) => channel * foreground[3] + background[index] * (1 - foreground[3])).concat(1)
          const luminance = (color: number[]) => color.slice(0, 3)
            .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
            .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
          const ratio = (foreground: number[], background: number[]) => {
            const first = luminance(composite(foreground, background))
            const second = luminance(background)
            return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
          }
          const probe = document.createElement('div')
          probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none'
          probe.style.setProperty('transition', 'none', 'important')
          document.body.append(probe)
          const token = (name: string) => {
            probe.style.color = `var(--semantic-${name})`
            return rgba(getComputedStyle(probe).color)
          }
          const surface = token('surface')
          const checks: Array<{ label: string; ratio: number; minimum: number }> = []
          const check = (label: string, foreground: number[], background: number[], minimum = 4.5) => {
            checks.push({ label, ratio: ratio(foreground, background), minimum })
          }
          for (const background of ['canvas', 'surface', 'surface-muted']) {
            const resolved = token(background)
            for (const foreground of ['text-primary', 'text-secondary', 'text-tertiary', 'action-on-soft', 'status-info', 'status-success', 'status-warning', 'destructive']) {
              check(`${foreground} on ${background}`, token(foreground), resolved)
            }
            check(`focus on ${background}`, token('focus-ring'), resolved, 3)
          }
          for (const state of ['primary', 'hover', 'pressed']) {
            check(`primary action ${state}`, token('text-on-action'), token(`action-${state}`))
          }
          for (const state of ['info', 'success', 'warning', 'danger']) {
            check(`${state} status on tinted surface`, token(`status-${state}`), composite(token(`status-${state}-bg`), surface))
          }
          check('selected segment text', token('text-primary'), token('segment-thumb'))
          const photoGlass = composite(token('immersive-surface'), [1, 1, 1, 1])
          for (const foreground of ['immersive-text', 'immersive-text-secondary', 'immersive-text-tertiary', 'immersive-text-quaternary']) {
            check(`${foreground} over a bright photo`, token(foreground), photoGlass)
          }
          // 真实组件选择器：展开原文链接与完成步骤曾把按钮填充色/白字套到另一种背景上。
          probe.innerHTML = '<button class="result-expand-button">查看原文</button><ol class="document-import-stages"><li data-state="complete"><span>3</span></li></ol><input class="native-input" />'
          const link = getComputedStyle(probe.querySelector('button')!)
          const complete = getComputedStyle(probe.querySelector('li > span')!)
          check('result expand link', rgba(link.color), surface)
          check('completed import step', rgba(complete.color), composite(rgba(complete.backgroundColor), surface))
          const input = probe.querySelector('input')!
          input.style.setProperty('transition', 'none', 'important')
          probe.style.visibility = 'visible'
          input.focus({ preventScroll: true })
          // 双层焦点环先绘制与底板同色的间隔，再绘制外侧焦点色；验收外环而非留白。
          const focusColor = getComputedStyle(input).boxShadow.match(/(?:rgba?\([^)]*\)|color\([^)]*\))/g)?.at(-1)
          if (focusColor) check('visible input focus ring', rgba(focusColor), surface, 3)
          else checks.push({ label: 'visible input focus ring', ratio: 0, minimum: 3 })
          probe.remove()
          return checks
        })
        for (const check of report) {
          expect.soft(check.ratio, `${colorScheme}/${contrast}: ${check.label}`).toBeGreaterThanOrEqual(check.minimum)
        }
      }
    }
  })

  test('forced colors preserve checked controls and keyboard focus', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit 不模拟 forced-colors 系统调色板。')
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
    await openApp(page)
    const report = await page.evaluate(() => {
      const fixture = document.createElement('div')
      fixture.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none'
      fixture.innerHTML = '<input class="native-input" /><input class="native-checkbox-input" type="checkbox" checked /><label class="native-switch-control"><input class="native-switch-input" type="checkbox" checked /><span class="native-switch-track"></span></label><span data-canvas style="background:Canvas"></span>'
      document.body.append(fixture)
      const focus = [...fixture.querySelectorAll('input')].map((input) => {
        input.focus({ preventScroll: true })
        const indicator = input.classList.contains('native-switch-input') ? input.nextElementSibling! : input
        const style = getComputedStyle(indicator)
        return { control: input.className, outline: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) }
      })
      const checkbox = getComputedStyle(fixture.querySelector('.native-checkbox-input')!)
      const canvas = getComputedStyle(fixture.querySelector('[data-canvas]')!).backgroundColor
      const checkedShapeVisible = checkbox.appearance !== 'none'
        || (checkbox.forcedColorAdjust === 'none' && checkbox.backgroundColor !== canvas)
      fixture.remove()
      return { focus, checkedShapeVisible }
    })
    for (const control of report.focus) {
      expect.soft(control.outline, control.control).not.toBe('none')
      expect.soft(control.width, control.control).toBeGreaterThanOrEqual(2)
    }
    expect(report.checkedShapeVisible).toBe(true)
    // 按需加载的来源控件曾用 outline: 0 盖掉系统焦点，必须走真实组件交互验证。
    await openInspector(page)
    const source = page.locator('.generator-source-trigger')
    await expect(source).toBeVisible()
    await page.keyboard.press('Tab')
    await source.focus()
    await expect(source).toHaveCSS('outline-style', 'solid')
    await expect(source).toHaveCSS('outline-width', '3px')
    await source.press('Enter')
    const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    const library = dialog.getByRole('radio', { name: '素材库', exact: true })
    const smartView = dialog.getByRole('radio', { name: '智能集合', exact: true })
    await expect(library).toBeChecked()
    await library.press('ArrowRight')
    await expect(smartView).toBeChecked()
    await smartView.press('ArrowLeft')
    const search = page.locator('.generator-source-search input')
    await search.focus()
    await expect(search).toBeFocused()
    await expect(search).toHaveCSS('outline-style', 'solid')
    await expect(search).toHaveCSS('outline-width', '3px')
  })

  test('personalization background cards reflow inside narrow desktop settings columns', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 })
    await openApp(page)
    await page.getByLabel('打开设置').click()
    await page.getByRole('radio', { name: '个性化', exact: true }).click()
    const card = page.locator('.background-workspace-card.featured')
    await expect(card).toBeVisible()
    const geometry = await card.evaluate((element) => {
      const preview = element.firstElementChild!.getBoundingClientRect()
      const copy = element.lastElementChild!.getBoundingClientRect()
      const title = element.lastElementChild!.querySelector('strong')!.getBoundingClientRect()
      const description = element.lastElementChild!.querySelector('small')!.getBoundingClientRect()
      return { copyWidth: copy.width, inside: element.scrollWidth <= element.clientWidth + 1, stacked: copy.top >= preview.bottom, separated: description.top >= title.bottom }
    })
    expect(geometry.copyWidth).toBeGreaterThanOrEqual(180)
    expect(geometry.inside).toBe(true)
    expect(geometry.stacked).toBe(true)
    expect(geometry.separated).toBe(true)
  })

  test('Markdown code wraps long lines and keeps numbered baselines aligned', async ({ page }, testInfo) => {
    await page.setViewportSize(testInfo.project.use.isMobile ? { width: 390, height: 844 } : { width: 1280, height: 900 })
    const data = appData()
    data.items[0].value = ['# 代码展示', '```typescript', ...Array.from({ length: 8 }, (_, index) => `const value${index} = "${'long_token_'.repeat(14)}";`), '```'].join('\n')
    // 通过实际素材详情配置启用行号，检验正文列表样式是否污染代码行号。
    const configured = { ...data, groups: data.groups.map((group, index) => index ? group : { ...group, displayConfig: { markdown: { showLineNumbers: true, showCodeHeader: true } } }) }
    await mockApp(page, configured as typeof data)
    await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
    await page.goto('/')
    await page.locator('[data-material-group-id] .material-library-card-main').first().click()
    await page.locator('.material-library-dialog .material-display-button').first().click()
    const detail = page.locator('.material-detail-dialog')
    await detail.getByRole('radio', { name: 'Markdown', exact: true }).click()
    const code = detail.locator('.display-code-block').first()
    await expect(code.locator('.display-code-lines li')).toHaveCount(8)
    const offsets = await code.evaluate((element) => {
      const pre = element.querySelector('pre')!
      const firstY = pre.getBoundingClientRect().y + Number.parseFloat(getComputedStyle(pre).paddingTop)
      const lineHeight = Number.parseFloat(getComputedStyle(pre).lineHeight)
      return [...element.querySelectorAll('.display-code-lines li')].map((line, index) => Math.abs(line.getBoundingClientRect().y - firstY - index * lineHeight))
    })
    expect(Math.max(...offsets)).toBeLessThanOrEqual(0.5)
    const wrap = code.getByRole('button', { name: '自动换行', exact: true })
    await wrap.click()
    await expect.poll(() => code.locator('.display-code-body').evaluate((element) => element.querySelector('pre')!.getBoundingClientRect().width <= element.clientWidth + 1 && element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    expect(await code.getByRole('button', { name: '关闭自动换行', exact: true }).evaluate((element) => Number.parseFloat(getComputedStyle(element).borderTopLeftRadius))).toBeGreaterThan(0)
  })

  test('desktop code and tables remain readable and scroll from keyboard focus in both themes', async ({ page }, testInfo) => {
    test.skip(Boolean(testInfo.project.use.isMobile), 'desktop keyboard regression')
    await page.setViewportSize({ width: 1024, height: 768 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      const data = appData()
      data.settings.theme = theme
      const columns = Array.from({ length: 14 }, (_, index) => `字段 ${index + 1}`)
      data.items[0].value = [`| ${columns.join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, `| ${columns.map(() => 'LongUnbrokenToken').join(' | ')} |`, '', '```typescript', '// readable comment', ...Array.from({ length: 8 }, (_, index) => `const value${index} = "${'long_token_'.repeat(20)}";`), 'function validate(input: number) { return value0; }', '```'].join('\n')
      const configured = { ...data, groups: data.groups.map((group, index) => index ? group : { ...group, displayConfig: { markdown: { showLineNumbers: true, showCodeHeader: true } } }) }
      await mockApp(page, configured as typeof data)
      await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
      await page.goto('/')
      await page.locator('[data-material-group-id] .material-library-card-main').first().click()
      await page.locator('.material-library-dialog .material-display-button').first().click()
      const detail = page.locator('.material-detail-dialog')
      await detail.getByRole('radio', { name: 'Markdown', exact: true }).click()
      await expect(detail.locator('.display-code-block.highlighted')).toBeVisible()
      const table = detail.getByRole('region', { name: '表格', exact: true })
      await table.focus()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
      const code = detail.getByRole('region', { name: 'typescript 代码内容', exact: true })
      await code.focus()
      await expect(code).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => code.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
      await page.keyboard.press('ArrowLeft')
      await expect.poll(() => code.evaluate((element) => element.scrollLeft)).toBe(0)
      const audit = await new AxeBuilder({ page }).include('.display-code-block').withRules(['color-contrast', 'scrollable-region-focusable']).analyze()
      expect(audit.violations).toEqual([])
      expect(audit.incomplete).toEqual([])
      await detail.getByRole('button', { name: '自动换行', exact: true }).click()
      await expect.poll(() => code.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    }
  })

  for (const fullAvailable of [true, false]) {
    test(`visible result images request Retina resolution and preserve the thumbnail when full image is ${fullAvailable ? 'available' : 'missing'}`, async ({ page }, testInfo) => {
      await page.setViewportSize(testInfo.project.use.isMobile ? { width: 390, height: 844 } : { width: 1280, height: 900 })
      const data = appData()
      data.items[0].itemType = 'image'
      data.items[0].assetCount = 1
      data.items[0].title = '清晰度测试'
      await mockApp(page, data)
      let fullRequests = 0
      const asset = { id: 501, itemId: data.items[0].id, fileName: 'retina.png', mimeType: 'image/png', fileSize: 1024, sortOrder: 0, sourceMeta: null, dataUrl: null, url: '/pixel-full', thumbnailUrl: '/pixel-thumbnail' }
      const image = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width * 0.75}"><rect width="100%" height="100%" fill="white"/><text x="20" y="40" fill="black">Retina image</text></svg>`
      await page.route('**/pixel-thumbnail', (route) => route.fulfill({ contentType: 'image/svg+xml', body: image(360) }))
      await page.route('**/pixel-full', (route) => {
        fullRequests += 1
        return route.fulfill({ status: fullAvailable ? 200 : 404, contentType: 'image/svg+xml', body: fullAvailable ? image(1600) : '' })
      })
      await page.route('**/api/get_material_detail', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ item: data.items[0], assets: [asset] }) }))
      await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
      await page.goto('/')
      await page.locator('[data-material-group-id] .material-library-card-main').first().click()
      await page.locator('.material-library-dialog .material-display-button').first().click()
      const preview = page.locator('.material-detail-dialog .media-result-image-button img')
      await preview.scrollIntoViewIfNeeded()
      await expect.poll(() => fullRequests).toBe(1)
      await expect.poll(() => preview.evaluate((element: HTMLImageElement) => element.complete ? element.naturalWidth : 0)).toBe(fullAvailable ? 1600 : 360)
      await expect(preview).toHaveAttribute('src', fullAvailable ? '/pixel-full' : '/pixel-thumbnail')
      await expect(page.locator('.material-detail-dialog .material-image-missing')).toHaveCount(0)
    })
  }

  for (const viewport of [
    { width: 320, height: 568, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
    { width: 820, height: 1180, theme: 'light' },
    { width: 844, height: 390, theme: 'dark' },
  ] as const) {
    test(`learning fields keep their selected text inside the grid at ${viewport.width}px`, async ({ page }, testInfo) => {
      test.skip(!testInfo.project.use.isMobile, 'touch layout regression')
      await page.setViewportSize(viewport)
      await page.emulateMedia({ colorScheme: viewport.theme, reducedMotion: 'reduce' })
      const data = appData()
      data.settings.theme = viewport.theme
      await openApp(page, data)
      const navigation = await page.locator('.mobile-nav').isVisible()
        ? page.locator('.mobile-nav') : page.locator('.workspace-module-nav')
      await navigation.getByRole('button', { name: /学习/ }).click()
      await page.getByRole('radio', { name: '进展', exact: true }).click()
      await page.getByRole('button', { name: /^复习设置/ }).click()
      const configuration = page.getByRole('dialog', { name: '复习设置', exact: true })
      const fields = configuration.locator('.memory-config-fields')
      await fields.scrollIntoViewIfNeeded()
      // 按实际容器宽度验证自然换列，避免只检查页面被 overflow 隐藏后的边界。
      await expect.poll(() => fields.evaluate((grid) => {
        const select = grid.querySelector<HTMLSelectElement>('select')!
        return select.getBoundingClientRect().width >= Math.min(240, grid.clientWidth) - 1
          && grid.scrollWidth <= grid.clientWidth + 1
      })).toBe(true)
      const menu = fields.locator('select').first()
      const menuAppearance = await menu.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        arrow: getComputedStyle(element.parentElement!, '::after').content,
        arrowDisplay: getComputedStyle(element.parentElement!, '::after').display,
      }))
      expect(menuAppearance.height).toBeGreaterThanOrEqual(44)
      expect(menuAppearance.fontSize).toBeGreaterThanOrEqual(16)
      // 原生弹出选择行为保留，移动端箭头随主题绘制。
      expect(menuAppearance.arrow).toBe('""')
      expect(menuAppearance.arrowDisplay).not.toBe('none')
      // 设置入口改成独立弹窗后，原有维护动作和算法模板仍需可达；试点不触发系统通知。
      for (const name of ['开启系统通知', '稍后提醒', '旧历史加入学习', '撤销最近反馈', '重算记忆权重', '导出复习结果']) {
        await configuration.getByRole('button', { name, exact: true }).click({ trial: true })
      }
      await configuration.getByRole('button', { name: '复习规则', exact: true }).click()
      const rules = page.getByRole('dialog', { name: '复习规则', exact: true })
      await expect(rules.getByRole('combobox', { name: '复习算法', exact: true })).toBeVisible()
      await expect(rules.getByRole('combobox', { name: '目标记忆率', exact: true })).toBeVisible()
      for (const name of ['轻量模板', '标准模板', '强化模板']) {
        await rules.getByRole('button', { name, exact: true }).click({ trial: true })
      }
      if (viewport.width === 320) await testInfo.attach('review-rules-touch', { body: await rules.screenshot(), contentType: 'image/png' })
      await rules.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(rules).toBeHidden()
      const metadata = page.locator('.learning-progress:not(.learning-progress-contract) .memory-upcoming-row > :last-child').first()
      await metadata.scrollIntoViewIfNeeded()
      expect(await metadata.evaluate((element) => getComputedStyle(element).fontStyle)).toBe('normal')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    })

    test(`long history and review source titles remain readable at ${viewport.width}px`, async ({ page }, testInfo) => {
      test.skip(!testInfo.project.use.isMobile, 'touch layout regression')
      await page.setViewportSize(viewport)
      await page.emulateMedia({ colorScheme: viewport.theme, reducedMotion: 'reduce' })
      const data = appData()
      data.settings.theme = viewport.theme
      const source = '来源LongTitleWithoutSeparators012345678901234567890123456789'
      data.history[0].sourceLabel = source
      data.memory.dueReviews[0].sourceLabel = source
      await openApp(page, data)
      const navigation = await page.locator('.mobile-nav').isVisible()
        ? page.locator('.mobile-nav') : page.locator('.workspace-module-nav')
      await navigation.getByRole('button', { name: /学习/ }).click()
      const reviewTitle = page.locator('.memory-review-main > strong').first()
      await expect(reviewTitle).toContainText(source)
      await reviewTitle.scrollIntoViewIfNeeded()
      const titleFits = async (selector: string) => page.locator(selector).first().evaluate((title) => {
        const range = document.createRange()
        range.selectNodeContents(title)
        const parent = title.parentElement!.getBoundingClientRect()
        return [...range.getClientRects()].every((rect) => rect.left >= parent.left - 1 && rect.right <= parent.right + 1)
      })
      await expect.poll(() => titleFits('.memory-review-main > strong')).toBe(true)
      if (await page.locator('.mobile-nav').isVisible()) {
        await navigation.getByRole('button', { name: '更多', exact: true }).click()
        await page.locator('[data-mobile-more-module="history"]').click()
      } else await openWorkspaceModule(page, 'history')
      const historyTitle = page.locator('.history-row-heading strong').first()
      await expect(historyTitle).toContainText(source)
      await historyTitle.scrollIntoViewIfNeeded()
      await expect.poll(() => titleFits('.history-row-heading strong')).toBe(true)
      // 正文预览继续保留原来的截断边界，标题断行不能解开整条长正文。
      const preview = page.locator('.history-formatted-preview').first()
      expect(await preview.evaluate((element) => getComputedStyle(element).overflowY)).toBe('hidden')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    })
  }

  test('segmented selection preserves its real width and corners while switching and resizing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await page.getByLabel('打开设置').click()
    const group = page.getByRole('radiogroup', { name: '设置层级', exact: true })
    const thumb = group.locator('.native-segmented-thumb')

    async function expectThumbAligned() {
      await expect.poll(() => group.evaluate((root) => {
        const selected = root.querySelector<HTMLElement>('[aria-checked="true"]')!
        const thumb = root.querySelector<HTMLElement>('.native-segmented-thumb')!
        const selectedBox = selected.getBoundingClientRect()
        const thumbBox = thumb.getBoundingClientRect()
        return Math.max(Math.abs(selectedBox.left - thumbBox.left), Math.abs(selectedBox.width - thumbBox.width))
      })).toBeLessThanOrEqual(1)
      const appearance = await thumb.evaluate((element) => {
        const style = getComputedStyle(element)
        const matrix = new DOMMatrixReadOnly(style.transform)
        return {
          horizontalScale: matrix.a,
          verticalScale: matrix.d,
          radius: Number.parseFloat(style.borderTopLeftRadius),
          height: element.getBoundingClientRect().height,
          hasShadow: style.boxShadow !== 'none',
        }
      })
      expect(appearance.horizontalScale).toBe(1)
      expect(appearance.verticalScale).toBe(1)
      expect(appearance.radius).toBeGreaterThan(0)
      expect(appearance.radius).toBeLessThanOrEqual(appearance.height / 2)
      expect(appearance.hasShadow).toBe(true)
    }

    await expectThumbAligned()
    await group.getByRole('radio', { name: '基础', exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    const focusRing = await group.evaluate((root) => {
      const selected = root.querySelector<HTMLElement>('[aria-checked="true"]')!
      const style = getComputedStyle(selected)
      const selectedBox = selected.getBoundingClientRect()
      const rootBox = root.getBoundingClientRect()
      const expansion = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset)
      return {
        visible: selected.matches(':focus-visible') && Number.parseFloat(style.outlineWidth) > 0,
        inside: selectedBox.left - expansion >= rootBox.left && selectedBox.right + expansion <= rootBox.right
          && selectedBox.top - expansion >= rootBox.top && selectedBox.bottom + expansion <= rootBox.bottom,
      }
    })
    expect(focusRing).toEqual({ visible: true, inside: true })
    const iconOffset = await page.locator('.system-settings-drawer .native-icon-action').first().evaluate((button) => {
      const rect = button.getBoundingClientRect()
      const icon = button.querySelector('.native-asset-icon, svg')!.getBoundingClientRect()
      return Math.abs(icon.y + icon.height / 2 - rect.y - rect.height / 2)
    })
    expect(iconOffset).toBeLessThanOrEqual(0.25)
    await group.getByRole('radio', { name: '高级', exact: true }).click()
    await expectThumbAligned()
    await group.getByRole('radio', { name: '基础', exact: true }).click()
    for (const viewport of [{ width: 820, height: 1180 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await expectThumbAligned()
    }
  })

  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1280, height: 900 }]) {
    test(`complex editor opened before document import keeps readable fields, padded actions and square controls at ${viewport.width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize(viewport)
      const data = appData()
      data.items[0].itemType = 'mixed'
      await mockApp(page, data)
      await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'materials'))
      await page.goto('/')
      await page.locator('[data-material-group-id] .material-library-card-main').first().click()
      const library = page.locator('.material-library-dialog')
      await library.getByRole('button', { name: '更多素材操作', exact: true }).first().click()
      await library.getByRole('group', { name: '素材操作', exact: true }).getByRole('button', { name: '编辑', exact: true }).click()
      const editor = page.getByRole('dialog', { name: '编辑复杂素材', exact: true })
      await expect(editor).toBeVisible()
      await expect(editor.getByLabel('素材标题', { exact: true })).toBeEnabled()
      await expect(page.getByRole('dialog', { name: /文档导入拆分/ })).toHaveCount(0)

      const layout = await editor.evaluate((root) => {
        const footer = root.querySelector<HTMLElement>('.material-editor-footer')!
        const checkbox = root.querySelector<HTMLInputElement>('.material-editor-options input[type="checkbox"]')!
        const label = checkbox.closest('label')!.querySelector<HTMLElement>('span')!
        const footerStyle = getComputedStyle(footer)
        const inputBox = checkbox.getBoundingClientRect()
        const labelBox = label.getBoundingClientRect()
        const footerBox = footer.getBoundingClientRect()
        const saveBox = footer.querySelector<HTMLElement>('.primary')!.getBoundingClientRect()
        const body = root.querySelector<HTMLElement>('.material-editor-body')!
        const title = root.querySelector<HTMLInputElement>('.material-editor-fields input')!
        const textarea = root.querySelector<HTMLTextAreaElement>('.material-editor-fields textarea')!
        const summary = root.querySelector<HTMLElement>('.field-title-row')!.lastElementChild!
        const dropZone = root.querySelector<HTMLElement>('.material-editor-gallery .image-drop-zone')!
        const checkLabelBox = checkbox.closest('label')!.getBoundingClientRect()
        return {
          padding: [footerStyle.paddingTop, footerStyle.paddingRight, footerStyle.paddingBottom, footerStyle.paddingLeft].map(Number.parseFloat),
          checkboxCenterDelta: Math.abs(inputBox.top + inputBox.height / 2 - labelBox.top - labelBox.height / 2),
          labelGap: labelBox.left - inputBox.right,
          saveRightInset: footerBox.right - saveBox.right,
          checkboxWidth: inputBox.width,
          checkboxHeight: inputBox.height,
          titleWidth: title.getBoundingClientRect().width,
          textWidth: textarea.getBoundingClientRect().width,
          bodyRows: getComputedStyle(body).gridTemplateColumns.trim().split(/\s+/).length,
          summaryStyle: getComputedStyle(summary).fontStyle,
          labelWidth: checkLabelBox.width,
          labelHeight: checkLabelBox.height,
          coarse: matchMedia('(pointer: coarse)').matches,
          dropHeight: dropZone.clientHeight,
          dropScrollHeight: dropZone.scrollHeight,
        }
      })
      expect(layout.titleWidth).toBeGreaterThanOrEqual(240)
      expect(layout.textWidth).toBeGreaterThanOrEqual(240)
      expect(layout.bodyRows).toBe(viewport.width <= 780 ? 1 : 2)
      expect(layout.checkboxWidth).toBe(16)
      expect(layout.checkboxHeight).toBe(16)
      expect(layout.summaryStyle).toBe('normal')
      expect(layout.dropScrollHeight).toBeLessThanOrEqual(layout.dropHeight + 1)
      if (layout.coarse) {
        expect(layout.labelWidth).toBeGreaterThanOrEqual(44)
        expect(layout.labelHeight).toBeGreaterThanOrEqual(44)
      }
      expect(Math.min(...layout.padding)).toBeGreaterThanOrEqual(12)
      expect(layout.checkboxCenterDelta).toBeLessThanOrEqual(2)
      expect(layout.labelGap).toBeGreaterThanOrEqual(4)
      expect(Math.round(layout.saveRightInset)).toBeGreaterThanOrEqual(12)
      await editor.getByText('参与随机', { exact: true }).click()
      await expect(editor.getByRole('checkbox', { name: '参与随机', exact: true })).not.toBeChecked()
      const body = editor.locator('.material-editor-body')
      await body.evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
      await editor.locator('.image-drop-zone').getByRole('button', { name: '选择图片', exact: true }).click({ trial: true })
      await editor.getByRole('button', { name: '保存修改', exact: true }).click({ trial: true })
      await editor.getByRole('button', { name: '取消', exact: true }).click()
      await expect(editor).toBeHidden()
    })
  }

  test('topbar Spider-Verse controls and quote workflows stay isolated', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    const quote = page.getByRole('region', { name: '顶栏语录' })
    const detailTrigger = quote.locator('[data-quote-action="detail"]')
    await expect(detailTrigger).toBeVisible()
    await expect(detailTrigger.locator('.quote-widget-icon')).toBeVisible()

    const actionCounter = page.locator('.action-counter-widget')
    await expect(actionCounter.getByRole('button', { name: /增加点击计数，当前 12 次/ })).toBeVisible()
    await actionCounter.getByRole('button', { name: '动作计数器设置', exact: true }).click()
    await page.getByRole('group', { name: '动作计数器设置', exact: true }).getByRole('button', { name: '预览并设置点击动画', exact: true }).click()
    const showcase = page.getByRole('dialog', { name: / 展台$/ })
    await expect(showcase).toBeVisible()
    await expect(showcase.getByRole('tablist', { name: '分镜选择' })).toBeVisible()
    await showcase.getByRole('button', { name: '关闭展台' }).click()
    await expect(showcase).toBeHidden()
    await expect(page.locator('.workspace')).toBeVisible()

    await detailTrigger.click()
    await expect(page.locator('.action-click-effect-layer')).toHaveCount(0)
    const detail = page.getByRole('group', { name: '语录详情' })
    await expect(detail).toBeVisible()
    await expect(detail.getByText('先模仿系统，再抽象成产品自己的语言。', { exact: true })).toBeVisible()
    await detail.getByRole('button', { name: '关闭语录详情' }).click()
    await expect(detail).toBeHidden()

    await quote.getByRole('button', { name: '语录选项' }).click()
    await expect(detail).toBeVisible()
    await detail.getByRole('button', { name: '关闭语录详情' }).click()

    await quote.getByRole('button', { name: '复制当前语录' }).click()
    await expect(quote.getByRole('button', { name: '已复制当前语录' })).toBeVisible()
    await quote.getByRole('button', { name: '下一条语录' }).click()
    await expect(quote).toHaveAttribute('data-mode', 'random')

    await detailTrigger.focus()
    await detailTrigger.press('Enter')
    await expect(detail).toBeVisible()
    await detail.getByRole('button', { name: '管理语录库' }).click()
    const manager = page.getByRole('dialog', { name: '随机语录管理' })
    await expect(manager).toBeVisible()
    await manager.getByRole('button', { name: '关闭' }).click()

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(detailTrigger.locator('.quote-widget-icon')).toBeHidden()
    await detailTrigger.click()
    await expect(page.locator('.quote-detail-sheet')).toBeVisible()
  })

  test('long initial loading failures keep their recovery action reachable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const failure = `载入失败：${'网络网关返回了无法识别的诊断信息，'.repeat(24)}https://example.invalid/${'unbroken-path-'.repeat(18)}`
    await page.route('**/api/*', (route) => {
      const command = new URL(route.request().url()).pathname.split('/').pop()
      if (command === 'access_status') {
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) })
      }
      if (command === 'load_app_data') {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: failure }) })
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) })
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })

    const loading = page.getByRole('alert', { name: '应用载入失败' })
    const recovery = loading.getByRole('button', { name: '重试', exact: true })
    await expect(loading).toBeVisible({ timeout: 15_000 })
    const issues = await loading.evaluate((root) => {
      const error = root.querySelector<HTMLElement>('.app-initial-loading-error')
      const button = error?.querySelector<HTMLElement>('button')
      const issues: string[] = []
      if (!error || !button) return ['loading error recovery regions missing']
      const rootRect = root.getBoundingClientRect()
      const errorRect = error.getBoundingClientRect()
      if (errorRect.bottom > rootRect.bottom + 1) issues.push('loading error card is clipped outside its shell')
      if (!['auto', 'scroll'].includes(getComputedStyle(error).overflowY)) issues.push('long loading error is not scrollable')
      if (error.scrollWidth > error.clientWidth + 1) issues.push('long loading error overflows horizontally')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('loading failure creates page overflow')
      return issues
    })
    expect(issues).toEqual([])
    await recovery.scrollIntoViewIfNeeded()
    await expect(recovery).toBeInViewport()
  })

  test('ultranarrow access and workspace surfaces remain reachable without control overlap', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.route('**/api/*', (route) => {
      const command = new URL(route.request().url()).pathname.split('/').pop()
      const body = command === 'access_status'
        ? { required: true, authenticated: false }
        : { ok: true, message: 'fixture' }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })

    const accessShell = page.locator('.access-gate-shell')
    const accessHelp = page.locator('.access-gate-help p')
    await expect(accessShell).toBeVisible({ timeout: 15_000 })
    await accessShell.evaluate((shell) => shell.scrollTo({ top: 0 }))
    const accessIssues = await accessShell.evaluate((shell) => {
      const poem = shell.querySelector<HTMLElement>('.access-gate-poem')
      const card = shell.querySelector<HTMLElement>('.access-gate-card')
      const issues: string[] = []
      if (!poem || !card) return ['access regions missing']
      if (poem.getBoundingClientRect().top < -1) issues.push('access poem starts outside the viewport')
      if (card.scrollHeight > card.clientHeight + 1) issues.push('access card content is clipped internally')
      // 登录页使用文档滚动；内容超出首屏时不能被固定容器裁切。
      if (shell.scrollHeight > shell.clientHeight + 1 && getComputedStyle(shell).overflowY === 'hidden') issues.push('access shell clips its contents')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('access shell creates horizontal overflow')
      return issues
    })
    expect(accessIssues).toEqual([])
    await accessHelp.scrollIntoViewIfNeeded()
    await expect(accessHelp).toBeInViewport()
    await page.getByRole('button', { name: '进入工作台', exact: true }).scrollIntoViewIfNeeded()
    await expect(page.getByRole('button', { name: '进入工作台', exact: true })).toBeInViewport()

    await page.unroute('**/api/*')
    const data = appData()
    data.groups[0].name = '这是一个用于验证超长名称不会挤压导航和操作按钮的公共产品素材库名称'
    await openApp(page, data)
    await page.locator('.mobile-nav').getByRole('button', { name: '素材' }).click()
    await expect(page.locator('.material-library-page')).toBeVisible()

    const workspaceIssues = await page.evaluate(() => {
      const icon = document.querySelector<HTMLElement>('.topbar-context .workspace-identity-icon')
      const copy = document.querySelector<HTMLElement>('.topbar-context-copy')
      const actions = document.querySelector<HTMLElement>('.topbar-actions')
      const quote = document.querySelector<HTMLElement>('.quote-widget')
      const issues: string[] = []
      if (!icon || !copy || !actions || !quote) return ['mobile topbar regions missing']
      const iconRect = icon.getBoundingClientRect()
      const copyRect = copy.getBoundingClientRect()
      const actionRect = actions.getBoundingClientRect()
      const quoteRect = quote.getBoundingClientRect()
      if (copyRect.left < iconRect.right - 1) issues.push('workspace title overlaps its identity icon')
      if (copyRect.right > actionRect.left + 1) issues.push('workspace title overlaps global actions')
      if (quoteRect.top < Math.max(iconRect.bottom, actionRect.bottom) - 1) issues.push('quote display overlaps the primary topbar row')
      if (quote.scrollWidth > quote.clientWidth + 1) issues.push(`quote display overflows horizontally: ${quote.scrollWidth}/${quote.clientWidth}`)
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('long workspace title creates horizontal overflow')
      return issues
    })
    expect(workspaceIssues).toEqual([])

    await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
    const libraryDialog = page.getByRole('dialog', { name: '素材库内容' })
    await expect(libraryDialog).toBeVisible()
    const dialogIssues = await libraryDialog.evaluate((root) => {
      const header = root.querySelector<HTMLElement>('.material-library-dialog-header')
      const copy = header?.firstElementChild as HTMLElement | null
      const close = root.querySelector<HTMLElement>('[aria-label="关闭素材库内容"]')
      const issues: string[] = []
      if (!header || !copy || !close) return ['mobile library header regions missing']
      const headerRect = header.getBoundingClientRect()
      const copyRect = copy.getBoundingClientRect()
      const closeRect = close.getBoundingClientRect()
      if (copyRect.right > closeRect.left + 1) issues.push('library title overlaps its close button')
      if (closeRect.top > headerRect.top + 18) issues.push('library close button wrapped below the title')
      if (root.scrollWidth > root.clientWidth + 1) issues.push('mobile library dialog overflows horizontally')
      return issues
    })
    expect(dialogIssues).toEqual([])
  })

  test('landscape dialogs keep headers, work areas and actions inside the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await openApp(page)
    // 中文注释：IA 减法后导入任务住进素材库工具栏 Sheet——文档导入从 Sheet 内的主操作进入。
    await page.locator('.mobile-nav').getByRole('button', { name: '素材' }).click()
    await page.locator('[data-import-tasks-trigger]').click()
    await page.locator('.import-tasks-sheet').getByRole('button', { name: '新建导入', exact: true }).click()

    const dialog = page.getByRole('dialog', { name: '文档导入拆分' })
    await expect(dialog).toBeVisible()
    const issues = await dialog.evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.document-import-dialog')
      const body = root.querySelector<HTMLElement>('.document-import-body')
      const workbench = root.querySelector<HTMLElement>('.document-pdf-workbench')
      const footer = root.querySelector<HTMLElement>('.document-import-footer')
      const buttons = [...root.querySelectorAll<HTMLElement>('.document-import-footer button')]
      const issues: string[] = []
      if (!panel || !body || !workbench || !footer || !buttons.length) return ['landscape import regions missing']
      const panelRect = panel.getBoundingClientRect()
      const bodyRect = body.getBoundingClientRect()
      // 横屏导入面板允许正文外层滚动；先把页脚滚到可视区，再验证真正的可达性。
      const content = root.querySelector<HTMLElement>('.document-import-content')!
      if (footer.getBoundingClientRect().bottom > panelRect.bottom + 1) content.scrollTop = content.scrollHeight
      const footerRect = footer.getBoundingClientRect()
      if (bodyRect.height < 80) issues.push(`landscape import workbench collapsed: ${Math.round(bodyRect.height)}`)
      if (getComputedStyle(workbench).overscrollBehaviorY !== 'auto') issues.push('landscape import workbench blocks outer scrolling')
      if (footerRect.bottom > panelRect.bottom + 1) issues.push('landscape import footer extends outside dialog')
      if (buttons.some((button) => {
        const rect = button.getBoundingClientRect()
        return rect.left < footerRect.left - 1 || rect.right > footerRect.right + 1
      })) issues.push('landscape import action extends outside footer')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('landscape import creates page overflow')
      return issues
    })
    expect(issues).toEqual([])

    await dialog.getByTitle('关闭').click()
    await expect(dialog).toBeHidden()
    // 中文注释：文档导入关闭后 Sheet 仍在栈顶，需先关掉才能回到页面层交互。
    await page.keyboard.press('Escape')
    await expect(page.locator('.import-tasks-sheet')).toBeHidden()
    await page.locator('.topbar-more-anchor').getByRole('button', { name: /^更多(?:操作)?$/ }).click()
    await page.locator('.topbar-more-menu').getByRole('button', { name: '语录管理', exact: true }).click()
    const quoteDialog = page.getByRole('dialog', { name: '随机语录管理' })
    await expect(quoteDialog).toBeVisible()
    const quoteIssues = await quoteDialog.evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.quote-manager')
      const header = root.querySelector<HTMLElement>('.quote-manager-header')
      const body = root.querySelector<HTMLElement>('.quote-manager-body')
      const close = root.querySelector<HTMLElement>('.quote-manager-header [aria-label="关闭语录管理"]')
      const issues: string[] = []
      if (!panel || !header || !body || !close) return ['landscape quote regions missing']
      const panelRect = panel.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      const bodyRect = body.getBoundingClientRect()
      if (panelRect.top < -1 || panelRect.bottom > window.innerHeight + 1) {
        issues.push(`landscape quote dialog extends outside viewport: ${Math.round(panelRect.top)}-${Math.round(panelRect.bottom)}/${window.innerHeight}`)
      }
      if (headerRect.top < -1 || close.getBoundingClientRect().top < -1) issues.push('landscape quote header is unreachable')
      if (bodyRect.height < 120) issues.push(`landscape quote body collapsed: ${Math.round(bodyRect.height)}`)
      if (panel.scrollWidth > panel.clientWidth + 1) issues.push('landscape quote dialog overflows horizontally')
      return issues
    })
    expect(quoteIssues).toEqual([])
    // 中文注释：固定采样整个入场过程，防止弹簧越界只在某一帧偶发命中。
    const quoteMotionIssues = await quoteDialog.evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.quote-manager')!
      const issues: string[] = []
      for (const animation of panel.getAnimations()) {
        const duration = Number(animation.effect?.getComputedTiming().activeDuration)
        if (!Number.isFinite(duration) || duration <= 0) continue
        animation.pause()
        for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
          animation.currentTime = duration * progress
          const rect = panel.getBoundingClientRect()
          if (rect.top < -1 || rect.bottom > window.innerHeight + 1) issues.push(`quote entry overflows at ${progress}: ${rect.top}-${rect.bottom}`)
        }
        animation.finish()
      }
      return issues
    })
    expect(quoteMotionIssues).toEqual([])
  })

  test('workspace navigation stays unique with and without recent entries', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 })
    await openApp(page)

    await expect(page.locator('[data-recent-open-type]')).toHaveCount(0)
    await expect(workspaceModuleButton(page, 'materials')).toHaveCount(1)
    await workspaceModuleButton(page, 'materials').click()
    await expect(page.locator('[data-recent-open-type="module"]')).toHaveCount(0)
    await expect(workspaceModuleButton(page, 'materials')).toHaveCount(1)
    await workspaceModuleButton(page, 'history').click()
    // 最近入口与置顶均保留在「最近搜索与索引」，侧栏主导航不重复渲染。
    await page.getByRole('button', { name: '最近搜索与索引', exact: true }).click()
    await expect(page.locator('[data-recent-open-type="module"]').getByText('素材库', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.topbar-context-copy small')).toHaveText('历史')
    await expect(page.locator('.topbar-context-copy strong')).toHaveText('历史')
  })

  test('desktop shell prioritizes a two-pane task layout with an on-demand inspector', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    const controlHeight = await resolvedCssLength(page, '--apple-control-height')
    const report = await page.evaluate((minimumControlHeight) => {
      const issues: string[] = []
      const style = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector)
        return element ? getComputedStyle(element) : null
      }
      const workspace = style('.workspace')
      const topbar = style('.topbar')
      const topbarActionsMaterial = style('.topbar-actions')
      const quoteWidgetMaterial = style('.quote-widget')
      const button = style('.native-button')
      const body = getComputedStyle(document.body)
      const panes = ['.group-panel', '.material-panel']
      const flatSurfaces = ['.topbar', ...panes, '.result-ambient-panel', '.media-result-box']

      if (!workspace || workspace.display !== 'grid') issues.push('workspace is not grid')
      if (!topbar || topbar.display !== 'flex') issues.push('topbar is not flex')
      if (topbarActionsMaterial?.backdropFilter !== 'none') issues.push('opaque topbar actions should not pay for backdrop blur')
      if (quoteWidgetMaterial?.backdropFilter !== 'none') issues.push('opaque quote display should not pay for backdrop blur')
      if (!body.fontFamily.includes('Apple') && !body.fontFamily.includes('PingFang')) issues.push(`unexpected font: ${body.fontFamily}`)
      if (!Number.isFinite(minimumControlHeight) || (button && Number.parseFloat(button.minHeight) < minimumControlHeight)) issues.push(`native button too small: ${button?.minHeight}`)
      if (document.querySelector('.group-panel .group-list')) issues.push('legacy material group list is visible in sidebar')
      for (const selector of panes) {
        const element = document.querySelector<HTMLElement>(selector)
        if (!element || element.getBoundingClientRect().width < 80) issues.push(`${selector} is not visible`)
      }
      const inspector = document.querySelector<HTMLElement>('.side-panel')
      if (inspector && getComputedStyle(inspector).display !== 'none') issues.push('inspector is visible before user request')
      // 常驻侧栏搜索可让顶栏入口隐藏；预算仍按真实可见主操作计量。
      const topbarActions = [...document.querySelectorAll<HTMLElement>('[data-topbar-primary-action]')]
        .filter((action) => action.getClientRects().length && getComputedStyle(action).visibility !== 'hidden')
      if (topbarActions.length > 5) issues.push(`too many default topbar actions: ${topbarActions.length}`)
      const quoteWidget = document.querySelector<HTMLElement>('.quote-widget')
      const topbarContext = document.querySelector<HTMLElement>('.topbar-context')
      const actionGroup = document.querySelector<HTMLElement>('.topbar-actions')
      if (!quoteWidget || !topbarContext || !actionGroup) {
        issues.push('persistent quote display is missing')
      } else {
        const quoteRect = quoteWidget.getBoundingClientRect()
        if (quoteRect.left < topbarContext.getBoundingClientRect().right - 1) issues.push('quote display overlaps workspace context')
        if (quoteRect.right > actionGroup.getBoundingClientRect().left + 1) issues.push('quote display overlaps global actions')
      }
      for (const selector of flatSurfaces) {
        const surface = style(selector)
        if (surface && surface.backgroundImage !== 'none') issues.push(`${selector} has a decorative gradient`)
      }
      const ambientField = style('.ambient-surface > .ambient-field')
      if (ambientField && ambientField.display !== 'none') issues.push('ambient field is still visible')
      const generateButton = style('.generate-button')
      if (generateButton && generateButton.boxShadow !== 'none') issues.push('generate button has a glow')
      const brand = style('.brand-title span')
      if (brand && brand.textShadow !== 'none') issues.push('brand title has a highlight')
      return issues
    }, controlHeight)

    expect(report).toEqual([])

    for (const module of ['generator', 'materials', 'history', 'memory'] as const) {
      await openWorkspaceModule(page, module)
      await openInspector(page)
      await expect(page.locator('.module-inspector-page')).toBeVisible()
    }
  })

  test('inspector opens on demand, remembers intent and restores keyboard focus', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    const inspector = page.locator('#workspace-inspector')
    const trigger = page.getByRole('button', { name: '打开检查器', exact: true })
    const contentWidthBefore = await page.locator('.content-pane').evaluate((element) => element.getBoundingClientRect().width)
    await trigger.click()
    await expect(inspector).toBeVisible()
    const contentWidthOpen = await page.locator('.content-pane').evaluate((element) => element.getBoundingClientRect().width)
    expect(contentWidthBefore).toBeGreaterThan(contentWidthOpen)

    await inspector.getByRole('button', { name: '关闭检查器', exact: true }).click()
    await expect(inspector).toBeHidden()
    await expect(page.getByRole('button', { name: '打开检查器', exact: true })).toBeFocused()

    // 中文注释：检查器快捷键为 Ctrl/Cmd+Alt+I（Ctrl+Shift+I 已让位给文档导入）。
    await page.keyboard.press('Control+Alt+I')
    await expect(inspector).toBeVisible()
    await page.keyboard.press('Control+Alt+I')
    await expect(inspector).toBeHidden()
    await expect(page.getByRole('button', { name: '打开检查器', exact: true })).toBeFocused()

    await page.setViewportSize({ width: 1280, height: 820 })
    await page.getByRole('button', { name: '打开检查器', exact: true }).click()
    await expect(page.locator('.workspace')).toHaveClass(/inspector-sheet/)
    await expect(inspector).toHaveCSS('position', 'fixed')
  })

  test('identity shares its seal color while actions and destructive controls remain distinct', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 })
    await openApp(page)

    const report = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      const value = (name: string) => style.getPropertyValue(name).trim().toLowerCase()
      const brand = value('--semantic-brand')
      const action = value('--semantic-action-primary')
      const selected = value('--semantic-selected')
      const destructive = value('--semantic-destructive')
      return {
        brand,
        action,
        selected,
        destructive,
        // 当前主题允许身份、主操作、当前位置共用色相，危险语义仍必须独立。
        distinct: [brand, action, selected, destructive].every(Boolean) && destructive !== action && destructive !== selected,
        focus: value('--semantic-focus-ring'),
      }
    })

    expect(report.distinct).toBe(true)
    // 产品默认配色允许更新；语义之间的关系由共享令牌保持。
    expect(report.action).not.toBe('')
    expect(report.destructive).not.toBe('')
    expect(report.focus).toBe(report.brand)
  })

  // 中文注释：DOM/样式契约无法发现"令牌合法但实际渲染错误"（选中底板塌成 1px、深色对比度不足、
  // 操作按钮覆盖正文）。这里补真实像素基线，把这些回归从人工发现变成自动拦截。
  test.describe('page pixel baselines', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const target of [
        { id: 'generator' as WorkspaceModuleId, selector: '.generator-workspace-page' },
        { id: 'materials' as WorkspaceModuleId, selector: '.material-library-page' },
        { id: 'history' as WorkspaceModuleId, selector: '.history-page' },
      ]) {
        test(`${target.id} page matches pixel baseline in ${theme}`, async ({ page, browserName }, testInfo) => {
          // 像素基线只在显式开启时生成与比对；默认跳过以免拖慢常规验收。
          test.skip(process.env.DISPLAY_SCREENSHOT !== '1' || testInfo.project.use.isMobile,
            'set DISPLAY_SCREENSHOT=1 to compare page pixel baselines')
          await page.setViewportSize({ width: 1440, height: 900 })
          await openApp(page)
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
          await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme)
          await openWorkspaceModule(page, target.id)
          await expect(page.locator(target.selector)).toBeVisible()
          // 冻结动画与光标，避免加载态与呼吸效果让像素逐帧漂移。
          await page.addStyleTag({
            content: `
              *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
            `,
          })
          await page.waitForTimeout(400)
          // 结果图是异步加载的：不等它解码完，基线会在"有图/无图"之间来回摇摆。
          // 中文注释：只等本页可见的图片，已解码的才参与比对；加载失败的占位图不阻塞。
          await page.waitForFunction(() => {
            const root = document.querySelector('.generator-workspace-page, .material-library-page, .history-page')
            if (!root) return true
            const images = Array.from(root.querySelectorAll('img'))
            return images.every((image) => image.complete)
          }, undefined, { timeout: 10_000 }).catch(() => undefined)
          await page.waitForTimeout(200)
          const engineSuffix = browserName === 'webkit' ? '-webkit' : ''
          await expect(page.locator(target.selector)).toHaveScreenshot(
            `page-${target.id}-${theme}${engineSuffix}.png`,
            // 整幅画面比对：容差只吸收字体渲染抖动。局部控件几何由同文件的几何断言守住，
            // 这里负责拦住整体布局漂移（间距、换行、层级错位）。
            { animations: 'disabled', maxDiffPixelRatio: 0.005 },
          )
        })
      }
    }
  })

  test('workspace modules meet page-level native visual budgets', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    const modules: Array<{ id: WorkspaceModuleId; label: string; page: string; inspector: string }> = [
      { id: 'generator', label: '生成', page: '.generator-workspace-page', inspector: '.module-inspector-generator' },
      { id: 'materials', label: '素材库', page: '.material-library-page', inspector: '.module-inspector-materials' },
      { id: 'history', label: '历史', page: '.history-page', inspector: '.module-inspector-history' },
      { id: 'memory', label: '学习', page: '.memory-page', inspector: '.module-inspector-memory' },
    ]

    for (const module of modules) {
      await openWorkspaceModule(page, module.id)
      await openInspector(page)
      await expect(page.locator(module.page)).toBeVisible()
      await expect(page.locator(module.inspector)).toBeVisible()

      const controlHeight = await resolvedCssLength(page, '--apple-control-height')
      const issues = await page.evaluate(({ pageSelector, inspectorSelector, controlHeight }) => {
        const issues: string[] = []
        const pageRoot = document.querySelector<HTMLElement>(pageSelector)
        const inspector = document.querySelector<HTMLElement>(inspectorSelector)
        const topbarActions = document.querySelector<HTMLElement>('.topbar-actions')
        const bodyStyle = getComputedStyle(document.body)
        const domNodeCount = document.querySelectorAll('*').length
        const backdropFilterCount = [...document.querySelectorAll<HTMLElement>('*')]
          .filter((element) => {
            const style = getComputedStyle(element)
            const backdropFilter = style.backdropFilter || 'none'
            const webkitBackdropFilter = style.webkitBackdropFilter || 'none'
            return (backdropFilter !== 'none' && backdropFilter !== '') ||
              (webkitBackdropFilter !== 'none' && webkitBackdropFilter !== '')
          }).length

        if (!pageRoot) issues.push(`${pageSelector} missing`)
        if (!inspector) issues.push(`${inspectorSelector} missing`)
        if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('page has horizontal scrollWidth overflow')
        if (domNodeCount > 5200) issues.push(`domNodeCount too high: ${domNodeCount}`)
        if (backdropFilterCount > 48) issues.push(`backdropFilterCount too high: ${backdropFilterCount}`)
        if (!bodyStyle.fontFamily.includes('Apple') && !bodyStyle.fontFamily.includes('PingFang')) issues.push(`unexpected font: ${bodyStyle.fontFamily}`)
        if (!topbarActions || getComputedStyle(topbarActions).backdropFilter !== 'none') issues.push('opaque topbar actions should not pay for backdrop blur')

        const tokens = getComputedStyle(document.documentElement)
      const controlRadii = ['control', 'field', 'chip', 'pill'].map((role) => tokens.getPropertyValue(`--apple-radius-${role}`).trim())
      const controls = [...document.querySelectorAll<HTMLElement>('.native-button, .native-action-button, .native-icon-action, .native-field, .native-select')]
          .filter((element) => element.offsetParent !== null)
          .slice(0, 12)
        for (const [index, control] of controls.entries()) {
          const rect = control.getBoundingClientRect()
          const style = getComputedStyle(control)
          if (rect.height < controlHeight) issues.push(`control ${index} height too small: ${Math.round(rect.height)}`)
          if (!controlRadii.includes(style.borderRadius)) issues.push(`control ${index} radius not native: ${style.borderRadius}`)
        }

        return issues
      }, { pageSelector: module.page, inspectorSelector: module.inspector, controlHeight })

      expect(issues).toEqual([])
    }

    // 中文注释：IA 减法后导入任务与背景库不再是工作区——分别验收素材库工具栏 Sheet 与设置「个性化」页签宿主。
    await workspaceModuleButton(page, 'materials').click()
    await page.locator('[data-import-tasks-trigger]').click()
    const importTasksSheet = page.locator('.import-tasks-sheet')
    await expect(importTasksSheet).toBeVisible()
    await importTasksSheet.evaluate(async (root) => {
      await Promise.all(root.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)))
    })
    const sheetIssues = await page.evaluate((controlHeight) => {
      const issues: string[] = []
      const sheet = document.querySelector<HTMLElement>('.import-tasks-sheet')
      if (!sheet) return ['.import-tasks-sheet missing']
      if (sheet.scrollWidth > sheet.clientWidth + 1) issues.push('import tasks sheet has horizontal overflow')
      const tokens = getComputedStyle(document.documentElement)
      const controlRadii = ['control', 'field', 'chip', 'pill'].map((role) => tokens.getPropertyValue(`--apple-radius-${role}`).trim())
      const controls = [...sheet.querySelectorAll<HTMLElement>('.native-button, .native-action-button, .native-icon-action')]
        .filter((element) => element.offsetParent !== null)
      for (const [index, control] of controls.entries()) {
        const rect = control.getBoundingClientRect()
        const style = getComputedStyle(control)
        if (rect.height < controlHeight) issues.push(`sheet control ${index} height too small: ${Math.round(rect.height)}`)
        if (!controlRadii.includes(style.borderRadius)) issues.push(`sheet control ${index} radius not native: ${style.borderRadius}`)
      }
      return issues
    }, await resolvedCssLength(page, '--apple-control-height'))
    expect(sheetIssues).toEqual([])
    await page.keyboard.press('Escape')
    await expect(importTasksSheet).toBeHidden()

    await openMaterialLibraryAction(page, '背景库')
    const personalizationPanel = page.locator('.system-settings-overlay .background-workspace-page')
    await expect(personalizationPanel).toBeVisible()
    const personalizationIssues = await page.evaluate(() => {
      const issues: string[] = []
      const overlay = document.querySelector<HTMLElement>('.system-settings-overlay')
      const panel = document.querySelector<HTMLElement>('.background-workspace-page')
      if (!overlay || !panel) return ['settings personalization regions missing']
      if (panel.scrollWidth > panel.clientWidth + 1) issues.push('background personalization panel has horizontal overflow')
      return issues
    })
    expect(personalizationIssues).toEqual([])
    await page.keyboard.press('Escape')
    await expect(page.locator('.system-settings-overlay')).toBeHidden()
  })

  test('material toolbar keeps aligned controls and exposes content on the mobile first screen', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await openWorkspaceModule(page, 'materials')
    const toolbar = page.getByRole('group', { name: '素材库管理操作', exact: true })
    await expect(toolbar).toBeVisible()
    const desktop = await toolbar.locator('button').evaluateAll((buttons) => buttons.map((button) => {
      const box = button.getBoundingClientRect()
      return { top: box.top, height: box.height }
    }))
    expect(new Set(desktop.map(({ top }) => top)).size).toBe(1)
    expect(new Set(desktop.map(({ height }) => height)).size).toBe(1)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.mobile-nav')).toBeVisible()
    await expect(page.locator('.category-outline-mobile')).toBeVisible()
    const card = await page.locator('.material-library-card').first().boundingBox()
    const navigation = await page.locator('.mobile-nav').boundingBox()
    expect(card!.y + 44).toBeLessThan(navigation!.y)
    expect((await toolbar.boundingBox())!.height).toBeLessThan(64)
    // 常用操作直接可达，避免自动滚动掩盖横向溢出。
    expect(await toolbar.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await toolbar.locator('[data-import-tasks-trigger]').click()
    await expect(page.locator('.import-tasks-sheet')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.import-tasks-sheet')).toBeHidden()
    await testInfo.attach('mobile-material-content', { body: await page.screenshot(), contentType: 'image/png' })
  })

  test('mobile learning previews remain fully readable without a nested keyboard scroll trap', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await openWorkspaceModule(page, 'memory')
    await page.setViewportSize({ width: 390, height: 844 })
    const preview = page.locator('.memory-review-preview').first()
    await expect(preview).toBeVisible()
    await preview.focus()
    await expect(preview).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => preview.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => preview.evaluate((node) => node.scrollTop)).toBe(0)
    const audit = await new AxeBuilder({ page }).include('.memory-review-preview').withRules(['scrollable-region-focusable']).analyze()
    expect(audit.violations).toEqual([])
  })

  // 中文注释：运维面板把标题与一组操作按钮放在同一行；可用宽度不足时按钮会压住标题。
  // 这里按实际几何断言重叠，而不是只看样式里有没有 flex-wrap。
  test('ops panel keeps its title readable beside the action row', async ({ page }) => {
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await openApp(page)
      await page.getByLabel('打开设置').click()
      const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
      await expect(dialog).toBeVisible()
      const level = page.getByRole('combobox', { name: '设置层级', exact: true })
      if (await level.isVisible()) await level.selectOption('advanced')
      else await page.getByRole('radio', { name: '高级', exact: true }).click()
      const ops = page.locator('.ops-panel .memory-section-head')
      await expect(ops).toBeVisible()
      const overlap = await ops.evaluate((head) => {
        const title = head.querySelector('strong')
        const actions = head.querySelector('.button-row')
        if (!title || !actions) return { measured: false, overlapPx: 0, overlapY: 0 }
        const t = title.getBoundingClientRect()
        const a = actions.getBoundingClientRect()
        return {
          measured: true,
          overlapPx: Math.round(Math.min(t.right, a.right) - Math.max(t.left, a.left)),
          overlapY: Math.round(Math.min(t.bottom, a.bottom) - Math.max(t.top, a.top)),
        }
      })
      expect(overlap.measured, '运维标题结构缺失').toBe(true)
      // 中文注释：两个矩形只有横向与纵向同时相交才算真正压住；换行后横向仍会重合（同一左边界）。
      const reallyOverlaps = overlap.overlapPx > 1 && overlap.overlapY > 1
      expect(reallyOverlaps, `${width}px 下运维标题被操作条覆盖`).toBe(false)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
  })

  test('history and memory pages keep structured native card layouts', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    await workspaceModuleButton(page, 'history').click()
    await expect(page.locator('.history-row').first()).toBeVisible()
    const historyIssues = await page.evaluate(() => {
      const issues: string[] = []
      const row = document.querySelector<HTMLElement>('.history-row')
      const rowMain = document.querySelector<HTMLElement>('.history-row-main')
      const preview = document.querySelector<HTMLElement>('.history-formatted-preview')
      const page = document.querySelector<HTMLElement>('.history-page')
      const list = document.querySelector<HTMLElement>('.history-list')
      const rowStyle = row ? getComputedStyle(row) : null
      const rowMainStyle = rowMain ? getComputedStyle(rowMain) : null
      const previewStyle = preview ? getComputedStyle(preview) : null
      const pageStyle = page ? getComputedStyle(page) : null
      const listStyle = list ? getComputedStyle(list) : null

      if (!row || (rowStyle?.display !== 'flex' && rowStyle?.display !== 'grid')) issues.push('history row is not a vertical card')
      if (!page || pageStyle?.overflowY !== 'auto') issues.push(`history page is not the scroll container: ${pageStyle?.overflowY ?? 'missing'}`)
      if (pageStyle && Number.parseFloat(pageStyle.paddingLeft) < 12) issues.push('history page lost its content gutter')
      if (!list || list.classList.contains('virtualized')) issues.push('history fixture should use standard list')
      if (listStyle && ['auto', 'scroll'].includes(listStyle.overflowY)) issues.push(`standard history list steals scroll: ${listStyle.overflowY}`)
      if (!rowMain || rowMainStyle?.display !== 'grid') issues.push('history row main is not grid')
      if (!preview) issues.push('history preview is missing')
      if (preview && previewStyle?.overflow !== 'hidden') issues.push('history preview does not clip markdown')
      if (preview && preview.scrollWidth > preview.clientWidth + 2) issues.push('history preview overflows horizontally')
      return issues
    })
    expect(historyIssues).toEqual([])
    const historyRow = page.locator('[data-history-id]').first()
    await historyRow.focus()
    await page.keyboard.press('Shift+F10')
    const historyMenu = page.getByRole('menu', { name: '历史记录操作' })
    await expect(historyMenu.getByRole('menuitem', { name: '查看结果' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(historyMenu.getByRole('menuitem', { name: '复用规则' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(historyRow).toBeFocused()

    await openWorkspaceModule(page, 'memory')
    await expect(page.locator('.memory-review-row').first()).toBeVisible()
    const memoryIssues = await page.evaluate(() => {
      const issues: string[] = []
      const page = document.querySelector<HTMLElement>('.memory-page')
      const dueList = document.querySelector<HTMLElement>('.memory-due-panel .memory-review-list')
      const reviewRow = document.querySelector<HTMLElement>('.memory-review-row')
      const preview = document.querySelector<HTMLElement>('.memory-review-preview')
      const pageStyle = page ? getComputedStyle(page) : null
      const dueListStyle = dueList ? getComputedStyle(dueList) : null
      const reviewStyle = reviewRow ? getComputedStyle(reviewRow) : null
      const previewStyle = preview ? getComputedStyle(preview) : null

      if (!page || pageStyle?.display !== 'grid') issues.push('memory page is not grid')
      if (pageStyle && Number.parseFloat(pageStyle.paddingLeft) < 12) issues.push('memory page lost its content gutter')
      if (!dueList || dueListStyle?.maxHeight !== 'none') issues.push(`memory due list is height constrained: ${dueListStyle?.maxHeight ?? 'missing'}`)
      if (dueListStyle && ['auto', 'scroll'].includes(dueListStyle.overflowY)) issues.push(`memory due list steals page scroll: ${dueListStyle.overflowY}`)
      if (!reviewRow || reviewStyle?.display !== 'grid') issues.push('memory review row is not grid')
      if (reviewStyle && (reviewStyle.overflowX === 'hidden' || reviewStyle.overflowY === 'hidden')) issues.push('memory review row clips content')
      if (!preview || previewStyle?.whiteSpace !== 'pre-wrap') issues.push('memory preview does not wrap')
      if (!preview || previewStyle?.maxHeight !== 'none') issues.push(`memory preview is height constrained: ${previewStyle?.maxHeight ?? 'missing'}`)
      if (previewStyle && ['auto', 'scroll', 'hidden'].includes(previewStyle.overflowY)) issues.push(`memory preview uses inner scrolling: ${previewStyle.overflowY}`)
      if (preview && preview.scrollWidth > preview.clientWidth + 2) issues.push('memory preview overflows horizontally')
      if (preview && preview.scrollHeight > preview.clientHeight + 2) issues.push(`memory preview is vertically clipped: ${preview.clientHeight}/${preview.scrollHeight}`)
      return issues
    })
    expect(memoryIssues).toEqual([])
    // 配置和未来复习位于进展页；不得量测今天页里保持状态用的 inert 容器。
    await page.getByRole('radio', { name: '进展', exact: true }).click()
    const settingsEntry = page.getByRole('button', { name: /^复习设置/ })
    await expect(settingsEntry).toHaveCSS('display', 'flex')
    await expect(settingsEntry).toHaveCSS('flex-direction', 'column')
    await expect(page.locator('.memory-upcoming-row')).toHaveCSS('display', 'grid')
    await settingsEntry.click()
    const configuration = page.getByRole('dialog', { name: '复习设置', exact: true })
    await expect(configuration.locator('.memory-config-fields')).toHaveCSS('display', 'flex')
    await expect(configuration.locator('.memory-config-fields')).toHaveCSS('flex-direction', 'column')
    await expect(configuration.locator('.memory-config-pair').first()).toHaveCSS('display', 'grid')
    await configuration.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(configuration).toBeHidden()
    await page.getByRole('radio', { name: '今天', exact: true }).click()

    await page.getByRole('button', { name: '开始主动回忆' }).first().click()
    await expect(page.getByRole('dialog', { name: '主动回忆' })).toBeVisible()
    await page.getByRole('button', { name: /显示内容/ }).click()
    await expect(page.locator('.memory-answer-media')).toBeVisible()
    const studyIssues = await page.evaluate(() => {
      const issues: string[] = []
      const panel = document.querySelector<HTMLElement>('.memory-study-panel')
      const media = document.querySelector<HTMLElement>('.memory-answer-media')
      const rating = document.querySelector<HTMLElement>('.memory-rating-bar')
      const panelStyle = panel ? getComputedStyle(panel) : null
      const mediaStyle = media ? getComputedStyle(media) : null
      const ratingStyle = rating ? getComputedStyle(rating) : null
      const mediaRect = media?.getBoundingClientRect()
      const ratingRect = rating?.getBoundingClientRect()

      if (!panel || panelStyle?.display !== 'flex' || panelStyle.flexDirection !== 'column') issues.push('memory study panel is not a vertical stack')
      if (!media || mediaStyle?.overflowY !== 'auto') issues.push(`memory answer media is not the scroll container: ${mediaStyle?.overflowY ?? 'missing'}`)
      if (!rating || ratingStyle?.position !== 'static') issues.push(`memory rating bar overlays content: ${ratingStyle?.position ?? 'missing'}`)
      if (mediaRect && ratingRect && mediaRect.bottom > ratingRect.top + 1) issues.push('memory answer media overlaps rating bar')
      return issues
    })
    expect(studyIssues).toEqual([])
    // 普通评级控件必须跟随主题内容面，不能复用固定深色的图片工具条。
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
      await page.evaluate((value) => document.documentElement.dataset.theme = value, theme)
      // 以实际语义色确认切换完成，避免 WebKit 尚在刷新继承色时就测量对比度。
      await expect.poll(() => page.locator('.memory-rating-bar').evaluate((element) => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--apple-text)'
        element.append(probe)
        const expected = getComputedStyle(probe).color
        const instructions = element.querySelectorAll(':scope > div:first-child > :is(span, strong)')
        const settled = instructions.length > 0 && [...instructions].every((text) => getComputedStyle(text).color === expected)
        probe.remove()
        return settled
      })).toBe(true)
      const audit = await new AxeBuilder({ page }).include('.memory-rating-bar').withRules(['color-contrast']).analyze()
      expect(audit.violations, `${theme}: recall footer contrast`).toEqual([])
    }
    // 短屏不能让评级区挤掉整块答案；正文和最后一个动作都应实际可达。
    await page.setViewportSize({ width: 320, height: 568 })
    // 首帧就应露出图片答案；仅测容器高度会漏掉卡头占满阅读区的问题。
    await expect.poll(async () => page.locator('.memory-answer-media').evaluate((element) => {
      const media = element.getBoundingClientRect()
      const panel = element.closest('.memory-study-panel')!.getBoundingClientRect()
      const image = element.querySelector('img')?.getBoundingClientRect()
      return image ? Math.min(image.bottom, media.bottom, panel.bottom, innerHeight)
        - Math.max(image.top, media.top, panel.top, 0) : 0
    })).toBeGreaterThanOrEqual(44)
    const lastRating = page.locator('.memory-rating.mastered')
    await lastRating.scrollIntoViewIfNeeded()
    await lastRating.click({ trial: true })
    const ratingBounds = await lastRating.evaluate((element) => {
      const panel = element.closest('.memory-study-panel')!.getBoundingClientRect()
      const button = element.getBoundingClientRect()
      return { inside: button.top >= panel.top && button.bottom <= panel.bottom + 1, height: button.height }
    })
    expect(ratingBounds.inside).toBe(true)
    expect(ratingBounds.height).toBeGreaterThanOrEqual(44)
    await page.locator('.memory-answer-media .media-result-image-button').first().click()
    const viewer = page.locator('.image-viewer-overlay')
    await expect(viewer).toBeVisible()
    await viewer.getByRole('button', { name: '显示工具栏', exact: true }).click()
    await viewer.locator('.image-viewer-more > summary').click()
    const thumb = viewer.locator('.image-viewer-thumb.active')
    await expect(thumb).toBeVisible()
    const selected = await thumb.evaluate((element) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--apple-immersive-text)'
      element.append(probe)
      const style = getComputedStyle(element)
      const result = { expected: getComputedStyle(probe).color, border: style.borderColor, shadow: style.boxShadow }
      probe.remove()
      return result
    })
    expect(selected.border).toBe(selected.expected)
    expect(selected.shadow).toContain(selected.expected)
  })

  test('short screens keep text answers readable and all ratings reachable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await openApp(page)
    let answer = ''
    await page.route('**/api/load_memory_card_detail', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ cardId: 1, front: '回忆文字答案', answer, explanation: '解析也应保留自然高度。', assets: [] }),
    }))
    await page.locator('.mobile-nav').getByRole('button', { name: '学习', exact: true }).click()
    for (const text of ['第一行答案。\n第二行答案。', '长答案仍应按内容阅读，不能被评级区压成空白。'.repeat(50)]) {
      answer = text
      await page.getByRole('button', { name: '开始主动回忆' }).first().click()
      const dialog = page.getByRole('dialog', { name: '主动回忆' })
      await dialog.getByRole('button', { name: /显示内容/ }).click()
      const content = dialog.locator('.memory-card-answer p')
      await expect(content).toHaveText(text)
      const visibleHeight = await content.evaluate((element) => {
        const text = element.getBoundingClientRect()
        const answer = element.closest('.memory-card-answer')!.getBoundingClientRect()
        const panel = element.closest('.memory-study-panel')!.getBoundingClientRect()
        return Math.min(text.bottom, answer.bottom, panel.bottom, innerHeight)
          - Math.max(text.top, answer.top, panel.top, 0)
      })
      expect(visibleHeight).toBeGreaterThanOrEqual(44)
      await dialog.locator('.memory-rating.mastered').click({ trial: true })
      await dialog.getByRole('button', { name: '关闭复习', exact: true }).click()
      await expect(dialog).toBeHidden()
    }
  })

  test('system dialog keeps native accessibility behavior', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 })
    await openApp(page)

    const trigger = page.getByLabel('打开设置')
    await trigger.click()

    const dialog = page.getByRole('dialog', { name: '系统设置' })
    const systemOverlay = page.locator('.system-settings-overlay')
    await expect(dialog).toBeVisible()
    await expect(systemOverlay).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await dialog.getByRole('button', { name: '界面与访问', exact: true }).click()
    await expect(dialog.locator('.mobile-access-qr span svg')).toBeVisible()
    // 中文注释：设置层级切换是 WAI-ARIA radiogroup（NativeSegmentedControl），按 radio 角色定位。
    await dialog.getByRole('radio', { name: '高级' }).click()

    const visualIssues = await page.evaluate((controlHeight) => {
      const issues: string[] = []
      const overlay = document.querySelector<HTMLElement>('.system-settings-overlay')
      const drawer = document.querySelector<HTMLElement>('.system-settings-drawer')
      const body = document.querySelector<HTMLElement>('.system-settings-body')
      const summary = document.querySelector<HTMLElement>('.system-settings-summary')
      const cards = document.querySelectorAll<HTMLElement>('.system-settings-card')
      const governance = document.querySelector<HTMLElement>('.system-settings-governance')
      const overlayStyle = overlay ? getComputedStyle(overlay) : null
      const drawerStyle = drawer ? getComputedStyle(drawer) : null
      const bodyStyle = body ? getComputedStyle(body) : null
      const summaryStyle = summary ? getComputedStyle(summary) : null
      const drawerRect = drawer?.getBoundingClientRect()
      const governanceRect = governance?.getBoundingClientRect()

      if (overlayStyle?.backdropFilter !== 'none') issues.push('opaque system settings should not pay for backdrop blur')
      if (!drawer || !drawerRect || drawerRect.width < 900) issues.push('system drawer is too narrow for desktop settings')
      if (drawerStyle?.borderRadius !== getComputedStyle(document.documentElement).getPropertyValue('--apple-radius-dialog').trim()) issues.push(`system drawer radius does not use the overlay role: ${drawerStyle?.borderRadius}`)
      if (!body || bodyStyle?.display !== 'grid') issues.push('system settings body is not grid')
      if (bodyStyle && bodyStyle.gridTemplateColumns.split(' ').length < 2) issues.push('system settings desktop layout is not two columns')
      if (!summary || summaryStyle?.display !== 'grid') issues.push('system summary is not structured grid')
      if (cards.length < 2) issues.push('system settings cards are missing')
      if (!governance || !governanceRect || governanceRect.width < 320) issues.push('system governance inspector is too narrow')
      const operationMetadata = governance?.querySelectorAll('.ops-grid > div > :last-child') ?? []
      if (!operationMetadata.length) issues.push('operations metadata is missing')
      for (const metadata of operationMetadata) {
        if (getComputedStyle(metadata).fontStyle !== 'normal') issues.push('Chinese operations metadata uses synthetic italic')
      }
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('system dialog creates horizontal overflow')

      const controls = [...document.querySelectorAll<HTMLElement>('.system-settings-drawer .native-action-button, .system-settings-drawer .native-icon-action')]
        .filter((element) => element.offsetParent !== null)
      for (const [index, control] of controls.entries()) {
        const rect = control.getBoundingClientRect()
        if (rect.height < controlHeight) issues.push(`system control ${index} height too small: ${Math.round(rect.height)}`)
      }
      return issues
    }, await resolvedCssLength(page, '--apple-control-height'))
    expect(visualIssues).toEqual([])

    await page.route('**/api/ops_status', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, service: 'partial-fixture', startedAt: createdAt, time: createdAt, uptimeSeconds: 1 }),
    }))
    await systemOverlay.getByTitle('刷新服务器状态').click()
    await expect(dialog.getByText('未读取').first()).toBeVisible()
    await expect.poll(async () => dialog.evaluate((root) => root.getAttribute('data-dialog-busy') === 'true')).toBe(false)

    await page.keyboard.press('Tab')
    await expect.poll(async () => dialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)

    await dialog.focus()
    await expect.poll(async () => dialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('quote dialog keeps compact editing, responsive layout and nested confirm layering', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    await page.getByRole('button', { name: '更多', exact: true }).click()
    await page.locator('.topbar-more-menu').getByRole('button', { name: '语录管理', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '随机语录管理' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')

    const quoteRow = dialog.locator('.quote-item-row').first()
    await quoteRow.focus()
    await page.keyboard.press('Shift+F10')
    const quoteMenu = page.locator('.native-context-menu')
    await expect(quoteMenu.getByRole('menuitem', { name: '编辑语录' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(quoteRow).toBeFocused()
    await quoteRow.getByTitle('更多语录操作').click()
    await quoteMenu.getByRole('menuitem', { name: '编辑语录' }).click()
    const editingRow = dialog.locator('.quote-item-row.editing')
    await expect(editingRow).toBeVisible()

    const editLayoutIssues = await editingRow.evaluate((row) => {
      const issues: string[] = []
      const form = row.querySelector<HTMLElement>('.quote-edit-form')
      const value = row.querySelector<HTMLElement>('.quote-edit-value')
      const weight = row.querySelector<HTMLElement>('.quote-edit-weight')
      const actions = row.querySelector<HTMLElement>('.row-actions')
      const rowRect = row.getBoundingClientRect()
      const formRect = form?.getBoundingClientRect()
      const valueRect = value?.getBoundingClientRect()
      const weightRect = weight?.getBoundingClientRect()
      const actionsRect = actions?.getBoundingClientRect()

      if (getComputedStyle(row).gridTemplateColumns.split(' ').length !== 3) issues.push('quote editing row is not a three-column grid')
      if (!form || getComputedStyle(form).gridTemplateColumns.split(' ').length !== 2) issues.push('quote edit form is not an inline two-column grid')
      if (!value || !weight || !actions || !formRect || !valueRect || !weightRect || !actionsRect) return [...issues, 'quote edit controls missing']
      if (rowRect.height > 72) issues.push(`quote editing row is too tall: ${Math.round(rowRect.height)}`)
      if (Math.abs(valueRect.top - weightRect.top) > 2) issues.push('quote value and weight fields are not aligned')
      if (formRect.right > actionsRect.left + 1) issues.push('quote edit form overlaps row actions')
      if (row.scrollWidth > row.clientWidth + 2) issues.push('quote editing row overflows horizontally')
      return issues
    })
    expect(editLayoutIssues).toEqual([])

    await dialog.getByLabel('语录内容').press('Escape')
    await expect(dialog.locator('.quote-item-row.editing')).toHaveCount(0)
    await expect(dialog).toBeVisible()

    await dialog.locator('.quote-item-row').first().getByTitle('更多语录操作').click()
    await quoteMenu.getByRole('menuitem', { name: '删除语录' }).click()
    const confirm = page.locator('[data-confirm-dialog]').filter({ hasText: '删除语录' })
    await expect(confirm).toBeVisible()
    const confirmLayerIssue = await page.evaluate(() => {
      const confirmOverlay = document.querySelector<HTMLElement>('[data-confirm-dialog]')?.closest<HTMLElement>('.native-dialog-overlay[data-dialog-root]')
      const quoteOverlay = document.querySelector<HTMLElement>('.quote-manager-overlay')
      if (!confirmOverlay || !quoteOverlay) return 'quote or confirm overlay missing'
      return Number(getComputedStyle(confirmOverlay).zIndex) > Number(getComputedStyle(quoteOverlay).zIndex)
        ? ''
        : 'quote confirmation is below the manager dialog'
    })
    expect(confirmLayerIssue).toBe('')
    await confirm.getByRole('button', { name: '取消' }).click()

    const search = dialog.getByPlaceholder('搜索语录')
    await search.fill('不存在的语录')
    await expect(dialog.getByText('当前没有匹配语录')).toBeVisible()
    await dialog.getByRole('button', { name: '重置筛选' }).click()
    await expect(search).toHaveValue('')
    await expect(dialog.locator('.quote-item-row')).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await dialog.locator('.quote-item-row').first().getByTitle('更多语录操作').click()
    await quoteMenu.getByRole('menuitem', { name: '编辑语录' }).click()
    const mobileIssues = await dialog.evaluate((root) => {
      const issues: string[] = []
      const manager = root.querySelector<HTMLElement>('.quote-manager')
      const form = root.querySelector<HTMLElement>('.quote-edit-form')
      const list = root.querySelector<HTMLElement>('.quote-item-list')
      const tools = root.querySelector<HTMLElement>('.quote-list-tools')
      const search = tools?.querySelector<HTMLElement>('.search-box')
      const filters = tools ? [...tools.querySelectorAll<HTMLElement>('.filter-select')] : []
      if (!manager || !form || !list || !tools || !search || filters.length < 3) return ['mobile quote dialog regions missing']
      const toolsWidth = tools.getBoundingClientRect().width
      if (search.getBoundingClientRect().width < toolsWidth * 0.85) issues.push('mobile quote search does not span the tool panel')
      if (filters[2].getBoundingClientRect().width < toolsWidth * 0.85) issues.push('mobile quote sort does not span the tool panel')
      if (getComputedStyle(form).gridTemplateColumns.split(' ').length !== 1) issues.push('mobile quote edit form does not stack')
      if (manager.scrollWidth > manager.clientWidth + 2) issues.push('mobile quote manager overflows horizontally')
      if (list.scrollWidth > list.clientWidth + 2) issues.push('mobile quote list overflows horizontally')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('mobile quote dialog creates page overflow')
      return issues
    })
    expect(mobileIssues).toEqual([])
  })

  test('sheet and library dialogs keep focus trap, Escape, busy blocking and native material', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 820 })
    await openApp(page)

    // 中文注释：IA 减法后文档导入从素材库工具栏的导入任务 Sheet 进入；Sheet (z1160) 保持在文档导入 (z1190) 之下。
    await workspaceModuleButton(page, 'materials').click()
    await page.locator('[data-import-tasks-trigger]').click()
    const importTasksSheet = page.locator('.import-tasks-sheet')
    await expect(importTasksSheet).toBeVisible()
    const importTrigger = importTasksSheet.getByRole('button', { name: '新建导入', exact: true })
    await importTrigger.click()
    const importDialog = page.locator('.document-import-overlay')
    await expect(importDialog).toBeVisible()
    await expect(importDialog).toHaveAttribute('aria-modal', 'true')

    const importLayoutIssues = await page.evaluate(() => {
      const issues: string[] = []
      const dialog = document.querySelector<HTMLElement>('.document-import-dialog')
      const body = document.querySelector<HTMLElement>('.document-import-body')
      const preview = document.querySelector<HTMLElement>('.document-import-preview')
      const randomRow = document.querySelector<HTMLElement>('.document-random-row')
      const workbench = document.querySelector<HTMLElement>('.document-pdf-workbench')
      const inspector = document.querySelector<HTMLElement>('.document-import-inspector')
      const footer = document.querySelector<HTMLElement>('.document-import-footer')
      const bodyStyle = body ? getComputedStyle(body) : null
      const randomRowStyle = randomRow ? getComputedStyle(randomRow) : null
      const footerStyle = footer ? getComputedStyle(footer) : null

      if (!dialog || !body || !preview || !randomRow || !workbench || !inspector || !footer) issues.push('document import native regions missing')
      if (bodyStyle?.display !== 'grid') issues.push('document import body is not grid')
      if ((bodyStyle?.gridTemplateColumns.split(' ').length ?? 0) < 3) issues.push(`document import desktop columns collapsed: ${bodyStyle?.gridTemplateColumns}`)
      if (randomRowStyle?.display !== 'grid') issues.push('document random row is not grid')
      if (footerStyle?.display !== 'grid') issues.push('document footer is not grid')
      if (dialog && dialog.scrollWidth > dialog.clientWidth + 2) issues.push('document dialog has horizontal overflow')
      if (preview && preview.scrollWidth > preview.clientWidth + 2) issues.push('document preview column has horizontal overflow')
      if (workbench && workbench.scrollWidth > workbench.clientWidth + 2) issues.push('document workbench has horizontal overflow')
      if (inspector && inspector.scrollWidth > inspector.clientWidth + 2) issues.push('document inspector has horizontal overflow')
      const content = document.querySelector<HTMLElement>('.document-import-content')
      if (content) content.scrollTop = content.scrollHeight
      if (footer && dialog && footer.getBoundingClientRect().bottom > dialog.getBoundingClientRect().bottom + 2) issues.push('document footer is clipped outside dialog')
      return issues
    })
    expect(importLayoutIssues).toEqual([])

    await page.keyboard.press('Tab')
    await expect.poll(async () => importDialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)
    await importDialog.evaluate((root) => root.setAttribute('data-dialog-busy', 'true'))
    await page.keyboard.press('Escape')
    await expect(importDialog).toBeVisible()
    await importDialog.evaluate((root) => root.removeAttribute('data-dialog-busy'))
    await page.keyboard.press('Escape')
    await expect(importDialog).toBeHidden()
    await expect(importTrigger).toBeFocused()

    for (let iteration = 0; iteration < 10; iteration += 1) {
      await importTrigger.click()
      await expect(importDialog).toBeVisible()
      await importDialog.getByTitle('关闭').click()
      await expect(importDialog).toBeHidden()
      await expect(importTrigger).toBeFocused()
    }

    await importTrigger.click()
    await expect(importDialog).toBeVisible()
    await importDialog.click({ position: { x: 2, y: 2 } })
    await expect(importDialog).toBeHidden()
    await expect(importTrigger).toBeFocused()

    await importTrigger.click()
    const fileChooserPromise = page.waitForEvent('filechooser')
    await importDialog.locator('.document-import-toolbar').getByRole('button', { name: '选择文档', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles({
      name: 'focus-restore.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('焦点恢复验收\n\n导入完成后应返回原始触发按钮。'),
    })
    await expect(importDialog.locator('.document-preview-item')).toBeVisible()
    const directSave = importDialog.getByRole('button', { name: '直接保存', exact: true })
    await expect(directSave).toBeEnabled()
    await directSave.click()
    await expect(importDialog).toBeHidden()
    await expect(importTrigger).toBeFocused()

    // 中文注释：先收起导入任务 Sheet，顺带验收退场动画确实播放。
    // 用 MutationObserver 记录 closing 是否出现过，避免轮询在 300ms 退场窗口里抓空。
    await page.evaluate(() => {
      const sheet = document.querySelector('.import-tasks-sheet')
      const overlay = document.querySelector('.import-tasks-sheet-overlay')
      const seen = { sheet: false, overlay: false }
      ;(window as unknown as { __exitAnimation: typeof seen }).__exitAnimation = seen
      for (const [key, node] of [['sheet', sheet], ['overlay', overlay]] as const) {
        if (!node) continue
        new MutationObserver(() => {
          if (node.classList.contains('closing')) seen[key] = true
        }).observe(node, { attributes: true, attributeFilter: ['class'] })
      }
    })
    await page.keyboard.press('Escape')
    await expect(importTasksSheet).toBeHidden()
    // 中文注释：CSS 早就写好了退场关键帧，但 JS 从未切换 closing，弹层是瞬间消失的；这里守住接线。
    expect(await page.evaluate(() => (window as unknown as { __exitAnimation: { sheet: boolean, overlay: boolean } }).__exitAnimation)).toEqual({ sheet: true, overlay: true })

    await openMaterialLibraryAction(page, '背景库')
    const settingsOverlay = page.locator('.system-settings-overlay')
    await expect(settingsOverlay).toBeVisible()
    const backgroundTrigger = settingsOverlay.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first()
    await backgroundTrigger.click()
    const backgroundDialog = page.locator('.background-library-backdrop')
    await expect(backgroundDialog).toBeVisible()
    await expect(backgroundDialog).toHaveAttribute('aria-modal', 'true')
    const backgroundScrollIssues = await backgroundDialog.evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.background-library-panel')
      const grid = root.querySelector<HTMLElement>('.background-library-grid')
      const panelRect = panel?.getBoundingClientRect()
      const gridRect = grid?.getBoundingClientRect()
      const gridStyle = grid ? getComputedStyle(grid) : null
      const issues: string[] = []

      if (!panel || !grid || !panelRect || !gridRect) return ['background dialog scroll regions missing']
      if (!['auto', 'scroll'].includes(gridStyle?.overflowY ?? '')) issues.push(`background grid is not a scroll container: ${gridStyle?.overflowY}`)
      if (gridRect.bottom > panelRect.bottom + 1) issues.push('background grid is clipped outside dialog')
      if (grid.clientHeight < 120) issues.push(`background grid is too short: ${grid.clientHeight}`)
      return issues
    })
    expect(backgroundScrollIssues).toEqual([])
    const backgroundCard = backgroundDialog.locator('[data-background-asset-id]').first()
    const backgroundMenuTrigger = testInfo.project.use.isMobile
      ? backgroundCard.getByTitle('更多背景操作')
      : backgroundCard
    if (testInfo.project.use.isMobile) {
      await backgroundMenuTrigger.click()
    } else {
      await backgroundMenuTrigger.focus()
      await page.keyboard.press('Shift+F10')
    }
    const backgroundMenu = page.getByRole('menu', { name: '安静纸色 操作' })
    await expect(backgroundMenu.getByRole('menuitem', { name: '查看详情' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(backgroundMenu.getByRole('menuitem', { name: '设为当前' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(backgroundMenuTrigger).toBeFocused()
    await page.keyboard.press('Tab')
    await expect.poll(async () => backgroundDialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)
    if (testInfo.project.use.isMobile) {
      await page.keyboard.press('Shift+Tab')
      await expect(backgroundMenuTrigger).toBeFocused()
    }
    await page.keyboard.press('Escape')
    await expect(backgroundDialog).toBeHidden()
    await expect(backgroundTrigger).toBeFocused()

    // 中文注释：收起设置对话框，回到素材库页面层继续素材弹层验收。
    await page.keyboard.press('Escape')
    await expect(settingsOverlay).toBeHidden()

    await workspaceModuleButton(page, 'materials').click()
    const materialTrigger = page.locator('[data-material-group-id] .material-library-card-main').first()
    await materialTrigger.click()
    const materialDialog = page.locator('.material-library-dialog-overlay')
    await expect(materialDialog).toBeVisible()
    await expect(materialDialog).toHaveAttribute('aria-modal', 'true')
    await expect(materialDialog.locator('.bulk-area')).toBeHidden()
    await expect(materialDialog.locator('.material-filter-field').first()).toBeHidden()
    await materialDialog.getByText('添加素材', { exact: true }).click()

    const materialLayoutIssues = await page.evaluate(() => {
      const issues: string[] = []
      const dialog = document.querySelector<HTMLElement>('.material-library-dialog')
      const body = document.querySelector<HTMLElement>('.material-library-dialog-body')
      const bulk = document.querySelector<HTMLElement>('.material-library-dialog-body > .material-add-disclosure > .bulk-area')
      const tools = document.querySelector<HTMLElement>('.material-library-dialog-body > .list-tools')
      const list = document.querySelector<HTMLElement>('.material-library-dialog-body > .material-list')
      const row = document.querySelector<HTMLElement>('.material-library-dialog .material-row')
      const rowDisplay = row?.querySelector<HTMLElement>('.material-display')
      const rowActions = row?.querySelector<HTMLElement>('.row-actions')
      const legacyHeader = document.querySelector<HTMLElement>('.material-library-dialog-body > .panel-heading')
      const bodyStyle = body ? getComputedStyle(body) : null
      const bulkStyle = bulk ? getComputedStyle(bulk) : null
      const toolsStyle = tools ? getComputedStyle(tools) : null
      const rowStyle = row ? getComputedStyle(row) : null
      const rowRect = row?.getBoundingClientRect()
      const displayRect = rowDisplay?.getBoundingClientRect()
      const actionsRect = rowActions?.getBoundingClientRect()

      if (!dialog || !body || !bulk || !tools || !list || !row || !rowDisplay || !rowActions) issues.push('material dialog native regions missing')
      if (legacyHeader) issues.push('material dialog still renders legacy panel heading')
      if (bodyStyle?.display !== 'flex') issues.push('material dialog body is not flex shell')
      if (bulkStyle?.display !== 'grid') issues.push('material bulk editor is not grid')
      if (toolsStyle?.display !== 'grid') issues.push('material tools are not grid')
      if (rowStyle?.display !== 'grid') issues.push('material row is not grid')
      if ((rowStyle?.gridTemplateColumns.split(' ').length ?? 0) < 4) issues.push(`material row columns collapsed: ${rowStyle?.gridTemplateColumns}`)
      if (dialog && dialog.scrollWidth > dialog.clientWidth + 2) issues.push('material dialog has horizontal overflow')
      if (tools && tools.scrollWidth > tools.clientWidth + 2) issues.push('material tools have horizontal overflow')
      if (list && list.scrollWidth > list.clientWidth + 2) issues.push('material list has horizontal overflow')
      if (rowRect && displayRect && actionsRect && (displayRect.left <= rowRect.left || actionsRect.left <= displayRect.left)) issues.push('material row visual order is invalid')
      return issues
    })
    expect(materialLayoutIssues).toEqual([])

    // 中文注释：行菜单与库工具都按焦点离开关闭；Safari 按下操作按钮时不能提前关闭浮层。
    await materialDialog.getByRole('button', { name: '更多素材操作', exact: true }).first().click()
    await materialDialog.getByRole('group', { name: '素材操作', exact: true }).getByRole('button', { name: '删除', exact: true }).click()
    const rowDeleteConfirm = page.locator('[data-confirm-dialog]')
    await expect(rowDeleteConfirm).toBeVisible()
    await rowDeleteConfirm.getByRole('button', { name: '取消', exact: true }).click()
    await expect(rowDeleteConfirm).toBeHidden()

    await materialDialog.getByRole('button', { name: '筛选与库操作', exact: true }).click()
    const filterDialog = page.getByRole('dialog', { name: '筛选条件', exact: true })
    await filterDialog.getByText('高级筛选与库操作', { exact: true }).click()
    await filterDialog.getByRole('button', { name: '全选', exact: true }).click()
    await expect(materialDialog.locator('.batch-tools')).toBeVisible()
    await materialDialog.locator('.batch-tools').getByRole('button', { name: '移入回收站', exact: true }).click()
    const deleteConfirm = page.getByRole('dialog', { name: '移入回收站', exact: true })
    await expect(deleteConfirm).toBeVisible()
    const confirmLayerReport = await page.evaluate(() => {
      const confirm = document.querySelector<HTMLElement>('[data-confirm-dialog]')?.closest<HTMLElement>('.native-dialog-overlay[data-dialog-root]')
      const material = document.querySelector<HTMLElement>('.material-library-dialog-overlay')
      if (!confirm || !material) return 'confirm or material dialog missing'
      const confirmZ = Number(getComputedStyle(confirm).zIndex)
      const materialZ = Number(getComputedStyle(material).zIndex)
      return confirmZ > materialZ ? '' : `confirm z-index ${confirmZ} <= material z-index ${materialZ}`
    })
    expect(confirmLayerReport).toBe('')
    await deleteConfirm.getByRole('button', { name: '保留素材', exact: true }).click()
    await expect(deleteConfirm).toBeHidden()

    await materialDialog.getByRole('button', { name: '复杂素材', exact: true }).click()
    const complexLayoutIssues = await page.evaluate(() => {
      const issues: string[] = []
      const editor = document.querySelector<HTMLElement>('.material-library-dialog .complex-material-editor')
      const splitRow = document.querySelector<HTMLElement>('.material-library-dialog .complex-split-row')
      const importEntry = document.querySelector<HTMLElement>('.material-library-dialog .complex-document-import')
      const dropZone = document.querySelector<HTMLElement>('.material-library-dialog .image-drop-zone')
      const dropCopy = document.querySelector<HTMLElement>('.material-library-dialog .image-drop-copy')
      const dropAction = document.querySelector<HTMLElement>('.material-library-dialog .image-drop-action')
      const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('.material-library-dialog input[type="file"]'))

      if (!editor || getComputedStyle(editor).display !== 'grid') issues.push('complex material editor is not grid')
      if (!splitRow || getComputedStyle(splitRow).display !== 'grid') issues.push('complex split row is not grid')
      if (!importEntry || getComputedStyle(importEntry).display !== 'grid') issues.push('complex import entry is not grid')
      if (!dropZone || getComputedStyle(dropZone).display !== 'grid') issues.push('complex image drop zone is not grid')
      if (!dropCopy || getComputedStyle(dropCopy).display !== 'grid') issues.push('complex image copy is not native grid')
      if (!dropAction || !dropAction.classList.contains('native-action-button')) issues.push('complex image action is not native button')
      if (fileInputs.some((input) => {
        const rect = input.getBoundingClientRect()
        return rect.width > 2 || rect.height > 2
      })) issues.push('native file input is visible in material dialog')
      if (editor && editor.scrollWidth > editor.clientWidth + 2) issues.push('complex material editor has horizontal overflow')
      return issues
    })
    expect(complexLayoutIssues).toEqual([])

    await page.keyboard.press('Tab')
    await expect.poll(async () => materialDialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(materialDialog).toBeHidden()
    await expect(materialTrigger).toBeFocused()

  })

  test('mobile and dark mode keep safe-area and native material constraints', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)
    // 中文注释：桌面 WebKit 的 env(safe-area-inset-*) 恒为 0，通过可覆盖变量模拟灵动岛 iPhone 的真实安全区。
    await page.addStyleTag({ content: ':root { --apple-safe-area-top: 59px; --apple-safe-area-bottom: 34px; }' })

    const mobileNav = page.locator('.mobile-nav')
    await expect(mobileNav).toBeVisible()
    // 中文注释：主导航由模块注册表驱动，并保留一个「更多」入口；Apple Tab Bar 最多承载五项。
    expect(mobileNavigationItemCount).toBeLessThanOrEqual(5)
    await expect(mobileNav.getByRole('button')).toHaveCount(mobileNavigationItemCount)
    await mobileNav.getByRole('button', { name: '应试' }).click()
    await expect(page.getByTestId('exam-workspace')).toBeVisible()
    await mobileNav.getByRole('button', { name: '素材' }).click()
    await expect(page.locator('.material-library-page')).toBeVisible()
    await expect(mobileNav.getByRole('button', { name: '更多' })).toBeVisible()
    expect(await mobileNav.evaluate((nav) => nav.scrollWidth - nav.clientWidth)).toBeLessThanOrEqual(1)

    const moreTrigger = mobileNav.getByRole('button', { name: '更多' })
    await moreTrigger.click()
    const moreSheet = page.getByRole('dialog', { name: '更多', exact: true })
    await expect(moreSheet).toBeVisible()
    const moreSheetIssues = await moreSheet.evaluate((overlay) => {
      const issues: string[] = []
      const sheet = overlay.querySelector<HTMLElement>('.mobile-more-sheet')
      const header = sheet?.querySelector<HTMLElement>('.native-sheet-header')
      if (!sheet || !header) return ['mobile more sheet regions missing']
      const sheetRect = sheet.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      if (sheetRect.height >= window.innerHeight - 8) issues.push('mobile more sheet unnecessarily fills the viewport')
      if (sheetRect.top < 67) issues.push('mobile more sheet enters the simulated top safe area')
      if (Math.abs(sheetRect.bottom - window.innerHeight) > 1) issues.push('mobile more sheet is not bottom aligned')
      if (headerRect.top < sheetRect.top - 1) issues.push('mobile more sheet header escapes its surface')
      return issues
    })
    expect(moreSheetIssues).toEqual([])
    // 中文注释：「更多」内容同样由模块注册表驱动，避免新增工作区后视觉契约继续写死旧数量。
    await expect(moreSheet.locator('[data-mobile-more-module]')).toHaveCount(mobileMoreItemCount)
    await page.keyboard.press('Escape')
    await expect(moreSheet).toBeHidden()
    await expect(moreTrigger).toBeFocused()

    await page.locator('.mobile-nav').getByRole('button', { name: '学习' }).click()
    await expect(page.locator('.memory-workspace-page')).toBeVisible()

    const report = await page.evaluate(() => {
      const issues: string[] = []
      const nav = document.querySelector<HTMLElement>('.mobile-nav')
      const topbarActions = document.querySelector<HTMLElement>('.topbar-actions')
      const topbar = document.querySelector<HTMLElement>('.topbar')
      const topbarContext = document.querySelector<HTMLElement>('.topbar-context')
      const appShell = document.querySelector<HTMLElement>('.app-shell')
      const navButtons = [...document.querySelectorAll<HTMLElement>('.mobile-nav-item')]
      const navStyle = nav ? getComputedStyle(nav) : null
      const topbarActionsStyle = topbarActions ? getComputedStyle(topbarActions) : null
      const topbarStyle = topbar ? getComputedStyle(topbar) : null
      const shellStyle = appShell ? getComputedStyle(appShell) : null
      const navButtonWidths = navButtons.map((button) => button.getBoundingClientRect().width)

      if (!nav || nav.getBoundingClientRect().bottom > window.innerHeight + 1) issues.push('mobile nav exceeds viewport')
      if (nav && (nav.getBoundingClientRect().left < 7 || nav.getBoundingClientRect().right > window.innerWidth - 7)) issues.push('mobile nav is not a floating functional layer')
      if (navButtonWidths.length && Math.max(...navButtonWidths) - Math.min(...navButtonWidths) > 1) issues.push('mobile nav items are not evenly distributed')
      if (nav && navButtons.length) {
        const navRect = nav.getBoundingClientRect()
        const lastRect = navButtons.at(-1)?.getBoundingClientRect()
        if (!lastRect || navRect.right - lastRect.right > 7) issues.push('mobile nav leaves trailing empty space')
      }
      if (!navStyle?.paddingBottom.includes('px')) issues.push('mobile nav safe-area padding not computed')
      if (navStyle?.borderRadius !== '18px') issues.push(`mobile nav radius is not overlay scale: ${navStyle?.borderRadius}`)
      if (!navStyle?.backdropFilter.includes('blur')) issues.push('mobile nav material missing blur')
      if (!topbar || Math.abs(topbar.getBoundingClientRect().top) > 1) issues.push('topbar does not start at the viewport edge')
      if (!topbarStyle || Math.abs(Number.parseFloat(topbarStyle.paddingTop) - 67) > 1) issues.push('topbar does not own exactly one top safe-area inset')
      if (!topbarContext || topbarContext.getBoundingClientRect().top < 66) issues.push('topbar content enters the simulated safe area')
      if (!appShell || Math.abs(appShell.getBoundingClientRect().top) > 1 || Number.parseFloat(shellStyle?.paddingTop ?? '') > 1) issues.push('app shell duplicates the top safe-area inset')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('horizontal overflow on mobile')
      if (topbarActionsStyle?.backdropFilter !== 'none') issues.push('opaque topbar actions should not pay for backdrop blur')
      if (shellStyle?.backgroundColor === 'rgb(255, 255, 255)') issues.push('dark mode shell stayed pure white')
      return issues
    })

    expect(report).toEqual([])

    await page.locator('.mobile-nav').getByRole('button', { name: '素材' }).click()
    await expect(page.locator('.workspace-module-materials')).toBeVisible()
    await page.locator('[data-material-group-id] .material-library-card-main').first().click()
    await expect(page.locator('.material-library-dialog-overlay')).toBeVisible()
    await page.locator('.material-library-dialog .material-display-button').first().click()
    const materialDetail = page.locator('.material-detail-dialog')
    await expect(materialDetail).toBeVisible()
    const materialDetailIssues = await materialDetail.evaluate((dialog) => {
      const issues: string[] = []
      const header = dialog.querySelector<HTMLElement>('.material-detail-header')
      const content = header?.firstElementChild as HTMLElement | null
      if (!header || !content) return ['mobile material detail header missing']
      if (Math.abs(dialog.getBoundingClientRect().top) > 1) issues.push('mobile material detail does not start at the viewport edge')
      if (Math.abs(Number.parseFloat(getComputedStyle(header).paddingTop) - 67) > 1) issues.push('mobile material detail does not own exactly one top safe-area inset')
      if (content.getBoundingClientRect().top < 66) issues.push('mobile material detail content enters the simulated safe area')
      return issues
    })
    expect(materialDetailIssues).toEqual([])
    await materialDetail.getByTitle('关闭').click()
    await expect(materialDetail).toBeHidden()
    await expect(page.locator('.material-filter-field').first()).toBeHidden()
    await page.getByRole('button', { name: '筛选与库操作', exact: true }).click()
    await page.getByRole('dialog', { name: '筛选与库操作', exact: true }).getByText('高级筛选与库操作', { exact: true }).click()

    const materialDialogReport = await page.evaluate(() => {
      const issues: string[] = []
      const body = document.querySelector<HTMLElement>('.material-library-dialog-body')
      const list = document.querySelector<HTMLElement>('.material-library-dialog-body > .material-list')
      const tools = document.querySelector<HTMLElement>('.material-library-dialog-body > .list-tools')
      const filters = [...document.querySelectorAll<HTMLElement>('.material-filter-content .material-filter-field')]

      if (!body || !list || !tools) issues.push('mobile material regions missing')
      if (list && getComputedStyle(list).overscrollBehaviorY !== 'auto') issues.push('mobile material list blocks outer scrolling')
      if (tools && tools.scrollWidth > tools.clientWidth + 1) issues.push('mobile material tools overflow horizontally')
      if (filters.length < 7) issues.push(`mobile material filters missing: ${filters.length}`)
      for (const [index, filter] of filters.entries()) {
        const rect = filter.getBoundingClientRect()
        const style = getComputedStyle(filter)
        if (style.display === 'none' || rect.width < 1 || rect.height < 1) issues.push(`mobile material filter ${index} is hidden`)
      }
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('mobile material dialog creates horizontal overflow')
      return issues
    })

    expect(materialDialogReport).toEqual([])
  })

  test('200 percent effective zoom keeps primary navigation visible and operable', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 800 })
    await openApp(page)
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })

    const nav = page.locator('.mobile-nav')
    await expect(nav).toBeVisible()
    await expect(nav.getByRole('button')).toHaveCount(mobileNavigationItemCount)
    const report = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll<HTMLElement>('.mobile-nav button')]
      return {
        horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
        undersizedTargets: buttons.filter((button) => {
          const rect = button.getBoundingClientRect()
          return rect.width < 44 || rect.height < 44
        }).length,
      }
    })

    expect(report.horizontalOverflow).toBeLessThanOrEqual(1)
    expect(report.undersizedTargets).toBe(0)
    await nav.getByRole('button', { name: '更多' }).click()
    await expect(page.getByRole('dialog', { name: '更多', exact: true })).toBeVisible()
  })

  test('mobile workflow launcher keeps sheet geometry and touch targets', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)
    await page.addStyleTag({ content: ':root { --apple-safe-area-top: 59px; --apple-safe-area-bottom: 34px; }' })
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('random-token-studio:open-workflow-launcher')))

    const dialog = page.locator('.workflow-launcher-dialog')
    await expect(dialog).toBeVisible()
    const sheetReport = await dialog.evaluate((root) => {
      const close = root.querySelector<HTMLElement>('button[aria-label="关闭"]')
      const rootRect = root.getBoundingClientRect()
      const closeRect = close?.getBoundingClientRect()
      return {
        bottomOffset: window.innerHeight - rootRect.bottom,
        closeHeight: closeRect?.height ?? 0,
        closeWidth: closeRect?.width ?? 0,
        headerDirection: getComputedStyle(root.querySelector('.native-dialog-header') as HTMLElement).flexDirection,
        radius: getComputedStyle(root).borderTopLeftRadius,
        top: rootRect.top,
        headerTop: closeRect?.top ?? 0,
      }
    })
    expect(sheetReport.bottomOffset).toBeLessThanOrEqual(1)
    expect(sheetReport.closeHeight).toBeGreaterThanOrEqual(43.5)
    expect(sheetReport.closeWidth).toBeGreaterThanOrEqual(43.5)
    expect(sheetReport.headerDirection).toBe('row')
    expect(sheetReport.radius).toBe('0px')
    expect(sheetReport.top).toBeGreaterThanOrEqual(0)
    expect(sheetReport.headerTop).toBeGreaterThanOrEqual(59)

    await dialog.getByRole('button', { name: /抽签/ }).click()
    const advanced = dialog.locator('.workflow-advanced-preview summary')
    await expect(advanced).toBeVisible()
    expect(await advanced.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })

  test('400 percent equivalent reflow keeps the core task inside 320 CSS pixels', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openApp(page)

    const nav = page.locator('.mobile-nav')
    await expect(nav).toBeVisible()
    const report = await page.evaluate(() => ({
      horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
      clippedPrimaryActions: [...document.querySelectorAll<HTMLElement>('.mobile-nav button')].filter((button) => {
        const rect = button.getBoundingClientRect()
        return rect.left < 0 || rect.right > window.innerWidth || rect.width < 44 || rect.height < 44
      }).length,
    }))

    expect(report.horizontalOverflow).toBeLessThanOrEqual(1)
    expect(report.clippedPrimaryActions).toBe(0)
    await nav.getByRole('button', { name: '生成' }).click()
    await dismissGenerationNavigationScope(page)
    await expect(page.locator('.generator-workspace-page h1')).toHaveCount(1)
  })
})

// 序列行为沿用真实 UI 与写入协议；回执 ID 故意不连续，避免从素材分页猜测撤回对象。
async function openMaterialSeriesComposer(page: Page, data = appData()) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openApp(page, data)
  await openWorkspaceModule(page, 'materials')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const composer = page.locator('.material-library-dialog .material-add-disclosure')
  if (!(await composer.getAttribute('open') === '')) await composer.locator('summary').click()
  const draft = page.getByLabel('按行添加素材，每行一条')
  await expect(draft).toBeVisible()
  return { composer, draft }
}

async function openMaterialSeriesDialog(page: Page) {
  await page.getByRole('button', { name: '生成序列…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '生成序列', exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}

async function mockMaterialSeriesWrites(page: Page, data: ReturnType<typeof appData>) {
  type Write = { groupId: number; rawText: string; autoDeduplicate: boolean; requestId?: string }
  const writes: Write[] = []
  const deletes: number[][] = []
  const receipts = new Map<string, { message: string; insertedIds: number[]; insertedValues: string[] }>()
  let nextId = 9101
  let version = 100
  let resourceLoads = 0
  let fullLoads = 0
  const template = data.items[0]
  const updatePage = () => { data.materialPage = { ...data.materialPage, total: data.items.length } }
  const change = (command: string) => ({ mode: 'invalidation', change: { command, eventId: ++version, resources: [{ name: 'materials', version, scope: { groupIds: [1] } }] } })
  await page.route('**/api/add_items', async (route) => {
    const payload = route.request().postDataJSON() as Write
    writes.push(payload)
    let result = payload.requestId ? receipts.get(payload.requestId) : undefined
    if (!result) {
      const seen = new Set(data.items.filter((item) => item.groupId === payload.groupId).map((item) => item.value))
      const insertedValues = payload.rawText.split(/\r\n|\r|\n/).filter((value) => {
        if (payload.autoDeduplicate && seen.has(value)) return false
        seen.add(value)
        return true
      })
      const insertedIds = insertedValues.map(() => { const id = nextId; nextId += 3; return id })
      data.items.push(...insertedValues.map((value, index) => ({ ...template, groupId: payload.groupId, id: insertedIds[index], value })))
      updatePage()
      result = { message: `已新增 ${insertedIds.length} 条素材`, insertedIds, insertedValues }
      if (payload.requestId) receipts.set(payload.requestId, result)
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...result, data, response: change('add_items') }) })
  })
  await page.route('**/api/batch_delete_items', async (route) => {
    const { ids } = route.request().postDataJSON() as { ids: number[] }
    deletes.push(ids)
    data.items = data.items.filter((item) => !ids.includes(item.id))
    updatePage()
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '已撤回', data, response: change('batch_delete_items') }) })
  })
  await page.route('**/api/save_app_settings', async (route) => {
    Object.assign(data.settings, route.request().postDataJSON().settings)
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  await page.route('**/api/load_app_data', async (route) => {
    fullLoads += 1
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  await page.route('**/api/load_app_resources', async (route) => {
    resourceLoads += 1
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      resources: { materials: { activeGroupId: 1, groups: data.groups, items: data.items, materialPage: data.materialPage } },
      versions: { materials: version },
    }) })
  })
  return { writes, deletes, receipts, resourceLoads: () => resourceLoads, fullLoads: () => fullLoads }
}

test('material series preserves manual drafts across large-integer save, receipt undo and repeated refresh', async ({ page }) => {
  const data = appData()
  const { composer, draft } = await openMaterialSeriesComposer(page, data)
  const api = await mockMaterialSeriesWrites(page, data)
  const manual = '尚未提交的手工文本\n保留第二行'
  await draft.fill(manual)
  const dialog = await openMaterialSeriesDialog(page)
  await dialog.getByLabel('起始数值', { exact: true }).fill('9007199254740993')
  await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('9007199254740995')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('9007199254740993\n9007199254740994\n9007199254740995')
  await dialog.getByRole('button', { name: '保存 3 条素材', exact: true }).click()
  await expect(dialog).toContainText('本次已保存 3 条')
  expect(api.writes).toHaveLength(1)
  expect(api.writes[0]).toMatchObject({ groupId: 1, rawText: '9007199254740993\n9007199254740994\n9007199254740995', autoDeduplicate: true })
  expect(api.writes[0].requestId).toBeTruthy()
  await expect.poll(api.resourceLoads).toBeGreaterThan(0)
  await expect(draft).toHaveValue(manual)
  const resourceBeforeUndo = api.resourceLoads()
  await dialog.getByRole('button', { name: '撤回保存', exact: true }).click()
  await expect(dialog).toContainText('已撤回最近一次保存')
  expect(api.deletes).toEqual([[9101, 9104, 9107]])
  await expect.poll(api.resourceLoads).toBeGreaterThan(resourceBeforeUndo)
  await expect(draft).toHaveValue(manual)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  for (let index = 0; index < 2; index += 1) {
    const before = api.fullLoads()
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(api.fullLoads).toBeGreaterThan(before)
    await expect(draft).toHaveValue(manual)
  }
  // 手工保存仍明确消费自己的草稿，后续读取不能重新恢复已保存文本。
  await composer.getByRole('button', { name: '保存素材', exact: true }).click()
  await expect(draft).toHaveValue('')
  const before = api.fullLoads()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(api.fullLoads).toBeGreaterThan(before)
  await expect(draft).toHaveValue('')
})

test('material series follows the saved deduplication switch for repeated values', async ({ page }) => {
  const data = appData()
  data.items[0].value = '1'
  data.items[1].groupId = 1
  data.items[1].value = '2'
  const { composer } = await openMaterialSeriesComposer(page, data)
  const api = await mockMaterialSeriesWrites(page, data)
  await composer.getByRole('checkbox', { name: '自动去重', exact: true }).uncheck()
  await expect.poll(() => data.settings.autoDeduplicate).toBe(false)
  const dialog = await openMaterialSeriesDialog(page)
  await dialog.getByLabel('序列类型').selectOption('list')
  await dialog.getByLabel('列表内容（每行一项）').fill('1\n1\n2')
  await dialog.getByLabel('起始列表位置', { exact: true }).fill('1')
  await dialog.getByLabel('结束列表位置（范围界限）', { exact: true }).fill('3')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await dialog.getByRole('button', { name: '保存 3 条素材', exact: true }).click()
  await expect(dialog).toContainText(/本次已保存 3 条[，\s]*跳过 0 条/)
  expect(api.writes[0]).toMatchObject({ rawText: '1\n1\n2', autoDeduplicate: false })
  expect(data.items.filter((item) => item.groupId === 1 && item.value === '1')).toHaveLength(3)
  await dialog.getByRole('button', { name: '关闭', exact: true }).last().click()
  await composer.getByRole('checkbox', { name: '自动去重', exact: true }).check()
  await expect.poll(() => data.settings.autoDeduplicate).toBe(true)
  await openMaterialSeriesDialog(page)
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  const countBefore = data.items.length
  await dialog.getByRole('button', { name: '保存 3 条素材', exact: true }).click()
  await expect(dialog).toContainText(/本次已保存 0 条[，\s]*跳过 3 条/)
  // 库存未完整加载时由服务端去重；请求内重复先收敛，已有值仍传入真实开关。
  expect(api.writes).toHaveLength(2)
  expect(api.writes[1]).toMatchObject({ rawText: '1\n2', autoDeduplicate: true })
  expect(data.items).toHaveLength(countBefore)
})

test('material series continues the default 5000-item batch without repeating its boundary', async ({ page }) => {
  const data = appData()
  await openMaterialSeriesComposer(page, data)
  const api = await mockMaterialSeriesWrites(page, data)
  const dialog = await openMaterialSeriesDialog(page)
  await dialog.getByLabel('起始数值', { exact: true }).fill('1')
  await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('5002')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue(/\n5000$/)
  await dialog.getByRole('button', { name: '保存 5,000 条素材', exact: true }).click()
  await expect(dialog).toContainText('本次已保存 5,000 条')
  const first = api.writes[0].rawText.split('\n')
  expect(first).toHaveLength(5000)
  expect(first[0]).toBe('1')
  expect(first.at(-1)).toBe('5000')
  await dialog.getByRole('button', { name: '继续生成下一批', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('5001\n5002')
  await dialog.getByRole('button', { name: '保存 2 条素材', exact: true }).click()
  await expect(dialog).toContainText('本次已保存 2 条')
  expect(api.writes[1].rawText).toBe('5001\n5002')
  expect(api.writes[1].requestId).not.toBe(api.writes[0].requestId)
  await expect(dialog.getByRole('button', { name: '继续生成下一批', exact: true })).toHaveCount(0)
})

test('material series persists offline queue content and never reports it as saved', async ({ page, context }) => {
  const data = appData()
  const { draft } = await openMaterialSeriesComposer(page, data)
  const api = await mockMaterialSeriesWrites(page, data)
  await draft.fill('离线时保留的手工草稿')
  const dialog = await openMaterialSeriesDialog(page)
  await dialog.getByLabel('起始数值', { exact: true }).fill('7')
  await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('9')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await context.setOffline(true)
  await dialog.getByRole('button', { name: '保存 3 条素材', exact: true }).click()
  await expect(dialog).toContainText('本次待同步 3 条')
  await expect(dialog).toContainText('本窗口不提供离线队列撤回')
  await expect(dialog.getByRole('button', { name: '撤回保存', exact: true })).toHaveCount(0)
  await expect(draft).toHaveValue('离线时保留的手工草稿')
  expect(api.writes).toHaveLength(0)
  const records = await page.evaluate(() => new Promise<Array<{ id: string; status: string; command: string; payload: Record<string, unknown> }>>((resolve, reject) => {
    const request = indexedDB.open('random-token-studio-offline-v2')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const read = db.transaction('queue', 'readonly').objectStore('queue').getAll()
      read.onerror = () => { db.close(); reject(read.error) }
      read.onsuccess = () => { db.close(); resolve(read.result) }
    }
  }))
  expect(records).toHaveLength(1)
  expect(records[0]).toMatchObject({ command: 'add_items', status: 'pending', payload: { groupId: 1, rawText: '7\n8\n9', autoDeduplicate: true } })
  expect(records[0].id).toBeTruthy()
})

test('material series formats continuous letters and Roman values before explicit append or replace', async ({ page }) => {
  const { draft } = await openMaterialSeriesComposer(page)
  await draft.fill('手工原文')
  const dialog = await openMaterialSeriesDialog(page)
  await dialog.getByLabel('序列类型').selectOption('letters')
  await dialog.getByLabel('字母编号').selectOption('continuous')
  await dialog.getByLabel('起始字母或序号', { exact: true }).fill('z')
  await dialog.getByLabel('结束字母或序号（范围界限）', { exact: true }).fill('ab')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('z\naa\nab')
  await dialog.getByRole('button', { name: '追加至输入框', exact: true }).click()
  await expect(draft).toHaveValue('手工原文\nz\naa\nab')
  await openMaterialSeriesDialog(page)
  await dialog.getByLabel('序列类型').selectOption('roman')
  await dialog.getByLabel('起始数值', { exact: true }).fill('4')
  await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('6')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('iv\nv\nvi')
  await dialog.getByLabel('填入文本方式').selectOption('replace')
  await expect(draft).toHaveValue('手工原文\nz\naa\nab')
  await dialog.getByRole('button', { name: '替换输入框文本', exact: true }).click()
  await expect(draft).toHaveValue('iv\nv\nvi')
})

test('material series wraps exact thousand-digit totals inside the preview card', async ({ page }, testInfo) => {
  const data = appData()
  data.settings.theme = 'dark'
  await openMaterialSeriesComposer(page, data)
  await page.setViewportSize({ width: 1024, height: 820 })
  const dialog = await openMaterialSeriesDialog(page)
  const end = '9'.repeat(1000)
  await dialog.getByLabel('起始数值', { exact: true }).fill('1')
  await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill(end)
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  const summary = dialog.locator('.system-settings-card-head small')
  await expect(summary).toContainText(end.replace(/\B(?=(\d{3})+(?!\d))/g, ','))
  // 容器 overflow:hidden 会掩盖总数被裁切的问题，必须检查实际文本行的边界。
  const textFits = () => summary.evaluate((element) => {
    const parent = element.parentElement!.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    return [...range.getClientRects()].every((rect) => rect.left >= parent.left - 1 && rect.right <= parent.right + 1)
  })
  await expect.poll(textFits).toBe(true)
  await dialog.getByText('格式设置：前后缀、补零', { exact: true }).click()
  await dialog.getByLabel('前缀', { exact: true }).fill('第 ')
  await dialog.getByLabel('后缀', { exact: true }).fill(' 号')
  await dialog.getByLabel('补零位数（0 表示不补零）').fill('8')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue(/^第 00000001 号[\s\S]*第 00005000 号$/)
  await expect(summary).toContainText('本次 5,000 条，可继续生成下一批')
  await expect.poll(textFits).toBe(true)
  await dialog.getByRole('button', { name: '保存 5,000 条素材', exact: true }).click({ trial: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await testInfo.attach('wrapped-total', { body: await dialog.screenshot(), contentType: 'image/png' })
})

for (const failure of ['server error', 'missing receipt'] as const) {
  test(`material series retries a committed batch after ${failure} without inserting it twice`, async ({ page }) => {
    const data = appData()
    data.settings.autoDeduplicate = false
    const { draft } = await openMaterialSeriesComposer(page, data)
    const requests: Array<{ requestId: string; rawText: string; autoDeduplicate: boolean }> = []
    let saved: { insertedIds: number[]; insertedValues: string[] } | null = null
    await page.route('**/api/add_items', async (route) => {
      const payload = route.request().postDataJSON() as typeof requests[number]
      requests.push(payload)
      if (!saved) {
        const values = payload.rawText.split('\n')
        saved = { insertedIds: values.map((_, index) => 9901 + index * 3), insertedValues: values }
        data.items.push(...values.map((value, index) => ({ ...data.items[0], id: saved!.insertedIds[index], groupId: 1, value })))
      }
      if (requests.length === 1) return route.fulfill({
        status: failure === 'server error' ? 500 : 200,
        contentType: 'application/json',
        body: JSON.stringify(failure === 'server error' ? { error: '提交后的列表读取失败' } : { message: '已新增素材', data }),
      })
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...saved, message: '原请求已确认', data }) })
    })
    await draft.fill('保留未保存草稿')
    const dialog = await openMaterialSeriesDialog(page)
    await dialog.getByLabel('起始数值', { exact: true }).fill('81')
    await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('82')
    await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
    const save = dialog.getByRole('button', { name: '保存 2 条素材', exact: true })
    await save.click()
    await expect(dialog).toContainText(failure === 'server error' ? '提交后的列表读取失败' : '保存回执不完整')
    await expect(save).toBeEnabled()
    await expect(dialog.getByLabel('序列预览内容')).toHaveValue('81\n82')
    await save.click()
    await expect(dialog).toContainText('本次已保存 2 条')
    expect(requests).toHaveLength(2)
    expect(requests[0].requestId).toBeTruthy()
    expect(requests[1]).toEqual(requests[0])
    expect(data.items.filter((item) => item.value === '81' || item.value === '82')).toHaveLength(2)
    await expect(draft).toHaveValue('保留未保存草稿')
  })
}

test('material series uses the full custom list by default and respects an edited subrange', async ({ page }) => {
  await openMaterialSeriesComposer(page)
  const dialog = await openMaterialSeriesDialog(page)
  await dialog.getByLabel('序列类型').selectOption('list')
  const list = dialog.getByLabel('列表内容（每行一项）')
  await list.fill('甲\n乙\n丙')
  await expect(dialog.getByLabel('结束列表位置（范围界限）', { exact: true })).toHaveValue('3')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('甲\n乙\n丙')
  await dialog.getByLabel('起始列表位置', { exact: true }).fill('2')
  await list.fill('甲\n乙\n丙\n丁')
  await expect(dialog.getByLabel('结束列表位置（范围界限）', { exact: true })).toHaveValue('3')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('乙\n丙')
})

test('material series entry keeps an inset recovery action after the composer module fails', async ({ page }, testInfo) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', 'source module fault injection requires the Vite dev server')
  await page.setViewportSize({ width: 1024, height: 820 })
  await page.route(/\/src\/modules\/materialComposerPanel\.tsx(?:\?.*)?$/, (route) => {
    if (!new URL(route.request().url()).searchParams.has('retry')) return route.abort()
    return route.continue()
  })
  await openApp(page)
  await openWorkspaceModule(page, 'materials')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const status = page.getByRole('status').filter({ hasText: '素材录入暂时无法加载' })
  await expect(status).toBeVisible()
  const inset = await status.evaluate((element) => {
    const parent = element.parentElement!.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    return [...range.getClientRects()].every((rect) => rect.left >= parent.left + 12 && rect.right <= parent.right - 12)
  })
  expect(inset).toBe(true)
  await status.getByRole('button', { name: '重试加载素材录入' }).click({ trial: true })
  await testInfo.attach('composer-recovery', { body: await page.locator('.material-library-dialog').screenshot(), contentType: 'image/png' })
  await status.getByRole('button', { name: '重试加载素材录入' }).click()
  await expect(page.locator('.material-add-disclosure')).toBeVisible()
  await expect(page.getByText('页面遇到异常', { exact: true })).toHaveCount(0)
})

test('material series reopens directly after a successful fallback load and preserves parameters', async ({ page }, testInfo) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', 'source module fault injection requires the Vite dev server')
  const moduleRequests: string[] = []
  await page.route(/\/src\/modules\/MaterialSeriesDialog\.tsx(?:\?.*)?$/, (route) => {
    const url = route.request().url()
    moduleRequests.push(url)
    if (!new URL(url).searchParams.has('retry')) return route.abort()
    return route.continue()
  })
  const { draft } = await openMaterialSeriesComposer(page)
  const manual = '故障恢复后仍需保留的手工草稿'
  await draft.fill(manual)
  await page.getByRole('button', { name: '生成序列…', exact: true }).click()
  const retry = page.getByRole('button', { name: '重试加载序列生成', exact: true })
  await expect(retry).toBeVisible()
  await retry.click()
  const dialog = page.getByRole('dialog', { name: '生成序列', exact: true })
  await expect(dialog).toBeVisible()
  expect(moduleRequests.some((url) => new URL(url).searchParams.has('retry'))).toBe(true)
  await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('7')
  await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(dialog.getByLabel('序列预览内容')).toHaveValue('1\n2\n3\n4\n5\n6\n7')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // 成功恢复的组件可直接复用；重开只恢复参数，不沿用上一窗口的预览或保存状态。
  await page.getByRole('button', { name: '生成序列…', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(retry).toHaveCount(0)
  await expect(dialog.getByLabel('结束数值（范围界限）', { exact: true })).toHaveValue('7')
  await expect(dialog.getByRole('button', { name: '生成预览', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: '保存素材', exact: true })).toBeDisabled()
  await expect(draft).toHaveValue(manual)
  await expect(page.getByText('页面遇到异常', { exact: true })).toHaveCount(0)
  await testInfo.attach('reopened-series-after-fallback', { body: await dialog.screenshot(), contentType: 'image/png' })
})


// Figma 标签确认态需在真实列表回执后收起；空列表不能恢复为初始快照。
test('Figma tag deletion preserves cancel and renders the confirmed empty result', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const data = appData()
  Object.assign(data, { tagStats: [{ name: '验收标签', materialCount: 1, quoteCount: 0 }] })
  await openApp(page, data)
  let deleted = false
  let deletes = 0
  await page.route('**/api/load_tag_center', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    tags: deleted ? [] : [{ name: '验收标签', materialCount: 1, quoteCount: 0, materialGroupCount: 1, quoteGroupCount: 0, totalCount: 1, color: null, groupName: null }],
    total: deleted ? 0 : 1,
    summary: { materialCount: deleted ? 0 : 1, quoteCount: 0 },
  }) }))
  await page.route('**/api/delete_tag', (route) => {
    deleted = true
    deletes += 1
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '已删除标签', data }) })
  })
  await page.getByLabel('打开设置').click()
  const settings = page.getByRole('dialog', { name: '系统设置', exact: true })
  await settings.getByRole('radio', { name: '高级', exact: true }).click()
  const panel = settings.locator('.tag-center-panel')
  await expect(panel.locator('.tag-center-row')).toHaveCount(1)
  await panel.locator('.tag-center-row').getByTitle('删除', { exact: true }).click()
  await panel.getByRole('form', { name: '删除标签：验收标签', exact: true }).getByRole('button', { name: '取消', exact: true }).click()
  expect(deletes).toBe(0)
  await expect(panel.locator('.tag-center-row')).toHaveCount(1)
  await panel.locator('.tag-center-row').getByTitle('删除', { exact: true }).click()
  await panel.getByRole('form', { name: '删除标签：验收标签', exact: true }).getByRole('button', { name: '确认删除', exact: true }).click()
  await expect.poll(() => deletes).toBe(1)
  await expect(panel.locator('.tag-center-row')).toHaveCount(0)
  await expect(panel).toContainText('没有匹配的标签')
})

test('Figma desktop import keeps its three columns reachable at narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 1140, height: 900 })
  await openApp(page)
  await workspaceModuleButton(page, 'materials').click()
  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: '新建导入', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '文档导入拆分' })
  await expect(dialog).toBeVisible()
  for (const width of [1140, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    const issues = await dialog.evaluate((root) => {
      const body = root.querySelector<HTMLElement>('.document-import-body')!
      const preview = root.querySelector<HTMLElement>('.document-import-preview')!
      const workbench = root.querySelector<HTMLElement>('.document-pdf-workbench')!
      const inspector = root.querySelector<HTMLElement>('.document-import-inspector')!
      const panel = root.querySelector<HTMLElement>('.document-import-dialog')!
      const footer = root.querySelector<HTMLElement>('.document-import-footer')!
      const boxes = [preview, workbench, inspector].map((element) => element.getBoundingClientRect())
      const issues: string[] = []
      if (boxes.some((box) => Math.abs(box.top - boxes[0].top) > 1)) issues.push('three columns changed into stacked sections')
      if (getComputedStyle(body).overflowX !== 'auto') issues.push('desktop body cannot scroll to its inspector')
      body.scrollLeft = body.scrollWidth
      if (inspector.getBoundingClientRect().right > body.getBoundingClientRect().right + 2) issues.push('inspector cannot be reached')
      const content = root.querySelector<HTMLElement>('.document-import-content')!
      content.scrollTop = content.scrollHeight
      if (footer.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom + 2) issues.push('footer is clipped')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('workbench creates page overflow')
      return issues
    })
    expect(issues, String(width)).toEqual([])
  }
})


test.describe('desktop Figma theme geometry', () => {
  // 此场景验收鼠标桌面；触屏布局由模块热区与多尺寸用例覆盖。
  test.use({ hasTouch: false, isMobile: false })

test('Figma Web theme keeps desktop hierarchy and shared controls usable in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const data = appData()
  data.settings.theme = 'light'
  await openApp(page, data)
  await page.route('**/api/save_app_settings', async (route) => {
    Object.assign(data.settings, route.request().postDataJSON().settings)
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  const artifactRoot = process.env.FIGMA_IMPLEMENTATION_ARTIFACTS
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.locator('.topbar-more-anchor').getByRole('button', { name: '更多', exact: true }).click()
      await page.getByRole('button', { name: '切换到深色模式', exact: true }).click()
    }
    await expect(page.locator('.app-shell')).toHaveCSS('background-color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(31, 31, 31)')
    const geometry = await page.locator('.topbar').evaluate((bar) => {
      const shell = document.querySelector('.app-shell')!
      const side = document.querySelector('.library-sidebar')!
      const heading = document.querySelector('.module-page-header h1')!
      return { toolbarHeight: Number.parseFloat(getComputedStyle(bar).getPropertyValue('--apple-toolbar-height')), sidebarWidth: Number.parseFloat(getComputedStyle(side).getPropertyValue('--apple-sidebar-width')), bar: bar.getBoundingClientRect().height, sidebar: side.getBoundingClientRect().width, font: getComputedStyle(heading).fontFamily, canvas: getComputedStyle(shell).backgroundColor, overflow: document.documentElement.scrollWidth > window.innerWidth }
    })
    expect(geometry.bar).toBe(geometry.toolbarHeight)
    expect(geometry.sidebar).toBe(geometry.sidebarWidth)
    expect(geometry.font).not.toMatch(/Songti|Palatino|Georgia/)
    expect(geometry.canvas).toBe(theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(31, 31, 31)')
    expect(geometry.overflow).toBe(false)
    const assets = await page.locator('.workspace-design-glyph').evaluateAll((elements) => elements.map((e) => ({ mask: getComputedStyle(e).maskImage, w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })))
    expect(assets.length).toBeGreaterThan(4)
    expect(assets.every((asset) => asset.mask.startsWith('url(') && asset.w > 0 && asset.w === asset.h)).toBe(true)
    if (artifactRoot) await page.screenshot({ path: `${artifactRoot}/generator-${theme}-1440.png` })
  }
  await page.locator('.sidebar-system-button').click()
  await page.getByRole('button', { name: '数据连接', exact: true }).click()
  const connection = page.getByRole('dialog', { name: '数据连接', exact: true })
  await expect(connection.getByRole('textbox').first()).toHaveValue(/MySQL|SQLite/)
  await connection.getByRole('button', { name: '完成', exact: true }).click()
  await expect(connection).toHaveCount(0)
})
})

test('Figma new library dialog preserves failed input and opens the created library', async ({ page }, testInfo) => {
  const data = appData()
  Object.assign(data, { categories: [{ id: 11, name: '学习分类', parentId: null, sortOrder: 0, createdAt, updatedAt: createdAt }] })
  await openApp(page, data)
  await page.route('**/api/save_app_settings', async (route) => {
    Object.assign(data.settings, route.request().postDataJSON().settings)
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  let attempts = 0
  let createdCategoryId: number | null = null
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as { name: string; categoryId: number | null }
    attempts += 1
    if (attempts === 1) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: '测试保存失败' }) })
    createdCategoryId = payload.categoryId
    data.groups.push({ id: 4, name: payload.name, itemCount: 0, createdAt, updatedAt: createdAt })
    data.activeGroupId = 4
    data.items = []
    data.materialPage = { total: 0, limit: 60, offset: 0, hasMore: false }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '素材库已创建', data }) })
  })
  await (testInfo.project.use.isMobile ? page.locator('[data-mobile-tab-value="materials"]') : workspaceModuleButton(page, 'materials')).click()
  await page.getByRole('button', { name: '新建素材库', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const name = dialog.getByRole('textbox', { name: '新素材库名称' })
  await expect(name).toBeFocused()
  await expect(dialog.getByRole('button', { name: '创建并打开', exact: true })).toBeDisabled()
  await name.fill('设计验收新库')
  await dialog.getByRole('combobox', { name: '新素材库所属分类' }).selectOption('11')
  if (process.env.FIGMA_IMPLEMENTATION_ARTIFACTS) await page.screenshot({ path: `${process.env.FIGMA_IMPLEMENTATION_ARTIFACTS}/new-library-${testInfo.project.name}.png` })
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect.poll(() => attempts).toBe(1)
  await expect(dialog).toBeVisible()
  await expect(name).toHaveValue('设计验收新库')
  await expect(dialog.getByRole('button', { name: '创建并打开', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.material-library-dialog')).toContainText('设计验收新库')
  expect(createdCategoryId).toBe(11)
})

test('Figma batch dialogs keep selection on cancel and failure and close on successful move', async ({ page }, testInfo) => {
  await openApp(page)
  await (testInfo.project.use.isMobile ? page.locator('[data-mobile-tab-value="materials"]') : workspaceModuleButton(page, 'materials')).click()
  await page.locator('.material-library-card-main').first().click()
  const library = page.locator('.material-library-dialog')
  await page.waitForLoadState('networkidle')
  const checkbox = library.getByRole('checkbox', { name: '选择素材' }).first()
  await checkbox.check()
  await library.getByRole('button', { name: '编辑标签', exact: true }).click()
  const tags = page.getByRole('dialog', { name: '批量编辑标签', exact: true })
  await tags.getByRole('textbox', { name: '要添加的标签' }).fill('复盘')
  await tags.getByRole('button', { name: '取消', exact: true }).click()
  await expect(tags).toHaveCount(0)
  await expect(checkbox).toBeChecked()
  await library.getByRole('button', { name: '编辑标签', exact: true }).click()
  await expect(tags.getByRole('textbox', { name: '要添加的标签' })).toHaveValue('复盘')
  let tagAttempts = 0
  await page.route('**/api/update_item', async (route) => {
    tagAttempts += 1
    if (tagAttempts === 1) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: '测试标签保存失败' }) })
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '标签已保存' }) })
  })
  await tags.getByRole('button', { name: '保存标签', exact: true }).click()
  await expect.poll(() => tagAttempts).toBe(1)
  await expect(tags.getByRole('textbox', { name: '要添加的标签' })).toHaveValue('复盘')
  await expect(tags.getByRole('button', { name: '保存标签', exact: true })).toBeEnabled()
  await tags.getByRole('button', { name: '保存标签', exact: true }).click()
  await expect(tags).toHaveCount(0)
  await checkbox.check()
  await library.getByRole('button', { name: '移动到其他库', exact: true }).click()
  const move = page.getByRole('dialog', { name: '移动素材', exact: true })
  await expect(move.getByRole('button', { name: '确认移动', exact: true })).toBeDisabled()
  await move.getByRole('combobox', { name: '目标素材库' }).selectOption('2')
  if (process.env.FIGMA_IMPLEMENTATION_ARTIFACTS) await page.screenshot({ path: `${process.env.FIGMA_IMPLEMENTATION_ARTIFACTS}/batch-move-${testInfo.project.name}.png` })
  let moveAttempts = 0
  await page.route('**/api/move_items', async (route) => {
    moveAttempts += 1
    if (moveAttempts === 1) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: '测试移动失败' }) })
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '移动完成' }) })
  })
  await move.getByRole('button', { name: '确认移动', exact: true }).click()
  await expect.poll(() => moveAttempts).toBe(1)
  await expect(move).toBeVisible()
  await expect(move.getByRole('combobox', { name: '目标素材库' })).toHaveValue('2')
  await expect(move.getByRole('button', { name: '确认移动', exact: true })).toBeEnabled()
  const geometry = await move.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return { left: bounds.left, right: bounds.right, bottom: bounds.bottom, width: window.innerWidth, height: window.innerHeight }
  })
  expect(geometry.left).toBeGreaterThanOrEqual(0)
  expect(geometry.right).toBeLessThanOrEqual(geometry.width)
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.height)
  await move.getByRole('button', { name: '确认移动', exact: true }).click()
  await expect(move).toHaveCount(0)
  await expect(library.locator('.batch-tools')).toHaveCount(0)
})