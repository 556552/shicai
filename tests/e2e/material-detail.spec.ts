import { expect, test, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-06-25 00:00:00'
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII='
const NESTED_MERMAID = [
  '流程说明',
  '',
  '    ```mermaid',
  '    flowchart TD',
  '      A["用户发起更换"] --> B["读取当前数据"]',
  '      B --> C["校验并写入历史"]',
  '      C --> D["更新当前器材"]',
  '    ```',
  '',
  '## 后续内容',
  '流程图之后的正文仍应正常显示。',
].join('\n')

async function expectOverlayOnTop(page: Page, selector: string) {
  const overlay = page.locator(selector)
  await expect(overlay).toBeVisible()

  const receivesPointerEvents = await overlay.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    )
    return Boolean(hit && element.contains(hit))
  })

  expect(receivesPointerEvents).toBe(true)
}

async function openFixtureLibrary(page: Page) {
  await page.locator('.material-library-card-main').filter({ hasText: '详情样例库' }).click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
}

function appData() {
  const items = [
    {
      id: 1,
      groupId: 1,
      itemType: 'text',
      title: null,
      value: '这是一条用于验证详情弹窗完整阅读和一键编辑的长文本。'.repeat(12),
      tags: ['详情'],
      enabled: true,
      weight: 1,
      contentHash: 'text-detail',
      assetCount: 0,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    },
    {
      id: 2,
      groupId: 1,
      itemType: 'mixed',
      title: '图文素材',
      value: '图文素材详情需要按需读取附件，并且重复打开应命中缓存。',
      tags: ['图片'],
      enabled: true,
      weight: 1,
      contentHash: 'mixed-detail',
      assetCount: 2,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    },
    {
      id: 3,
      groupId: 1,
      itemType: 'text',
      title: '用于验证很长标题不会挤压详情正文的素材标题'.repeat(8),
      value: NESTED_MERMAID,
      tags: ['Markdown'],
      enabled: true,
      weight: 1,
      contentHash: 'markdown-detail',
      assetCount: 0,
      importSessionId: 7,
      sourceMeta: { sourceFileName: '文本导入.md', pageNumber: 1 },
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    },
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
      name: '详情样例库',
      displayConfig: {
        version: 2,
        presetId: 'workflow',
        defaultMode: 'auto',
        preferReaderForLongText: true,
        forceRawWhenLowConfidence: false,
        actionWords: [],
        resultWords: [],
        fieldLabels: [],
        fieldMappings: [],
        templates: {},
        reader: { fontScale: 'standard', lineHeight: 'standard', highlightKeywords: ['详情'] },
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

async function mockApp(page: Page, options: { failFirstDetail?: boolean } = {}) {
  const data = appData()
  let detailRequests = 0
  const backgroundPage = {
    items: [],
    total: 0,
    limit: 80,
    offset: 0,
    hasMore: false,
    summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
  }

  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/load_material_page', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  await page.route('**/api/load_history_page', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_recycle_bin', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_operation_journal', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/ops_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'fixture', startedAt: FIXTURE_DATE, time: FIXTURE_DATE, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: null }) }),
  )
  await page.route('**/api/list_background_assets', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(backgroundPage) }),
  )
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }),
  )
  await page.route('**/api/save_app_settings', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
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
  await page.route('**/api/get_material_detail', (route) => {
    detailRequests += 1
    if (options.failFirstDetail && detailRequests === 1) {
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: '附件读取失败' }),
      })
      return
    }

    const payload = route.request().postDataJSON() as { id?: number }
    const item = data.items.find((entry) => entry.id === payload.id) ?? data.items[1]
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        item,
        assets: item.assetCount
          ? [{
            id: 1,
            itemId: item.id,
            fileName: 'detail.png',
            mimeType: 'image/png',
            fileSize: 68,
            sortOrder: 0,
            dataUrl: TINY_PNG,
          }, {
            id: 2,
            itemId: item.id,
            fileName: 'detail-2.png',
            mimeType: 'image/png',
            fileSize: 68,
            sortOrder: 1,
            dataUrl: TINY_PNG,
          }]
          : [],
      }),
    })
  })

  return {
    detailRequestCount: () => detailRequests,
  }
}

test('material detail closes from keyboard and overlay, then jumps to edit', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)

  const textMaterial = page.locator('.material-display-button').first()
  await expect(textMaterial).toBeVisible()
  await textMaterial.click()
  await expect(page.locator('.material-detail-dialog')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.locator('.material-detail-dialog')).toBeHidden()

  await textMaterial.click()
  await expect(page.locator('.material-detail-dialog')).toBeVisible()
  await page.mouse.click(8, 8)
  await expect(page.locator('.material-detail-dialog')).toBeHidden()

  const mixedMaterial = page.locator('.material-display-button').nth(1)
  await mixedMaterial.click()
  const detailImage = page.locator('.material-detail-dialog .media-result-image-button[title="detail.png"]')
  await expect(detailImage).toBeVisible()
  await detailImage.click()
  await expectOverlayOnTop(page, '.image-viewer-overlay')
  const imageViewer = page.locator('.image-viewer-overlay')
  const previousImage = imageViewer.getByRole('button', { name: '上一张' })
  const nextImage = imageViewer.getByRole('button', { name: '下一张' })
  await expect(previousImage).toHaveAttribute('aria-keyshortcuts', 'ArrowLeft')
  await expect(nextImage).toHaveAttribute('aria-keyshortcuts', 'ArrowRight')
  const nextImageBox = await nextImage.boundingBox()
  const compactNavigation = (page.viewportSize()?.width ?? 0) <= 720
  expect(nextImageBox?.width).toBeGreaterThanOrEqual(compactNavigation ? 44 : 60)
  expect(nextImageBox?.height).toBeGreaterThanOrEqual(compactNavigation ? 44 : 92)
  await page.keyboard.press('ArrowRight')
  await expect(imageViewer.locator('.image-viewer-stage > img')).toHaveAttribute('alt', 'detail-2.png')
  await page.keyboard.press('ArrowLeft')
  await expect(imageViewer.locator('.image-viewer-stage > img')).toHaveAttribute('alt', 'detail.png')
  await imageViewer.getByTitle('关闭').click()

  await page.locator('.material-detail-dialog').getByRole('button', { name: '编辑' }).click()
  await expect(page.locator('.material-editor-dialog')).toBeVisible()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
  await expectOverlayOnTop(page, '.material-editor-overlay')
})

test('material detail retries failed asset loading and reopens from cache', async ({ page }) => {
  const api = await mockApp(page, { failFirstDetail: true })
  await page.goto('/')
  await openFixtureLibrary(page)

  const mixedMaterial = page.locator('.material-display-button').nth(1)
  await expect(mixedMaterial).toBeVisible()
  await mixedMaterial.click()
  await expect(page.locator('.material-detail-error')).toContainText('附件读取失败')
  expect(api.detailRequestCount()).toBe(1)

  await page.locator('.material-detail-error').getByRole('button', { name: '重试' }).click()
  await expect(page.locator('.material-detail-dialog .media-result-images')).toBeVisible()
  expect(api.detailRequestCount()).toBe(2)

  await page.locator('.material-detail-dialog').getByTitle('关闭').click()
  await expect(page.locator('.material-detail-dialog')).toBeHidden()
  await mixedMaterial.click()
  await expect(page.locator('.material-detail-dialog .media-result-images')).toBeVisible()
  expect(api.detailRequestCount()).toBe(2)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileOverflow = await page.locator('.material-detail-dialog').evaluate((dialog) => ({
    dialog: dialog.scrollWidth - dialog.clientWidth,
    body: (dialog.querySelector('.material-detail-body') as HTMLElement).scrollWidth -
      (dialog.querySelector('.material-detail-body') as HTMLElement).clientWidth,
  }))
  expect(mobileOverflow.dialog).toBeLessThanOrEqual(2)
  expect(mobileOverflow.body).toBeLessThanOrEqual(2)
})

test('material detail renders indented Mermaid without header overlap on desktop and mobile', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(2).click()

  const dialog = page.locator('.material-detail-dialog')
  const sourcePanel = dialog.getByRole('region', { name: '素材来源详情' })
  await expect(sourcePanel).toBeVisible()
  await expect(sourcePanel.locator('th')).toContainText(['导入任务 ID', '文件名', '页码'])
  await expect(sourcePanel.getByRole('rowheader', { name: 'sourceFileName', exact: true })).toHaveCount(0)
  await expect(dialog.locator('.display-mermaid.rendered')).toBeVisible()
  await expect(dialog.locator('.display-code-language', { hasText: /^text$/ })).toHaveCount(0)
  await expect(dialog.getByRole('heading', { name: '后续内容' })).toBeVisible()
  const diagram = dialog.locator('.display-mermaid')
  await expect(diagram.locator('.display-mermaid-svg')).toContainText('用户发起更换')
  await expect(diagram.locator('.display-mermaid-svg')).toContainText('更新当前器材')
  await expect(diagram.locator('foreignObject')).toHaveCount(0)
  await expect(diagram.getByRole('toolbar', { name: '流程图浏览工具' })).toBeVisible()
  const initialScale = Number.parseInt(await diagram.locator('.display-mermaid-scale').innerText(), 10)
  await diagram.getByRole('button', { name: '放大流程图' }).click()
  await expect.poll(async () => Number.parseInt(await diagram.locator('.display-mermaid-scale').innerText(), 10)).toBeGreaterThan(initialScale)
  await diagram.getByRole('button', { name: '使流程图适应宽度' }).click()
  await expect(diagram.getByRole('button', { name: '使流程图适应宽度' })).toHaveAttribute('aria-pressed', 'true')
  await diagram.getByRole('button', { name: '查看 Mermaid 源码' }).click()
  await expect(diagram.locator('.display-mermaid-source')).toBeVisible()
  await expect(diagram.locator('.display-mermaid-source')).toContainText('flowchart TD')
  await diagram.getByRole('button', { name: '显示流程图' }).click()
  await expect(diagram.locator('.display-mermaid-viewport')).toBeVisible()

  const desktopLayout = await dialog.evaluate((element) => {
    const header = element.querySelector('.material-detail-header') as HTMLElement
    const body = element.querySelector('.material-detail-body') as HTMLElement
    const title = header.querySelector('strong') as HTMLElement
    const headerRect = header.getBoundingClientRect()
    const bodyRect = body.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    const titleLineHeight = Number.parseFloat(getComputedStyle(title).lineHeight)
    return {
      bodyStartsAfterHeader: bodyRect.top >= headerRect.bottom - 1,
      titleFitsTwoLines: titleRect.height <= titleLineHeight * 2 + 1,
    }
  })
  expect(desktopLayout.bodyStartsAfterHeader).toBe(true)
  expect(desktopLayout.titleFitsTwoLines).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileLayout = await dialog.evaluate((element) => {
    const header = element.querySelector('.material-detail-header') as HTMLElement
    const body = element.querySelector('.material-detail-body') as HTMLElement
    const headerRect = header.getBoundingClientRect()
    const bodyRect = body.getBoundingClientRect()
    return {
      bodyStartsAfterHeader: bodyRect.top >= headerRect.bottom - 1,
      bodyOverflow: body.scrollWidth - body.clientWidth,
      dialogOverflow: element.scrollWidth - element.clientWidth,
      headerDirection: getComputedStyle(header).flexDirection,
    }
  })
  expect(mobileLayout.bodyStartsAfterHeader).toBe(true)
  expect(mobileLayout.bodyOverflow).toBeLessThanOrEqual(2)
  expect(mobileLayout.dialogOverflow).toBeLessThanOrEqual(2)
  expect(mobileLayout.headerDirection).toBe('column')
})
