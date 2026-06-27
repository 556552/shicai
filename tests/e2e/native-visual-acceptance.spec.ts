import { expect, test, type Page } from '@playwright/test'

const createdAt = '2026-06-27 09:00:00'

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
    quoteItems: [{ id: 1, groupId: 1, value: '先模仿系统，再抽象成产品自己的语言。', tags: [], enabled: true, weight: 1, pinned: true, createdAt, updatedAt: createdAt }],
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

async function mockApp(page: Page) {
  const data = appData()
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
    items: [],
    total: 0,
    limit: 60,
    offset: 0,
    hasMore: false,
    summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
  }

  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const respond = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })

    if (command === 'access_status') return respond({ required: false, authenticated: true })
    if (command === 'load_app_data' || command === 'save_app_settings') return respond(data)
    if (command === 'load_material_page') return respond(paged(data.items))
    if (command === 'load_history_page') return respond(paged(data.history))
    if (command === 'list_import_sessions') return respond(importSessions)
    if (command === 'list_background_assets') return respond(backgroundPage)
    if (command === 'load_recycle_bin' || command === 'load_operation_journal') return respond([])
    if (command === 'ops_status') return respond({ ok: true, service: 'fixture', startedAt: createdAt, time: createdAt, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: { ok: true } })
    if (command === 'load_history_detail') return respond({ text: data.history[0].resultPreview, payload: null, assets: [] })
    if (command === 'pick_background_asset') return respond(null)
    return respond({ ok: true, message: 'fixture', data })
  })
}

async function openApp(page: Page) {
  await mockApp(page)
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible()
}

test.describe('native visual acceptance', () => {
  test('desktop shell uses the native three-pane system without legacy sidebar lists', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    const report = await page.evaluate(() => {
      const issues: string[] = []
      const style = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector)
        return element ? getComputedStyle(element) : null
      }
      const workspace = style('.workspace')
      const topbar = style('.topbar')
      const button = style('.native-button')
      const body = getComputedStyle(document.body)
      const panes = ['.group-panel', '.material-panel', '.side-panel']

      if (!workspace || workspace.display !== 'grid') issues.push('workspace is not grid')
      if (!topbar || topbar.display !== 'flex') issues.push('topbar is not flex')
      if (!topbar?.backdropFilter.includes('blur') || !topbar.backdropFilter.includes('saturate')) issues.push('topbar material missing blur/saturate')
      if (!body.fontFamily.includes('Apple') && !body.fontFamily.includes('PingFang')) issues.push(`unexpected font: ${body.fontFamily}`)
      if (button && Number.parseFloat(button.minHeight) < 34) issues.push(`native button too small: ${button.minHeight}`)
      if (document.querySelector('.group-panel .group-list')) issues.push('legacy material group list is visible in sidebar')
      for (const selector of panes) {
        const element = document.querySelector<HTMLElement>(selector)
        if (!element || element.getBoundingClientRect().width < 80) issues.push(`${selector} is not visible`)
      }
      return issues
    })

    expect(report).toEqual([])

    for (const name of ['素材库', '背景库', '导入任务', '历史', '记忆', '生成']) {
      await page.locator('.workspace-module-nav').getByRole('button', { name: new RegExp(name) }).click()
      await expect(page.locator('.module-inspector-page')).toBeVisible()
    }
  })

  test('history and memory pages keep structured native card layouts', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)

    await page.locator('.workspace-module-nav').getByRole('button', { name: /历史/ }).click()
    await expect(page.locator('.history-row').first()).toBeVisible()
    const historyIssues = await page.evaluate(() => {
      const issues: string[] = []
      const row = document.querySelector<HTMLElement>('.history-row')
      const rowMain = document.querySelector<HTMLElement>('.history-row-main')
      const preview = document.querySelector<HTMLElement>('.history-row pre')
      const rowStyle = row ? getComputedStyle(row) : null
      const rowMainStyle = rowMain ? getComputedStyle(rowMain) : null
      const previewStyle = preview ? getComputedStyle(preview) : null

      if (!row || (rowStyle?.display !== 'flex' && rowStyle?.display !== 'grid')) issues.push('history row is not a vertical card')
      if (!rowMain || rowMainStyle?.display !== 'grid') issues.push('history row main is not grid')
      if (!preview || previewStyle?.whiteSpace !== 'pre-wrap') issues.push('history preview does not wrap')
      if (preview && preview.scrollWidth > preview.clientWidth + 2) issues.push('history preview overflows horizontally')
      return issues
    })
    expect(historyIssues).toEqual([])

    await page.locator('.workspace-module-nav').getByRole('button', { name: /记忆/ }).click()
    await expect(page.locator('.memory-review-row').first()).toBeVisible()
    const memoryIssues = await page.evaluate(() => {
      const issues: string[] = []
      const page = document.querySelector<HTMLElement>('.memory-page')
      const settings = document.querySelector<HTMLElement>('.memory-settings')
      const reviewRow = document.querySelector<HTMLElement>('.memory-review-row')
      const preview = document.querySelector<HTMLElement>('.memory-review-preview')
      const upcoming = document.querySelector<HTMLElement>('.memory-upcoming-row')
      const pageStyle = page ? getComputedStyle(page) : null
      const settingsStyle = settings ? getComputedStyle(settings) : null
      const reviewStyle = reviewRow ? getComputedStyle(reviewRow) : null
      const previewStyle = preview ? getComputedStyle(preview) : null
      const upcomingStyle = upcoming ? getComputedStyle(upcoming) : null

      if (!page || pageStyle?.display !== 'grid') issues.push('memory page is not grid')
      if (!settings || settingsStyle?.display !== 'grid') issues.push('memory settings is not grid')
      if (!reviewRow || reviewStyle?.display !== 'grid') issues.push('memory review row is not grid')
      if (!preview || previewStyle?.whiteSpace !== 'pre-wrap') issues.push('memory preview does not wrap')
      if (preview && preview.scrollWidth > preview.clientWidth + 2) issues.push('memory preview overflows horizontally')
      if (!upcoming || upcomingStyle?.display !== 'grid') issues.push('memory upcoming row is not grid')
      return issues
    })
    expect(memoryIssues).toEqual([])
  })

  test('system dialog keeps native accessibility behavior', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 })
    await openApp(page)

    const trigger = page.getByLabel('打开 MySQL 与运维设置')
    await trigger.click()

    const dialog = page.getByRole('dialog', { name: 'MySQL 与运维设置' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')

    await page.keyboard.press('Tab')
    await expect.poll(async () => dialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('mobile and dark mode keep safe-area and native material constraints', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)

    await expect(page.locator('.mobile-nav')).toBeVisible()
    await page.locator('.mobile-nav').getByRole('button', { name: '历史' }).click()
    await expect(page.locator('.workspace-module-history')).toBeVisible()

    const report = await page.evaluate(() => {
      const issues: string[] = []
      const nav = document.querySelector<HTMLElement>('.mobile-nav')
      const topbar = document.querySelector<HTMLElement>('.topbar')
      const appShell = document.querySelector<HTMLElement>('.app-shell')
      const navStyle = nav ? getComputedStyle(nav) : null
      const topbarStyle = topbar ? getComputedStyle(topbar) : null
      const shellStyle = appShell ? getComputedStyle(appShell) : null

      if (!nav || nav.getBoundingClientRect().bottom > window.innerHeight + 1) issues.push('mobile nav exceeds viewport')
      if (!navStyle?.paddingBottom.includes('px')) issues.push('mobile nav safe-area padding not computed')
      if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.push('horizontal overflow on mobile')
      if (!topbarStyle?.backdropFilter.includes('blur')) issues.push('dark topbar material missing blur')
      if (shellStyle?.backgroundColor === 'rgb(255, 255, 255)') issues.push('dark mode shell stayed pure white')
      return issues
    })

    expect(report).toEqual([])
  })
})
