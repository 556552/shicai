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
const LARGE_FLOWCHART = `flowchart LR\n  ${Array.from({ length: 24 }, (_, index) => `N${index + 1}["阶段 ${String(index + 1).padStart(2, '0')} 处理"]`).join(' --> ')}`
const MERMAID_GALLERY = [
  '# Mermaid 图型样式验收',
  '',
  '## 流程图',
  '```mermaid',
  LARGE_FLOWCHART,
  '```',
  '',
  '## 时序图',
  '```mermaid',
  'sequenceDiagram',
  '  participant U as 用户',
  '  participant C as 重新分配协调器',
  '  participant L as 消防资源列表接口',
  '  participant S as 资源扩展服务',
  '  U->>C: 提交重新分配请求',
  '  C->>L: 查询可用资源列表',
  '  L->>S: 同步资源',
  '  S-->>U: 返回处理结果',
  '```',
  '',
  '## 类图',
  '```mermaid',
  'classDiagram',
  '  class User {',
  '    +String name',
  '    +submit()',
  '  }',
  '  User --> Order',
  '```',
  '',
  '## 状态图',
  '```mermaid',
  'stateDiagram-v2',
  '  [*] --> Draft',
  '  Draft --> Review: 提交',
  '  Review --> Done: 通过',
  '```',
  '',
  '## 甘特图',
  '```mermaid',
  'gantt',
  '  title 发布计划',
  '  dateFormat YYYY-MM-DD',
  '  section 设计',
  '  原型 :done, a1, 2026-07-01, 2d',
  '  section 开发',
  '  实现 :active, a2, after a1, 3d',
  '```',
  '',
  '## 普通代码误判保护',
  '```text',
  'info.getDept()',
  '```',
].join('\n')
const SECTIONED_DETAIL = [
  '一、总体要求',
  '这是用于验证正文大标题切分的总体说明。'.repeat(6),
  '（一）执行原则',
  '这一层属于总体要求下的子标题，不应在大标题模式中单独拆出。'.repeat(4),
  '二、保障措施',
  '这里提前引用“三、验收要求”，但它只是正文，不是标题。',
  '这是用于验证随机候选展示的保障措施说明。'.repeat(7),
  '三、验收要求',
  '这是用于验证多条不重复随机生成的验收要求说明。'.repeat(7),
].join('\n')
const LONG_OUTLINE_COUNT = 40
const LONG_OUTLINE_DETAIL = Array.from({ length: LONG_OUTLINE_COUNT }, (_, index) => [
  `## 长目录第 ${String(index + 1).padStart(2, '0')} 节`,
  '这一段用来把正文撑高，让当前目录项会滚出左侧列表。'.repeat(12),
].join('\n')).join('\n\n')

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
  const serviceAlert = page.getByRole('alert').filter({ hasText: '服务请求失败' })
  if (await serviceAlert.isVisible()) await serviceAlert.getByRole('button', { name: '关闭' }).click()
  await page.locator('.material-library-card-main').filter({ hasText: '详情样例库' }).click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
}

function appData(itemCount = 4, showOutline = false, outlineMode?: 'auto' | 'always' | 'off') {
  const seedItems = [
    {
      id: 1,
      groupId: 1,
      itemType: 'text',
      title: null,
      value: SECTIONED_DETAIL,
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
    {
      id: 4,
      groupId: 1,
      itemType: 'text',
      title: 'Mermaid 图型样式验收',
      value: MERMAID_GALLERY,
      tags: ['Markdown', 'Mermaid'],
      enabled: true,
      weight: 1,
      contentHash: 'mermaid-gallery',
      assetCount: 0,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    },
    {
      id: 5,
      groupId: 1,
      itemType: 'text',
      title: '空正文素材',
      value: '',
      tags: [],
      enabled: true,
      weight: 1,
      contentHash: 'empty-detail',
      assetCount: 0,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    },
    {
      id: 6,
      groupId: 1,
      itemType: 'text',
      title: '超长目录素材',
      value: LONG_OUTLINE_DETAIL,
      tags: ['详情'],
      enabled: true,
      weight: 1,
      contentHash: 'long-outline-detail',
      assetCount: 0,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    },
  ]
  const items = [
    ...seedItems.slice(0, itemCount),
    ...Array.from({ length: Math.max(0, itemCount - seedItems.length) }, (_, index) => ({
      ...seedItems[0],
      id: seedItems.length + index + 1,
      contentHash: `virtual-text-${index + 1}`,
    })),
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
        reader: {
          fontScale: 'standard',
          lineHeight: 'standard',
          highlightKeywords: ['详情'],
          ...(outlineMode ? { outlineMode } : { showOutline }),
        },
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

async function mockApp(page: Page, options: { imageDataUrl?: string; imageThumbnailUrl?: string; imageAssetCount?: number; delayFirstDetail?: Promise<void>; delayFirstVersions?: boolean; failFirstDetail?: boolean; invalidSourceArtifact?: boolean; itemCount?: number; sectionText?: string; outlineMode?: 'auto' | 'always' | 'off'; showOutline?: boolean; theme?: 'light' | 'dark' | 'system' } = {}) {
  const data = appData(options.itemCount, options.showOutline, options.outlineMode)
  if (options.imageAssetCount !== undefined) data.items[1].assetCount = options.imageAssetCount
  if (options.theme) data.settings.theme = options.theme
  if (options.sectionText) { data.items[0].value = options.sectionText; data.items[0].contentHash = 'section-paging' }
  let detailRequests = 0
  let versionRequests = 0
  let delayedFirstDetail = false
  let delayedFirstVersions = false
  const historyRequests: Array<Record<string, unknown>> = []
  const serverRandomRequests: Array<Record<string, unknown>> = []
  const backgroundPage = {
    items: [],
    total: 0,
    limit: 80,
    offset: 0,
    hasMore: false,
    summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
  }

  // 详情与背景回归使用已有素材夹具，首启引导也应来自同一状态，不能透传空白后端。
  await page.route('**/api/load_workflow_launcher_state', (route) => route.fulfill({
    json: { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 },
  }))
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/load_app_resources', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        resources: {
          history: { history: data.history, historyPage: data.historyPage },
          materials: { activeGroupId: data.activeGroupId, categories: [], groups: data.groups, items: data.items, materialPage: data.materialPage },
          memory: { memory: data.memory },
          quotes: { quoteGroups: data.quoteGroups, quoteItems: data.quoteItems, quoteItemsTotal: 0, quoteItemsTruncated: false },
          settings: { presets: data.presets, settings: data.settings },
          tags: { tagStats: data.tagStats },
        },
        versions: { history: 1, materials: 1, memory: 1, quotes: 1, settings: 1, tags: 1 },
      }),
    }),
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
  await page.route('**/api/save_generation_history', (route) => {
    historyRequests.push(route.request().postDataJSON() as Record<string, unknown>)
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ historyId: historyRequests.length, data }),
    })
  })
  await page.route('**/api/generate_random_selection', (route) => {
    const payload = route.request().postDataJSON() as {
      candidates?: Array<{ id?: string }>
      rule?: { count?: number; seed?: string }
    }
    serverRandomRequests.push(payload as Record<string, unknown>)
    const candidates = payload.candidates ?? []
    const count = Math.max(1, Number(payload.rule?.count) || 1)
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        itemIds: Array.from({ length: count }, (_, index) => candidates[index % candidates.length]?.id),
        meta: {
          algorithm: 'weighted-v4',
          generatedAt: new Date().toISOString(),
          engine: 'server',
          rng: payload.rule?.seed ? 'seeded' : 'crypto',
          allowRepeat: true,
          weightMode: 'equal',
          fairnessMode: 'off',
          excludeScope: 'itemId',
          mixedMode: false,
          candidateCount: candidates.length,
          uniqueCandidateCount: candidates.length,
          sourceGroupCount: 1,
          diagnostics: {},
        },
        diagnostics: {},
      }),
    })
  })
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  await page.route('**/api/get_material_detail', (route) => {
    detailRequests += 1
    // get_material_detail 是幂等读请求；首次操作的三次自动尝试均失败后才展示手动重试入口。
    if (options.failFirstDetail && detailRequests <= 3) {
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: '附件读取失败' }),
      })
      return
    }

    const fulfillDetail = () => {
      const payload = route.request().postDataJSON() as { id?: number }
      const item = data.items.find((entry) => entry.id === payload.id) ?? data.items[1]
      return route.fulfill({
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
            dataUrl: options.imageDataUrl ?? TINY_PNG,
            thumbnailUrl: options.imageThumbnailUrl,
          }, {
            id: 2,
            itemId: item.id,
            fileName: 'detail-2.png',
            mimeType: 'image/png',
            fileSize: 68,
            sortOrder: 1,
            dataUrl: options.imageDataUrl ?? TINY_PNG,
            thumbnailUrl: options.imageThumbnailUrl,
          }].slice(0, options.imageAssetCount ?? 2)
            : [],
          sourceArtifact: options.invalidSourceArtifact ? {
            schemaVersion: 1,
            sourceKind: 'manual-edit',
            captureMode: 'manual-edit',
            capturedAt: FIXTURE_DATE,
            primaryMimeType: 'text/plain',
            parts: [],
            files: [],
            revision: 1,
            manifestSha256: 'invalid-fixture',
            byteLength: 0,
            createdAt: FIXTURE_DATE,
            integrityVerified: false,
          } : undefined,
        }),
      })
    }
    const payload = route.request().postDataJSON() as { id?: number }
    if (options.delayFirstDetail && payload.id === 1 && !delayedFirstDetail) {
      delayedFirstDetail = true
      void options.delayFirstDetail.then(fulfillDetail).catch(() => undefined)
      return
    }
    void fulfillDetail()
  })
  await page.route('**/api/load_material_versions', (route) => {
    versionRequests += 1
    const payload = route.request().postDataJSON() as { targetId?: number }
    const targetId = Number(payload.targetId) || 0
    const fulfillVersions = () => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{
        id: targetId * 100,
        targetType: 'material_item',
        targetId,
        action: 'update',
        operationKey: null,
        actorLabel: `素材 ${targetId} 的版本`,
        before: null,
        after: null,
        createdAt: FIXTURE_DATE,
      }]),
    })
    if (options.delayFirstVersions && targetId === 1 && !delayedFirstVersions) {
      delayedFirstVersions = true
      setTimeout(() => { void fulfillVersions().catch(() => undefined) }, 800)
      return
    }
    void fulfillVersions()
  })

  return {
    data,
    detailRequestCount: () => detailRequests,
    historyRequestCount: () => historyRequests.length,
    lastHistoryRequest: () => historyRequests.at(-1),
    serverRandomRequestCount: () => serverRandomRequests.length,
    versionRequestCount: () => versionRequests,
  }
}

test('material list shows bounded visual Markdown and Mermaid previews', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)

  const markdownMaterial = page.locator('.material-display-button').nth(2)
  const preview = markdownMaterial.locator('.material-formatted-preview')
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAttribute('aria-hidden', 'true')
  await expect(preview).toHaveAttribute('inert', '')
  await expect(preview.locator('.display-mermaid.rendered')).toBeVisible({ timeout: 20_000 })
  await expect(preview.locator('.display-code-block')).toHaveCount(0)
  await expect(preview).not.toContainText('```mermaid')
  await expect(preview.locator('.display-mermaid-toolbar')).toBeHidden()

  const galleryPreview = page.locator('.material-display-button')
    .filter({ hasText: 'Mermaid 图型样式验收' })
    .locator('.material-formatted-preview')
  await expect(galleryPreview.locator('.display-mermaid.rendered')).toHaveCount(1, { timeout: 20_000 })
  await expect(galleryPreview).not.toContainText('sequenceDiagram')
  const previewLayout = await preview.evaluate((element) => ({
    clientHeight: element.clientHeight,
    horizontalOverflow: element.scrollWidth - element.clientWidth,
    pointerEvents: getComputedStyle(element).pointerEvents,
  }))
  expect(previewLayout.clientHeight).toBeLessThanOrEqual(132)
  expect(previewLayout.horizontalOverflow).toBeLessThanOrEqual(2)
  expect(previewLayout.pointerEvents).toBe('none')

  await markdownMaterial.click()
  await expect(page.locator('.material-detail-dialog .display-mermaid.rendered')).toBeVisible({ timeout: 20_000 })
})

test('virtualized material previews keep desktop and mobile rows aligned', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 720 })
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  // 48 条低于旧阈值 60，覆盖中型库开始虚拟化后的桌面/移动滚动与行高。
  await mockApp(page, { itemCount: 48 })
  await page.goto('/')
  await openFixtureLibrary(page)

  const list = page.locator('.material-list.virtualized')
  await expect(list).toBeVisible()
  await expect(list.locator('.material-formatted-preview').first()).toBeVisible()
  await expect.poll(() => page.locator('.material-library-dialog').evaluate((dialog) =>
    dialog.getAnimations().every((animation) => animation.playState === 'finished'),
  )).toBe(true)
  const desktopRows = await list.locator('.material-row').evaluateAll((rows) =>
    rows.slice(0, 3).map((row) => ({ height: (row as HTMLElement).offsetHeight, top: (row as HTMLElement).offsetTop })),
  )
  expect(desktopRows.map((row) => row.height)).toEqual([210, 210, 210])
  expect(desktopRows[1].top - desktopRows[0].top).toBe(210)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => list.locator('.material-row').first().evaluate((row) => row.getBoundingClientRect().height)).toBe(338)
  await list.evaluate((element) => {
    element.scrollTop = 338 * 40
  })
  await expect.poll(() => list.locator('.list-virtual-spacer').first().evaluate((spacer) => spacer.getBoundingClientRect().height))
    .toBeGreaterThan(0)
  const mobileRows = await list.locator('.material-row').evaluateAll((rows) =>
    rows.slice(0, 2).map((row) => ({ height: (row as HTMLElement).offsetHeight, top: (row as HTMLElement).offsetTop })),
  )
  expect(mobileRows.map((row) => row.height)).toEqual([338, 338])
  expect(mobileRows[1].top - mobileRows[0].top).toBe(338)
})

test('material detail closes from keyboard and overlay, then jumps to edit', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.setViewportSize({ width: 1100, height: 520 })

  const textMaterial = page.locator('.material-display-button').first()
  await expect(textMaterial).toBeVisible()
  await textMaterial.click()
  const detailDialog = page.locator('.material-detail-dialog')
  const detailBody = detailDialog.locator('.material-detail-body')
  await expect(detailDialog).toBeVisible()
  await expect(detailDialog.locator('.material-detail-preview-stack')).toBeVisible()
  await expect.poll(() => detailBody.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  const detailBodyBox = await detailBody.boundingBox()
  expect(detailBodyBox).not.toBeNull()
  await detailBody.evaluate((element) => element.scrollTo({ top: 480 }))
  await expect.poll(() => detailBody.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await page.setViewportSize({ width: 1280, height: 720 })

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
  // 当前图片导航独立于工具栏，使用公共44px触控宽度和64px高的纵向目标。
  expect(nextImageBox?.width).toBeGreaterThanOrEqual(44)
  expect(nextImageBox?.height).toBeGreaterThanOrEqual(64)
  await page.keyboard.press('ArrowRight')
  await expect(imageViewer.locator('.image-viewer-stage img')).toHaveAttribute('alt', 'detail-2.png')
  await page.keyboard.press('ArrowLeft')
  await expect(imageViewer.locator('.image-viewer-stage img')).toHaveAttribute('alt', 'detail.png')
  await imageViewer.getByRole('button', { name: '显示工具栏', exact: true }).click()
  await imageViewer.getByRole('button', { name: '放大', exact: true }).click()
  const stage = imageViewer.getByRole('region', { name: '图片预览内容', exact: true })
  await stage.focus()
  const image = stage.locator('img')
  const beforePan = await image.evaluate((element) => getComputedStyle(element).transform)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => image.evaluate((element) => getComputedStyle(element).transform)).not.toBe(beforePan)
  await expect(image).toHaveAttribute('alt', 'detail.png')
  await page.keyboard.press('0')
  await expect.poll(() => image.evaluate((element) => getComputedStyle(element).transform)).toBe('matrix(1, 0, 0, 1, 0, 0)')
  // 焦点回到工具栏后，左右键继续翻页；放大平移不能吞掉原有导航。
  await nextImage.focus()
  await page.keyboard.press('ArrowRight')
  await expect(image).toHaveAttribute('alt', 'detail-2.png')
  await imageViewer.getByRole('button', { name: '关闭图片预览', exact: true }).click()

  await page.locator('.material-detail-dialog').getByRole('button', { name: '编辑' }).click()
  await expect(page.locator('.material-editor-dialog')).toBeVisible()
  await expect(page.locator('.material-library-dialog')).toBeVisible()
  await expectOverlayOnTop(page, '.material-editor-overlay')
})

async function openDetailOutline(page: Page) {
  const outline = page.getByRole('navigation', { name: '正文目录', exact: true })
  if (await outline.isVisible()) return outline
  await page.locator('.material-detail-dialog').getByRole('button', { name: /^目录 \d+ 项/ }).click()
  await expect(outline).toBeVisible()
  return outline
}

test('material detail shows the complete outline and jumps within the existing scroll body', async ({ page }) => {
  // 紧凑正文在新版宽面板可完整容纳；加长段落保证真正覆盖滚动，标题数量仍为四项。
  const sectionText = SECTIONED_DETAIL.split('\n').map(line => line.length > 60 ? line.repeat(4) : line).join('\n')
    .replace('二、保障措施\n', '二、保障措施\n这里引用“一、总体要求”，但它只是正文，不是标题。\n')
  await mockApp(page, { outlineMode: 'always', sectionText })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.material-display-button').first().click()

  const dialog = page.locator('.material-detail-dialog')
  const body = dialog.locator('.material-detail-body')
  const outline = await openDetailOutline(page)
  await expect(outline).toBeVisible()
  await expect(outline.locator('li')).toHaveCount(4)
  await expect(outline.getByRole('button', { name: '（一）执行原则' })).toBeVisible()
  await expect(outline.getByRole('heading', { name: '（一）执行原则', level: 2 })).toBeVisible()
  await outline.getByRole('button', { name: '三、验收要求' }).click()
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect.poll(() => body.evaluate((element) => {
    const active = document.activeElement
    return Boolean(active && element.contains(active))
  })).toBe(true)
  // 触屏目录选择后关闭Sheet；重新打开以验证相同当前位置，不依赖桌面侧栏常驻。
  await openDetailOutline(page)
  await expect(outline.getByRole('button', { name: '三、验收要求' })).toHaveAttribute('aria-current', 'location')
  await outline.getByRole('button', { name: '一、总体要求', exact: true }).click()
  await expect.poll(() => body.evaluate(element => {
    const top = element.querySelector('.media-result-content')!.getBoundingClientRect().top - element.getBoundingClientRect().top
    const padding = Number.parseFloat(getComputedStyle(element).scrollPaddingTop) || 0
    return top >= -1 && top <= padding + 1
  })).toBe(true)
  await openDetailOutline(page)
  await body.evaluate((element) => { element.scrollTop = 0 })
  await expect(outline.getByRole('button', { name: '一、总体要求' })).toHaveAttribute('aria-current', 'location')
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(outline.getByRole('button', { name: '三、验收要求' })).toHaveAttribute('aria-current', 'location')
  await body.evaluate((element) => { element.scrollTop = 0 })
  // 桌面目录展开会收起原工具栏；两种形态均通过既有Escape关闭。
  await page.keyboard.press('Escape')
  await expect(outline).toBeHidden()
  await expect(dialog).toBeVisible()
  const textViewToggle = dialog.getByRole('radiogroup', { name: '正文展示方式' })
  await expect(textViewToggle.getByRole('radio', { name: '自动' })).toHaveAttribute('aria-checked', 'true')
  await textViewToggle.getByRole('radio', { name: '原文' }).click()
  await expect(dialog.locator('.material-detail-copy-source pre')).toBeVisible()
  await textViewToggle.getByRole('radio', { name: 'Markdown' }).click()
  await expect(dialog.locator('.display-markdown')).toBeVisible()
  await textViewToggle.getByRole('radio', { name: '自动' }).click()
  await expect.poll(() => dialog.evaluate((element) => element.clientWidth)).toBeGreaterThan(1000)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(outline).toBeHidden()
  await dialog.getByRole('button', { name: '目录 4' }).click()
  const sheet = page.getByRole('dialog', { name: /^目录 · \d+ 项$/ })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: '二、保障措施' }).click()
  await expect(sheet).toBeHidden()
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  const overflow = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
})

test('material detail lists a rendered Markdown title only once in the outline', async ({ page }) => {
  await mockApp(page, { outlineMode: 'always', sectionText: '# 唯一首标题\n\n这是第一段普通正文。\n\n## 第二节\n\n这是后续普通正文。' })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const outline = await openDetailOutline(page)
  await expect(outline.locator('li')).toHaveCount(2)
  await expect(outline.getByRole('button', { name: '唯一首标题', exact: true })).toHaveCount(1)
  await expect(outline.getByRole('button', { name: '第二节', exact: true })).toHaveCount(1)
})

test('material detail outline list follows the body scroll position', async ({ page }) => {
  await mockApp(page, { outlineMode: 'always', itemCount: 6 })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.material-display-button').filter({ hasText: '超长目录素材' }).click()

  const dialog = page.locator('.material-detail-dialog')
  const body = dialog.locator('.material-detail-body')
  const outline = await openDetailOutline(page)
  const outlineList = outline.locator('.material-text-outline-list')
  const lastHeading = `长目录第 ${String(LONG_OUTLINE_COUNT).padStart(2, '0')} 节`
  await expect(outline).toBeVisible()
  await expect(outline.locator('li')).toHaveCount(LONG_OUTLINE_COUNT)
  await expect.poll(() => outlineList.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)

  const activeOutlineVisible = () => outlineList.evaluate((element) => {
    const active = element.querySelector('[aria-current="location"]')
    if (!(active instanceof HTMLElement)) return false
    const listRect = element.getBoundingClientRect()
    const itemRect = active.getBoundingClientRect()
    return itemRect.top >= listRect.top - 1 && itemRect.bottom <= listRect.bottom + 1
  })

  await body.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(outline.getByRole('button', { name: lastHeading })).toHaveAttribute('aria-current', 'location')
  await expect.poll(activeOutlineVisible).toBe(true)
  await expect.poll(() => outlineList.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)

  await body.evaluate((element) => { element.scrollTop = 0 })
  await expect(outline.getByRole('button', { name: '长目录第 01 节' })).toHaveAttribute('aria-current', 'location')
  await expect.poll(activeOutlineVisible).toBe(true)
})

test('material detail automatically shows a useful outline and honors the off mode', async ({ page }) => {
  await mockApp(page, { outlineMode: 'auto' })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  await openDetailOutline(page)

  await page.unrouteAll({ behavior: 'wait' })
  await mockApp(page, { outlineMode: 'off' })
  await page.reload()
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  await expect(page.getByRole('navigation', { name: '正文目录' })).toHaveCount(0)
})

test('material detail splits major headings and generates selected sections inline', async ({ page }) => {
  const api = await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()

  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.getByRole('radio', { name: '随机', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: '前往生成模块', exact: true }).click()
  await expect(page.locator('.generator-workspace-page')).toBeVisible()
  await expect(dialog.getByRole('radio', { name: '随机', exact: true })).toBeChecked()
  await expect(dialog.getByRole('button', { name: '前往生成模块', exact: true })).toHaveCount(0)
  await dialog.getByRole('radio', { name: '随机' }).click()
  const panel = dialog.getByRole('region', { name: '素材正文随机生成' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('已识别 3 段')
  await expect(panel.locator('.material-section-random-list article')).toHaveCount(3)
  await expect(panel).toContainText('（一）执行原则')

  await panel.getByLabel('正文随机生成条数').fill('2')
  await panel.getByLabel('正文随机固定种子').fill('detail-section-seed')
  await panel.getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await panel.getByRole('button', { name: '随机生成', exact: true }).click()

  const results = panel.getByRole('region', { name: '正文随机结果' })
  await expect(results).toBeVisible()
  await expect(results.locator('.material-section-random-result-list article')).toHaveCount(2)
  await expect(results).toContainText('本次随机 2 段')
  await expect.poll(api.historyRequestCount).toBe(1)
  expect(api.lastHistoryRequest()).toMatchObject({
    groupId: 1,
    countRequested: 2,
    allowRepeat: false,
    resultItemIds: [],
    resultMeta: { engine: 'client' },
    ruleSnapshot: {
      sourceMeta: { source: 'material-detail-sections', materialId: 1 },
    },
  })
  await expect(results).toContainText('已保存到生成历史 #1')

  await panel.getByLabel('正文随机导出格式').selectOption('json')
  const downloadPromise = page.waitForEvent('download')
  await panel.getByRole('button', { name: '导出结果' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^material-1-random-.+\.json$/)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileOverflow = await dialog.evaluate((element) => {
    const body = element.querySelector('.material-detail-body') as HTMLElement
    return {
      dialog: element.scrollWidth - element.clientWidth,
      body: body.scrollWidth - body.clientWidth,
    }
  })
  expect(mobileOverflow.dialog).toBeLessThanOrEqual(2)
  expect(mobileOverflow.body).toBeLessThanOrEqual(2)

  await panel.getByLabel('正文切分方式').selectOption('all')
  await expect(panel).toContainText('已识别 4 段')
  await expect(results).toHaveCount(0)

  await panel.getByLabel('正文切分方式').selectOption('major')
  await panel.getByLabel('标题识别强度').selectOption('balanced')
  await panel.getByLabel('正文随机生成条数').fill('3')
  await panel.getByLabel('额外标题规则').fill('1|模块标题|^\\[模块(?:A|B)\\]$')
  await dialog.getByRole('radio', { name: '预览' }).click()
  await dialog.getByRole('radio', { name: '随机' }).click()
  await expect(panel.getByLabel('正文切分方式')).toHaveValue('major')
  await expect(panel.getByLabel('标题识别强度')).toHaveValue('balanced')
  await expect(panel.getByLabel('正文随机生成条数')).toHaveValue('3')
  await expect(panel.getByLabel('额外标题规则')).toHaveValue('1|模块标题|^\\[模块(?:A|B)\\]$')

  await panel.getByRole('checkbox', { name: '允许重复' }).check()
  await panel.getByLabel('正文随机生成条数').fill('200')
  await panel.getByRole('button', { name: '随机生成', exact: true }).click()
  await expect.poll(api.serverRandomRequestCount).toBe(1)
  await expect(panel.getByRole('region', { name: '正文随机结果' })).toContainText('本次随机 200 段')
  await expect.poll(api.historyRequestCount).toBe(2)
  expect(api.lastHistoryRequest()).toMatchObject({
    countRequested: 200,
    allowRepeat: true,
    resultMeta: { engine: 'server' },
  })
  const expandedMobileOverflow = await dialog.evaluate((element) => {
    const body = element.querySelector('.material-detail-body') as HTMLElement
    return {
      dialog: element.scrollWidth - element.clientWidth,
      body: body.scrollWidth - body.clientWidth,
    }
  })
  expect(expandedMobileOverflow.dialog).toBeLessThanOrEqual(2)
  expect(expandedMobileOverflow.body).toBeLessThanOrEqual(2)
})

test('material detail retries failed asset loading and reopens from cache', async ({ page }) => {
  const api = await mockApp(page, { failFirstDetail: true })
  await page.goto('/')
  await openFixtureLibrary(page)

  const mixedMaterial = page.locator('.material-display-button').nth(1)
  await expect(mixedMaterial).toBeVisible()
  await mixedMaterial.click()
  const failure = page.locator('.material-detail-dialog').getByRole('alert').filter({ hasText: '附件读取失败' })
  await expect(failure).toBeVisible()
  expect(api.detailRequestCount()).toBe(3)
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.getByTitle('收藏素材', { exact: true })).toBeDisabled()
  await expect(dialog.getByTitle('置顶素材', { exact: true })).toBeDisabled()
  await expect(dialog.locator('button').filter({ hasText: /^编辑$/ })).toBeDisabled()

  await failure.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.locator('.material-detail-dialog .media-result-images')).toBeVisible()
  expect(api.detailRequestCount()).toBe(4)
  await expect(dialog.getByTitle('收藏素材', { exact: true })).toBeEnabled()
  await expect(dialog.locator('button').filter({ hasText: /^编辑$/ })).toBeEnabled()

  await page.locator('.material-detail-dialog').getByTitle('关闭').click()
  await expect(page.locator('.material-detail-dialog')).toBeHidden()
  await mixedMaterial.click()
  await expect(page.locator('.material-detail-dialog .media-result-images')).toBeVisible()
  expect(api.detailRequestCount()).toBe(4)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileOverflow = await page.locator('.material-detail-dialog').evaluate((dialog) => ({
    dialog: dialog.scrollWidth - dialog.clientWidth,
    body: (dialog.querySelector('.material-detail-body') as HTMLElement).scrollWidth -
      (dialog.querySelector('.material-detail-body') as HTMLElement).clientWidth,
  }))
  expect(mobileOverflow.dialog).toBeLessThanOrEqual(2)
  expect(mobileOverflow.body).toBeLessThanOrEqual(2)
  await expect(page.locator('.material-detail-dialog').getByRole('button', { name: '最大化弹层' })).toHaveCount(0)
  await expect(page.locator('.material-detail-overlay')).not.toHaveClass(/resizable-overlay/)
})

test('material detail ignores a delayed response after closing and switching materials', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  let finishFirstDetail!: () => void
  const delayFirstDetail = new Promise<void>((resolve) => { finishFirstDetail = resolve })
  await mockApp(page, { delayFirstDetail })
  await page.goto('/')
  await openFixtureLibrary(page)

  await page.locator('.material-display-button').first().click()
  let dialog = page.locator('.material-detail-dialog')
  await expect(dialog.getByRole('status').filter({ hasText: '正在读取素材详情' })).toBeVisible()
  await expect(dialog.locator('.material-detail-loading-preview')).toContainText('这是用于验证正文大标题切分的总体说明。')
  await page.keyboard.press('Escape')
  await page.locator('.material-display-button').nth(1).click()

  dialog = page.locator('.material-detail-dialog')
  await expect(dialog.locator('.material-detail-header strong').first()).toHaveText('图文素材')
  await expect(dialog.locator('.media-result-images')).toBeVisible()
  finishFirstDetail()
  await page.waitForTimeout(650)
  await expect(dialog.locator('.material-detail-header strong').first()).toHaveText('图文素材')
  await expect(dialog.locator('.media-result-images')).toBeVisible()
})

test('material metadata controls wait for the authoritative detail', async ({ page }) => {
  let finish!: () => void
  const delayFirstDetail = new Promise<void>((resolve) => { finish = resolve })
  await mockApp(page, { delayFirstDetail })
  await page.goto('/?workspace=materials')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.getByTitle('收藏素材', { exact: true })).toBeDisabled()
  await expect(dialog.getByTitle('置顶素材', { exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '编辑', exact: true })).toBeDisabled()
  finish()
  await expect(dialog.getByTitle('收藏素材', { exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: '编辑', exact: true })).toBeEnabled()
})

test('material metadata keeps its draft panel and reopens the confirmed revision', async ({ page }) => {
  const api = await mockApp(page)
  const item = Object.assign(api.data.items[0], { revision: 1, favorite: false, note: null as string | null })
  await page.route('**/api/update_item_meta', async (route) => {
    const patch = route.request().postDataJSON() as { favorite?: boolean; note?: string | null }
    if (patch.favorite !== undefined) item.favorite = patch.favorite
    if (Object.hasOwn(patch, 'note')) item.note = patch.note?.trim() || null
    item.revision += 1
    await route.fulfill({ json: { message: '素材信息已更新', revision: item.revision } })
  })
  await page.goto('/?workspace=materials')
  await openFixtureLibrary(page)
  const row = page.locator('.material-display-button').first()
  await row.click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('button', { name: '素材信息', exact: true }).click()
  const note = dialog.getByPlaceholder('添加素材备注...')
  await note.fill('  草稿备注  ')
  await dialog.getByTitle('收藏素材', { exact: true }).click()
  await expect(dialog.getByTitle('取消收藏', { exact: true })).toBeEnabled()
  await expect(note).toHaveValue('  草稿备注  ')
  await dialog.getByRole('button', { name: '保存备注', exact: true }).click()
  await expect(note).toHaveValue('草稿备注')
  await expect(dialog.getByRole('button', { name: '保存备注', exact: true })).toBeDisabled()
  await dialog.getByTitle('关闭', { exact: true }).click()
  await expect(dialog).toBeHidden()
  await row.click()
  await expect(dialog.getByTitle('取消收藏', { exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '素材信息', exact: true }).click()
  await expect(note).toHaveValue('草稿备注')
  expect(api.detailRequestCount()).toBe(2)
})

test('material detail ignores a delayed version list after switching materials', async ({ page }) => {
  const api = await mockApp(page, { delayFirstVersions: true })
  await page.goto('/')
  await openFixtureLibrary(page)

  await page.locator('.material-display-button').first().click()
  let dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '版本' }).click()
  await expect.poll(api.versionRequestCount).toBe(1)
  await dialog.getByTitle('关闭').click()
  await page.locator('.material-display-button').nth(1).click()

  dialog = page.locator('.material-detail-dialog')
  await expect(dialog.locator('.media-result-images')).toBeVisible()
  await dialog.getByRole('radio', { name: '版本' }).click()
  await expect(dialog).toContainText('素材 2 的版本')
  await page.waitForTimeout(950)
  await expect(dialog).toContainText('素材 2 的版本')
  await expect(dialog).not.toContainText('素材 1 的版本')
})

test('material detail explains empty text and protects invalid source snapshots', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { sessionStorage.setItem('e2e-copied-text', text) } },
    })
  })
  await mockApp(page, { invalidSourceArtifact: true, itemCount: 5 })
  await page.goto('/')
  await openFixtureLibrary(page)

  await page.locator('.material-display-button').filter({ hasText: '空正文素材' }).click()
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.getByRole('status').filter({ hasText: '暂无正文' })).toBeVisible()
  await dialog.getByRole('button', { name: '素材信息', exact: true }).click()
  await dialog.getByText('来源快照校验异常').click()
  await expect(dialog.getByText('完整性校验未通过，复制时将使用当前素材正文，原始 HTML 已停用。')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '复制当前正文' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '复制原始 HTML' })).toHaveCount(0)

  await dialog.getByTitle('关闭').click()
  await page.locator('.material-display-button').first().click()
  await dialog.getByRole('button', { name: '素材信息', exact: true }).click()
  await dialog.getByText('来源快照校验异常').click()
  await dialog.getByRole('button', { name: '复制当前正文' }).click()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('e2e-copied-text'))).toBe(SECTIONED_DETAIL)
})

test('user appearance redraws an already open Mermaid diagram without changing its dark theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await mockApp(page, { theme: 'dark' })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(2).click()
  const diagram = page.locator('.material-detail-dialog .display-mermaid.rendered')
  await expect(diagram).toBeVisible({ timeout: 20_000 })
  const stroke = () => diagram.locator('path.flowchart-link').first().evaluate((element) => getComputedStyle(element).stroke)
  const initial = await stroke()
  await page.evaluate(async () => {
    const modulePath = '/src/modules/appearancePreferences.ts'
    const { saveAppearanceColors } = await import(/* @vite-ignore */ modulePath)
    if (!saveAppearanceColors({ action: '#75519a', selection: '#905a82', tint: '#95869e' })) throw new Error('Fixture palette could not save')
  })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const expected = await page.evaluate(() => {
    const hex = document.documentElement.style.getPropertyValue('--user-appearance-action-primary')
    return `rgb(${[1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`
  })
  await expect.poll(stroke).toBe(expected)
  expect(expected).not.toBe(initial)
  await expect(diagram).toContainText('用户发起更换')
  await page.evaluate(async () => {
    const modulePath = '/src/modules/appearancePreferences.ts'
    const { saveAppearanceColors } = await import(/* @vite-ignore */ modulePath)
    saveAppearanceColors(null)
  })
  await expect.poll(stroke).toBe(initial)
})

async function collectAppearanceRuntimeErrors(page: Page) {
  const errors: string[] = []
  const browserDiagnostics: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') browserDiagnostics.push(message.text()) })
  await page.addInitScript(() => {
    const target = window as Window & { appearanceDiagnostics: { errors: string[]; rejections: string[] } }
    target.appearanceDiagnostics = { errors: [], rejections: [] }
    const originalError = console.error
    // 区分真实 JS 错误与浏览器自己的 viewport/HTTP 诊断；后者完整附档，不静默过滤。
    console.error = (...args: unknown[]) => {
      target.appearanceDiagnostics.errors.push(args.map((value) => String(value)).join(' '))
      originalError.apply(console, args)
    }
    window.addEventListener('unhandledrejection', (event) => target.appearanceDiagnostics.rejections.push(String(event.reason)))
  })
  return async () => {
    await test.info().attach('appearance-browser-diagnostics', { body: JSON.stringify(browserDiagnostics), contentType: 'application/json' })
    expect(errors).toEqual([])
    expect(await page.evaluate(() => (window as Window & { appearanceDiagnostics: { errors: string[]; rejections: string[] } }).appearanceDiagnostics)).toEqual({ errors: [], rejections: [] })
  }
}

async function currentAppearanceAccent(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--apple-accent)'
    document.body.append(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  })
}

test('user appearance settles queued Mermaid diagrams after rapid saves and resets', async ({ page }) => {
  const expectNoErrors = await collectAppearanceRuntimeErrors(page)
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await mockApp(page, { theme: 'dark' })
  let releaseImport: () => void = () => undefined
  const pendingImport = new Promise<void>((resolve) => { releaseImport = resolve })
  let importHeld = false
  // 暂缓真实动态依赖，确定第一项任务在途、后续图表仍排队；不替换 Mermaid 或 SVG 输出。
  await page.route('**/mermaid.js*', async (route) => {
    importHeld = true
    await pendingImport
    await route.continue()
  })
  try {
    await page.goto('/')
    await openFixtureLibrary(page)
    await page.locator('.material-display-button').filter({ hasText: 'Mermaid 图型样式验收' }).click()
    const diagrams = page.locator('.material-detail-dialog .display-mermaid')
    await expect(diagrams).toHaveCount(5)
    await expect.poll(() => importHeld).toBe(true)
    await expect(page.locator('.material-detail-dialog .display-mermaid.rendered')).toHaveCount(0)
    await page.evaluate(async () => {
      const modulePath = '/src/modules/appearancePreferences.ts'
      const { saveAppearanceColors } = await import(/* @vite-ignore */ modulePath)
      const plum = { action: '#75519a', selection: '#905a82', tint: '#95869e' }
      const forest = { action: '#28704c', selection: '#526d39', tint: '#789082' }
      if (!saveAppearanceColors(plum)) throw new Error('First palette could not save')
      // 让首次 revision 确实卸载旧 Reader，再在下一次队列执行前连续更新、重置并保存。
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      for (const colors of [forest, null, plum, null, forest]) {
        if (!saveAppearanceColors(colors)) throw new Error('Rapid palette update failed')
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    })
    await expect(page.locator('.material-detail-dialog .display-mermaid.rendered')).toHaveCount(0)
    releaseImport()
    await expect(page.locator('.material-detail-dialog .display-mermaid.rendered')).toHaveCount(5, { timeout: 20_000 })
    await expect(page.locator('.material-detail-dialog .display-mermaid.failed')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const accent = await currentAppearanceAccent(page)
    for (const selector of ['path.flowchart-link', 'line.messageLine0']) {
      await expect.poll(() => diagrams.locator(selector).first().evaluate((element) => getComputedStyle(element).stroke)).toBe(accent)
    }
    await expect(page.locator('.material-detail-dialog')).toContainText('返回处理结果')
    await expectNoErrors()
  } finally {
    releaseImport()
  }
})

test('user appearance follows system changes with current Mermaid colors and browser chrome', async ({ page }) => {
  const expectNoErrors = await collectAppearanceRuntimeErrors(page)
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await mockApp(page, { theme: 'system' })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(2).click()
  const diagram = page.locator('.material-detail-dialog .display-mermaid.rendered')
  await expect(diagram).toBeVisible({ timeout: 20_000 })
  await page.evaluate(async () => {
    const modulePath = '/src/modules/appearancePreferences.ts'
    const { saveAppearanceColors } = await import(/* @vite-ignore */ modulePath)
    if (!saveAppearanceColors({ action: '#75519a', selection: '#905a82', tint: '#95869e' })) throw new Error('System palette could not save')
  })
  const colors: string[] = []
  for (const theme of ['light', 'dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).not.toHaveAttribute('data-theme')
    await expect.poll(() => page.evaluate((mode) => {
      const saved = JSON.parse(localStorage.getItem('random-token-studio:appearance:v1')!).tokens as Record<string, string>
      const root = document.documentElement
      return root.style.getPropertyValue('--user-appearance-action-primary') === saved[`--user-appearance-action-primary-${mode}`]
        && [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].every((meta) => meta.content === saved[`--user-appearance-canvas-${mode}`])
    }, theme)).toBe(true)
    const accent = await currentAppearanceAccent(page)
    await expect.poll(() => diagram.locator('path.flowchart-link').first().evaluate((element) => getComputedStyle(element).stroke)).toBe(accent)
    colors.push(accent)
  }
  expect(colors[1]).not.toBe(colors[0])
  expect(colors[2]).toBe(colors[0])
  await expectNoErrors()
})

test('material detail renders indented Mermaid without header overlap on desktop and mobile', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(2).click()

  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('button', { name: '素材信息', exact: true }).click()
  const sourcePanel = dialog.getByRole('region', { name: '素材来源详情' })
  await expect(sourcePanel).toBeVisible()
  await expect(sourcePanel.getByRole('rowheader', { name: '文件名', exact: true })).toBeVisible()
  await expect(sourcePanel.getByRole('rowheader', { name: '页码', exact: true })).toBeVisible()
  await sourcePanel.getByText('技术详情 · 1 项', { exact: true }).click()
  await expect(sourcePanel.getByRole('rowheader', { name: '导入任务 ID', exact: true })).toBeVisible()
  await expect(sourcePanel.getByRole('rowheader', { name: 'sourceFileName', exact: true })).toHaveCount(0)
  await expect(dialog.locator('.display-mermaid.rendered')).toBeVisible()
  await expect(dialog.locator('.display-code-language', { hasText: /^text$/ })).toHaveCount(0)
  await expect(dialog.getByRole('heading', { name: '后续内容' })).toBeVisible()
  const diagram = dialog.locator('.display-mermaid')
  await expect(diagram.locator('.display-mermaid-svg')).toContainText('用户发起更换')
  await expect(diagram.locator('.display-mermaid-svg')).toContainText('更新当前器材')
  await expect(diagram.locator('foreignObject')).toHaveCount(0)
  await expect(diagram.getByRole('toolbar', { name: '流程图浏览工具' })).toBeVisible()
  const appleAppearance = await diagram.evaluate((element) => {
    const toolbar = element.querySelector<HTMLElement>('.display-mermaid-toolbar')
    const action = element.querySelector<HTMLElement>('.display-mermaid-action')
    const viewport = element.querySelector<HTMLElement>('.display-mermaid-viewport')
    const node = element.querySelector<SVGGraphicsElement>('.node rect')
    const header = element.querySelector<HTMLElement>('.display-mermaid-header')
    const toolbarStyle = toolbar ? getComputedStyle(toolbar) : null
    const actionStyle = action ? getComputedStyle(action) : null
    const viewportStyle = viewport ? getComputedStyle(viewport) : null
    const nodeStyle = node ? getComputedStyle(node) : null
    const headerStyle = header ? getComputedStyle(header) : null
    return {
      actionHeight: Math.round(action?.getBoundingClientRect().height ?? 0),
      canvasHasGrid: viewportStyle?.backgroundImage !== 'none',
      groupedToolbar: Boolean(toolbarStyle && Number.parseFloat(toolbarStyle.borderRadius) >= 10),
      headerHasMaterial: Boolean(headerStyle && (headerStyle.backdropFilter !== 'none' || headerStyle.webkitBackdropFilter !== 'none')),
      nodeHasDepth: nodeStyle?.filter !== 'none',
      systemControlHeight: Number.parseFloat(actionStyle?.height ?? '0'),
      verticalScrollChaining: viewportStyle?.overscrollBehaviorY,
    }
  })
  const expectedControlHeight = await page.evaluate(() => matchMedia('(max-width: 600px), (pointer: coarse)').matches ? 44 : 28)
  expect(appleAppearance).toEqual({
    actionHeight: expectedControlHeight,
    canvasHasGrid: true,
    groupedToolbar: true,
    headerHasMaterial: true,
    nodeHasDepth: true,
    systemControlHeight: expectedControlHeight,
    verticalScrollChaining: 'auto',
  })
  const lightNodeFill = await diagram.evaluate((element) => {
    const node = element.querySelector<SVGGraphicsElement>('.node rect')
    return node ? getComputedStyle(node).fill : ''
  })
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark'
  })
  await expect.poll(() => diagram.evaluate((element) => {
    const node = element.querySelector<SVGGraphicsElement>('.node rect')
    return node ? getComputedStyle(node).fill : ''
  })).not.toBe(lightNodeFill)
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light'
  })
  await expect.poll(() => diagram.evaluate((element) => {
    const node = element.querySelector<SVGGraphicsElement>('.node rect')
    return node ? getComputedStyle(node).fill : ''
  })).toBe(lightNodeFill)
  await diagram.getByRole('button', { name: '按原始字号阅读流程图' }).click()
  await expect(diagram.locator('.display-mermaid-scale')).toHaveText('100%')
  await expect(diagram.getByRole('button', { name: '按原始字号阅读流程图' })).toHaveAttribute('aria-pressed', 'true')
  const canvas = diagram.locator('.display-mermaid-viewport')
  await canvas.focus()
  await canvas.press('0')
  await expect(diagram.getByRole('button', { name: '使流程图适应宽度' })).toHaveAttribute('aria-pressed', 'true')
  await canvas.press('1')
  await expect(diagram.locator('.display-mermaid-scale')).toHaveText('100%')
  await diagram.getByRole('button', { name: '使流程图适应宽度' }).click()
  const initialScale = Number.parseInt((await diagram.locator('.display-mermaid-scale').textContent()) ?? '', 10)
  await diagram.getByRole('button', { name: '放大流程图' }).click()
  await expect.poll(async () => Number.parseInt((await diagram.locator('.display-mermaid-scale').textContent()) ?? '', 10)).toBeGreaterThan(initialScale)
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
  await expect.poll(() => dialog.locator('.material-detail-header').evaluate((element) => getComputedStyle(element).flexDirection)).toBe('row')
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
  expect(mobileLayout.headerDirection).toBe('row')
})

test('material detail renders major Mermaid types and keeps large diagrams readable', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  const galleryItem = page.locator('.material-display-button').filter({ hasText: 'Mermaid 图型样式验收' })
  await expect(galleryItem).toHaveCount(1)
  await galleryItem.click()

  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.locator('.display-mermaid.rendered')).toHaveCount(5, { timeout: 20_000 })
  await expect(dialog.locator('.display-mermaid.failed')).toHaveCount(0)
  await expect(dialog.locator('foreignObject')).toHaveCount(0)
  const ordinaryCode = dialog.locator('.display-code-block').filter({ hasText: 'info.getDept()' })
  await expect(ordinaryCode).toHaveCount(1)
  await expect(ordinaryCode.locator('.display-code-language')).toHaveText('text')

  for (const [kind, label] of [
    ['flowchart', '流程图'],
    ['sequence', '时序图'],
    ['class', '类图'],
    ['state', '状态图'],
    ['gantt', '甘特图'],
  ] as const) {
    const diagram = dialog.locator(`[data-mermaid-kind="${kind}"]`)
    await expect(diagram).toHaveCount(1)
    await expect(diagram.getByText(label, { exact: true })).toBeVisible()
    await expect(diagram.getByRole('toolbar', { name: `${label}浏览工具` })).toBeVisible()
    const svgSemantics = await diagram.evaluate((element) => {
      const svg = element.querySelector('.display-mermaid-svg svg')
      return { label: svg?.getAttribute('aria-label'), role: svg?.getAttribute('role') }
    })
    expect(svgSemantics).toEqual({ label, role: 'img' })
  }

  const sequenceDiagram = dialog.locator('[data-mermaid-kind="sequence"]')
  const actorAlignment = await sequenceDiagram.evaluate((element) =>
    Array.from(element.querySelectorAll<SVGGElement>('g[data-et="participant"]')).map((actor) => {
      const rect = actor.querySelector<SVGGraphicsElement>('rect.actor')
      const text = actor.querySelector<SVGGraphicsElement>('text.actor.actor-box')
      if (!rect || !text) return { centered: false, contained: false }
      const rectBounds = rect.getBoundingClientRect()
      const textBounds = text.getBoundingClientRect()
      return {
        centered: Math.abs(
          (rectBounds.left + rectBounds.right) / 2 - (textBounds.left + textBounds.right) / 2,
        ) <= 1,
        contained: textBounds.left >= rectBounds.left - 1 && textBounds.right <= rectBounds.right + 1,
      }
    }),
  )
  expect(actorAlignment.length).toBeGreaterThan(0)
  expect(actorAlignment.every(({ centered, contained }) => centered && contained)).toBe(true)

  await sequenceDiagram.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const fullscreenTrigger = sequenceDiagram.getByRole('button', { name: '全屏查看时序图' })
  // 先让按钮进入可点击区域，避免把 Playwright 点击前的自动滚动算成全屏恢复偏移。
  await fullscreenTrigger.scrollIntoViewIfNeeded()
  const detailBody = dialog.locator('.material-detail-body')
  const inlineLayout = await sequenceDiagram.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    scrollTop: element.closest('.material-detail-body')?.scrollTop ?? 0,
  }))
  await fullscreenTrigger.click()
  const fullscreenDiagram = page.locator('[data-mermaid-fullscreen]')
  await expect(fullscreenDiagram).toBeVisible()
  const placeholder = dialog.locator('.display-mermaid-placeholder')
  await expect(placeholder).toHaveCount(1)
  const placeholderHeight = await placeholder.evaluate((element) => element.getBoundingClientRect().height)
  expect(Math.abs(placeholderHeight - inlineLayout.height)).toBeLessThanOrEqual(1)
  const fullscreenLayout = await fullscreenDiagram.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const viewport = element.querySelector<HTMLElement>('.display-mermaid-viewport')
    return {
      coversViewport: bounds.left <= 0 && bounds.top <= 0 &&
        bounds.right >= window.innerWidth && bounds.bottom >= window.innerHeight,
      maxHeight: viewport ? getComputedStyle(viewport).maxHeight : '',
      portaled: element.parentElement === document.body,
    }
  })
  expect(fullscreenLayout).toEqual({ coversViewport: true, maxHeight: 'none', portaled: true })
  await fullscreenDiagram.getByRole('button', { name: '退出时序图全屏' }).click()
  await expect(page.locator('[data-mermaid-fullscreen]')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(sequenceDiagram.getByRole('button', { name: '全屏查看时序图' })).toBeFocused()
  expect(Math.abs(await detailBody.evaluate((element) => element.scrollTop) - inlineLayout.scrollTop)).toBeLessThanOrEqual(1)

  await sequenceDiagram.getByRole('button', { name: '全屏查看时序图' }).click()
  await expect(page.locator('[data-mermaid-fullscreen]')).toBeVisible()
  // 工具提示的 Escape 只收起提示；将键盘焦点移到画布，再验证全屏的关闭行为。
  await page.locator('[data-mermaid-fullscreen] .display-mermaid-viewport').focus()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-mermaid-fullscreen]')).toHaveCount(0)
  await expect(dialog).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await sequenceDiagram.getByRole('button', { name: '全屏查看时序图' }).click()
  const mobileFullscreenLayout = await page.locator('[data-mermaid-fullscreen]').evaluate((element) => {
    const toolbar = element.querySelector<HTMLElement>('.display-mermaid-toolbar')
    const viewport = element.querySelector<HTMLElement>('.display-mermaid-viewport')
    return {
      toolbarOverflow: toolbar ? toolbar.scrollWidth - toolbar.clientWidth : 1,
      viewportHeight: viewport?.clientHeight ?? 0,
    }
  })
  expect(mobileFullscreenLayout.toolbarOverflow).toBeLessThanOrEqual(1)
  expect(mobileFullscreenLayout.viewportHeight).toBeGreaterThan(500)
  await page.locator('[data-mermaid-fullscreen]').getByRole('button', { name: '退出时序图全屏' }).click()
  await expect(page.locator('[data-mermaid-fullscreen]')).toHaveCount(0)
  await expect(dialog).toBeVisible()

  const wideFlowchart = dialog.locator('[data-mermaid-kind="flowchart"]')
  await expect(wideFlowchart.locator('.node')).toHaveCount(24)
  await expect.poll(async () => Number.parseInt((await wideFlowchart.locator('.display-mermaid-scale').textContent()) ?? '', 10)).toBeLessThan(35)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => Number.parseInt((await wideFlowchart.locator('.display-mermaid-scale').textContent()) ?? '', 10)).toBeLessThanOrEqual(20)
  const mobileCanvas = await wideFlowchart.evaluate((element) => {
    const viewport = element.querySelector<HTMLElement>('.display-mermaid-viewport')
    const action = element.querySelector<HTMLElement>('.display-mermaid-action')
    return {
      actionHeight: action?.getBoundingClientRect().height ?? 0,
      canvasOverflow: viewport ? getComputedStyle(viewport).overflowX : '',
      diagramOverflow: element.scrollWidth - element.clientWidth,
    }
  })
  expect(mobileCanvas).toEqual({ actionHeight: 44, canvasOverflow: 'auto', diagramOverflow: 0 })
})

test('material detail can maximize to the viewport without leftover size caps', async ({ page, hasTouch }) => {
  test.skip(hasTouch, '弹层拖拽和最大化只在精细指针设备启用。')
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()

  const overlay = page.locator('.material-detail-overlay')
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog).toBeVisible()
  await expect(overlay).toHaveClass(/resizable-overlay/)
  const before = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { width: Math.round(rect.width), height: Math.round(rect.height) }
  })
  expect(before.width).toBeLessThan(1300)
  await expect.poll(() => dialog.evaluate((element) => Math.round(element.getBoundingClientRect().height))).toBe(860)

  await dialog.getByRole('button', { name: '最大化弹层' }).click()
  await expect(overlay).toHaveClass(/resizable-overlay-maximized/)
  const after = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const markdown = element.querySelector<HTMLElement>('.material-detail-preview-stack .display-markdown')
    return {
      height: Math.round(rect.height),
      left: Math.round(rect.left),
      markdownWidth: Math.round(markdown?.getBoundingClientRect().width ?? 0),
      top: Math.round(rect.top),
      width: Math.round(rect.width),
    }
  })
  expect(after.left).toBeLessThanOrEqual(2)
  expect(after.top).toBeLessThanOrEqual(2)
  expect(after.width).toBeGreaterThan(1400)
  expect(after.height).toBeGreaterThan(860)
  expect(after.markdownWidth).toBeGreaterThan(640)

  await dialog.getByRole('button', { name: '还原弹层大小' }).click()
  await expect(overlay).not.toHaveClass(/resizable-overlay-maximized/)
})

test.describe('Mermaid visual snapshot regression', () => {
  for (const variant of [
    { name: 'light-desktop', theme: 'light', viewport: { width: 1100, height: 820 } },
    { name: 'dark-desktop', theme: 'dark', viewport: { width: 1100, height: 820 } },
    // Taller capture keeps the whole component inside the dialog scrollport while preserving the 390px mobile layout.
    { name: 'light-mobile', theme: 'light', viewport: { width: 390, height: 1200 } },
  ] as const) {
    test(`${variant.name} matches the Apple-style baseline`, async ({ page }, testInfo) => {
      test.skip(process.env.DISPLAY_SCREENSHOT !== '1' || testInfo.project.name !== 'chromium', 'set DISPLAY_SCREENSHOT=1 and use Chromium')
      await page.setViewportSize(variant.viewport)
      await mockApp(page, { theme: variant.theme })
      await page.goto('/')
      // 中文注释：由应用设置驱动主题，避免启动 effect 覆盖手工修改的深色截图状态。
      await expect(page.locator('html')).toHaveAttribute('data-theme', variant.theme)
      await page.addStyleTag({ content: `
        .system-status-notice { display: none !important; }
        .material-detail-overlay { align-items: flex-start !important; overflow: auto !important; }
        .material-detail-dialog { height: auto !important; max-height: none !important; overflow: visible !important; }
        .material-detail-body { overflow: visible !important; }
      ` })
      await openFixtureLibrary(page)
      await page.locator('.material-display-button').nth(2).click()

      const diagram = page.locator('.material-detail-dialog .display-mermaid')
      await expect(diagram).toHaveClass(/rendered/)
      await expect(page.locator('html')).toHaveAttribute('data-theme', variant.theme)
      await diagram.evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }))
      await expect(diagram).toHaveScreenshot(`mermaid-${variant.name}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.01,
      })
    })
  }
})


test('mobile detail keeps reading space and restores Mermaid scroll after fullscreen', async ({ page, hasTouch }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').filter({ hasText: 'Mermaid 图型样式验收' }).click()
  const dialog = page.locator('.material-detail-dialog')
  const body = dialog.locator('.material-detail-body')
  await expect(dialog.locator('.display-mermaid.rendered')).toHaveCount(5, { timeout: 20_000 })
  const layout = await dialog.evaluate((element) => ({
    title: element.querySelector('.material-detail-header-copy')!.getBoundingClientRect().height,
    body: element.querySelector('.material-detail-body')!.getBoundingClientRect().height,
  }))
  expect(layout.title).toBeLessThan(100)
  expect(layout.body).toBeGreaterThan(667 / 2)

  const trigger = dialog.locator('[data-mermaid-kind="sequence"]').getByRole('button', { name: '全屏查看时序图' })
  await trigger.scrollIntoViewIfNeeded()
  const before = await body.evaluate((element) => element.scrollTop)
  if (hasTouch) await trigger.tap()
  else await trigger.click()
  const fullscreen = page.locator('[data-mermaid-fullscreen]')
  await expect(fullscreen).toBeVisible()
  const close = fullscreen.getByRole('button', { name: '退出时序图全屏' })
  if (hasTouch) await close.tap()
  else await close.click()
  await expect(fullscreen).toHaveCount(0)
  await expect.poll(async () => Math.abs(await body.evaluate((element) => element.scrollTop) - before)).toBeLessThanOrEqual(1)
})

test('image viewer keeps navigation visible when tools are collapsed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const imageDataUrl = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#c1dae1"/></svg>')}`
  await mockApp(page, { imageDataUrl })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(1).click()
  await page.locator('.material-detail-dialog .media-result-image-button[title="detail.png"]').click()

  const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
  const previous = viewer.getByRole('button', { name: '上一张', exact: true })
  const next = viewer.getByRole('button', { name: '下一张', exact: true })
  const image = viewer.locator('.image-viewer-stage img')
  const strip = viewer.getByRole('group', { name: '图片缩略图' })
  // 默认收起工具也必须能用鼠标换图，不能只依赖键盘或“更多”。
  await expect(previous).toBeVisible({ timeout: 3000 })
  await expect(previous).toBeDisabled()
  await expect(strip.locator('button')).toHaveCount(2)
  await next.click()
  await expect(image).toHaveAttribute('alt', 'detail-2.png')
  await expect(next).toBeDisabled()
  await strip.getByRole('button', { name: '查看第 1 张图片' }).click()
  await expect(image).toHaveAttribute('alt', 'detail.png')
  await expect(strip.locator('[aria-current="true"]')).toHaveCount(1)
  await viewer.getByRole('button', { name: '显示工具栏', exact: true }).click()
  await expect(strip).toBeVisible()
  await next.click()
  await viewer.getByRole('button', { name: '隐藏工具栏', exact: true }).click()
  await expect(strip).toBeVisible()
  await previous.click()

  for (const viewport of [{ width: 1280, height: 720 }, { width: 375, height: 667 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(viewport)
    await next.click({ trial: true })
    expect((await next.boundingBox())!.width).toBeGreaterThanOrEqual(44)
    const layout = await viewer.evaluate((element) => {
      const stage = element.querySelector('.image-viewer-stage')!.getBoundingClientRect()
      const strip = element.querySelector('.image-viewer-strip')!.getBoundingClientRect()
      return { stageBottom: stage.bottom, stripTop: strip.top, stripBottom: strip.bottom, stripLeft: strip.left, stripRight: strip.right }
    })
    expect(layout.stageBottom).toBeLessThanOrEqual(layout.stripTop)
    expect(layout.stripBottom).toBeLessThanOrEqual(viewport.height)
    expect(layout.stripLeft).toBeGreaterThanOrEqual(0)
    expect(layout.stripRight).toBeLessThanOrEqual(viewport.width)
  }
  await viewer.getByRole('button', { name: '关闭图片预览', exact: true }).click()
  await expect(viewer).toBeHidden()
})

for (const dimensions of [{ width: 1600, height: 900 }, { width: 600, height: 2400 }, { width: 3200, height: 400 }]) {
  test(`image viewer fits ${dimensions.width}x${dimensions.height} images inside the available stage`, async ({ page, isMobile }) => {
    const imageDataUrl = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${dimensions.width}" height="${dimensions.height}"><rect width="100%" height="100%" fill="#c1dae1"/></svg>`)}`
    await mockApp(page, { imageDataUrl })
    await page.goto('/')
    await openFixtureLibrary(page)
    await page.locator('.material-display-button').nth(1).click()
    await page.locator('.material-detail-dialog .media-result-image-button[title="detail.png"]').click()
    const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
    const image = viewer.locator('.image-viewer-stage img')
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(dimensions.width)

    for (const viewport of [{ width: 1280, height: 720 }, { width: 375, height: 667 }, { width: 568, height: 320 }]) {
      await page.setViewportSize(viewport)
      const layout = await viewer.evaluate((element) => {
        const stage = element.querySelector('.image-viewer-stage')!.getBoundingClientRect()
        const image = element.querySelector('img')!.getBoundingClientRect()
        const wrap = element.querySelector('.image-viewer-image-wrap')!.getBoundingClientRect()
        const caption = element.querySelector('figcaption')!.getBoundingClientRect()
        return {
          contained: image.left >= stage.left && image.right <= stage.right + 1 && image.top >= stage.top && image.bottom <= stage.bottom + 1,
          ratio: image.width / image.height,
          centeredX: Math.abs((image.left + image.right - wrap.left - wrap.right) / 2),
          centeredY: Math.abs((image.top + image.bottom - wrap.top - wrap.bottom) / 2),
          captionVisible: caption.bottom <= stage.bottom + 1 && image.bottom <= caption.top,
          imageHeight: image.height,
        }
      })
      expect(layout.contained).toBe(true)
      expect(layout.ratio).toBeCloseTo(dimensions.width / dimensions.height, 1)
      expect(layout.centeredX).toBeLessThanOrEqual(1)
      expect(layout.centeredY).toBeLessThanOrEqual(1)
      expect(layout.captionVisible).toBe(true)
      expect(layout.imageHeight).toBeGreaterThan(10)
    }
    await viewer.getByRole('button', { name: '显示工具栏', exact: true }).click()
    const expanded = await viewer.evaluate((element) => {
      const toolbar = element.querySelector('.image-viewer-toolbar')!.getBoundingClientRect()
      const stage = element.querySelector('.image-viewer-stage')!.getBoundingClientRect()
      const image = element.querySelector('img')!.getBoundingClientRect()
      return toolbar.bottom <= stage.top && image.top >= stage.top && image.bottom <= stage.bottom + 1
    })
    expect(expanded).toBe(true)
    await viewer.getByRole('button', { name: '隐藏工具栏', exact: true }).click()
    // 放大以画面中心为基准，鼠标拖动和方向键平移后都能还原。
    const beforeZoom = (await image.boundingBox())!
    const center = { x: beforeZoom.x + beforeZoom.width / 2, y: beforeZoom.y + beforeZoom.height / 2 }
    await image.dblclick()
    await expect(viewer).toHaveClass(/zoomed/)
    const afterZoom = (await image.boundingBox())!
    expect(Math.abs(afterZoom.x + afterZoom.width / 2 - center.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(afterZoom.y + afterZoom.height / 2 - center.y)).toBeLessThanOrEqual(1)
    const beforeDrag = await image.evaluate((element) => getComputedStyle(element).transform)
    await page.mouse.move(center.x, center.y)
    await page.mouse.down()
    await page.mouse.move(center.x + 30, center.y + 20)
    await page.mouse.up()
    await expect.poll(() => image.evaluate((element) => getComputedStyle(element).transform)).not.toBe(beforeDrag)
    // 移动 WebKit 不提供鼠标滚轮驱动；桌面使用真实滚轮事件验证平移。
    if (!isMobile) {
      const beforeWheel = await image.evaluate((element) => getComputedStyle(element).transform)
      await page.mouse.wheel(0, 30)
      await expect.poll(() => image.evaluate((element) => getComputedStyle(element).transform)).not.toBe(beforeWheel)
    }
    const stage = viewer.getByRole('region', { name: '图片预览内容' })
    await stage.focus()
    const beforePan = await image.evaluate((element) => getComputedStyle(element).transform)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => image.evaluate((element) => getComputedStyle(element).transform)).not.toBe(beforePan)
    await page.keyboard.press('0')
    await expect(viewer).not.toHaveClass(/zoomed/)
    await expect(image).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
    await viewer.getByRole('button', { name: '下一张', exact: true }).click()
    await expect(image).toHaveAttribute('alt', 'detail-2.png')
  })
}

test('image viewer keeps single-image space and falls back after an original fails', async ({ page }) => {
  const thumbnail = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1600"><rect width="100%" height="100%" fill="#c1dae1"/></svg>')}`
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/viewer-original.svg', async (route) => {
    await pending
    await route.fulfill({ status: 404, body: '', headers: { 'cache-control': 'no-store' } })
  })
  await mockApp(page, { imageDataUrl: '/viewer-original.svg', imageThumbnailUrl: thumbnail, imageAssetCount: 1 })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(1).click()
  await page.locator('.material-detail-dialog .media-result-image-button[title="detail.png"]').click()
  const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
  await expect(viewer.getByRole('status')).toHaveText('正在加载图片…', { timeout: 3000 })
  release()
  await expect(viewer.locator('figcaption')).toContainText('原图不可用，已显示预览图')
  await expect(viewer.locator('.image-viewer-stage img')).toHaveAttribute('src', thumbnail)
  await expect(viewer.locator('.image-viewer-image-wrap')).toHaveAttribute('aria-busy', 'false')
  await expect(viewer.getByRole('group', { name: '图片缩略图' })).toHaveCount(0)
  await page.setViewportSize({ width: 568, height: 320 })
  const stageBottom = await viewer.locator('.image-viewer-stage').evaluate((element) => element.getBoundingClientRect().bottom)
  expect(stageBottom).toBeGreaterThanOrEqual(290)
})

test('image viewer retries failed images without leaving the preview', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  let available = false
  await page.route('**/viewer-retry.svg', async (route) => {
    await pending
    await route.fulfill(available ? {
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="#c1dae1"/></svg>',
      headers: { 'cache-control': 'no-store' },
    } : { status: 503, body: '', headers: { 'cache-control': 'no-store' } })
  })
  await mockApp(page, { imageDataUrl: '/viewer-retry.svg' })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').nth(1).click()
  await page.locator('.material-detail-dialog .media-result-image-button[title="detail.png"]').click()
  const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
  release()
  await expect(viewer.getByRole('alert')).toContainText('图片加载失败')
  available = true
  await viewer.getByRole('button', { name: '重试加载图片' }).click()
  await expect(viewer.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => viewer.locator('.image-viewer-stage img').evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1200)
  await expect(viewer.getByRole('button', { name: '下一张', exact: true })).toBeVisible()
})

for (const theme of ['light', 'dark'] as const) {
  test(`mobile image viewer keeps images and readable controls in ${theme} theme`, async ({ page, hasTouch }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 667 })
    // 使用真实尺寸图片，避免 1px fixture 掩盖可用图片区被挤成零的问题。
    const imageDataUrl = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#c1dae1"/></svg>')}`
    await mockApp(page, { theme, imageDataUrl })
    await page.goto('/')
    await openFixtureLibrary(page)
    await page.locator('.material-display-button').nth(1).click()
    await page.locator('.material-detail-dialog .media-result-image-button[title="detail.png"]').click()
    const viewer = page.locator('.image-viewer-overlay')
    await expect(viewer).toBeVisible()
    await viewer.getByRole('button', { name: '显示工具栏', exact: true }).click()

    for (const viewport of [{ width: 375, height: 667 }, { width: 667, height: 375 }, { width: 568, height: 320 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport)
      await expect.poll(async () => viewer.getByRole('region', { name: '图片预览内容', exact: true }).getByRole('img').evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(100)
      const layout = await viewer.evaluate((element) => {
        const toolbar = element.querySelector<HTMLElement>('.image-viewer-toolbar')!
        const stage = element.querySelector('.image-viewer-stage')!.getBoundingClientRect()
        const strip = element.querySelector('.image-viewer-strip')!.getBoundingClientRect()
        return {
          toolbarEnd: toolbar.getBoundingClientRect().bottom,
          stageStart: stage.top,
          stageEnd: stage.bottom,
          stripStart: strip.top,
          labelWrap: Array.from(toolbar.querySelectorAll('button')).some((button) => getComputedStyle(button).whiteSpace !== 'nowrap'),
          controlsFit: Array.from(toolbar.querySelectorAll('.image-viewer-primary-tools button, .image-viewer-context button, .image-viewer-more > summary')).every((control) => {
            const bounds = control.getBoundingClientRect()
            return bounds.left >= 0 && bounds.right <= window.innerWidth && bounds.top >= 0 && bounds.bottom <= stage.top
          }),
        }
      })
      expect(layout.toolbarEnd).toBeLessThanOrEqual(layout.stageStart)
      expect(layout.stageEnd).toBeLessThanOrEqual(layout.stripStart)
      expect(layout.labelWrap).toBe(false)
      expect(layout.controlsFit).toBe(true)
      if (viewport.width === 375 && process.env.E2E_SCREENSHOTS === '1') {
        await expect(viewer).toHaveCSS('opacity', '1')
        await page.screenshot({ path: testInfo.outputPath('image-viewer-portrait.png') })
      }
    }

    const contrasts = await viewer.locator('.image-viewer-toolbar').evaluate((toolbar) => {
      const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number)
      const luminance = (color: number[]) => color.slice(0, 3).map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      }).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0)
      const surface = rgb(getComputedStyle(toolbar).backgroundColor)
      // 半透明工具栏按白色底图合成，覆盖对比度最不利的浅色背景。
      const background = surface.slice(0, 3).map((value) => value * (surface[3] ?? 1) + 255 * (1 - (surface[3] ?? 1)))
      return Array.from(toolbar.querySelectorAll<HTMLElement>('strong, em, span, button:not(:disabled)')).filter((element) => !element.closest('button:disabled')).map((element) => {
        const style = getComputedStyle(element)
        const color = rgb(style.color)
        const alpha = (color[3] ?? 1) * Number(style.opacity)
        const foreground = color.slice(0, 3).map((value, index) => value * alpha + background[index] * (1 - alpha))
        return (luminance(foreground) + 0.05) / (luminance(background) + 0.05)
      })
    })
    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5)
    // 点击或触摸关闭均应回到素材详情。
    const close = viewer.getByRole('button', { name: '关闭图片预览', exact: true })
    await close.scrollIntoViewIfNeeded()
    if (hasTouch) await close.tap()
    else await close.click()
    await expect(viewer).toHaveCount(0)
  })
}

test('material detail keeps its HTML export menu open while the document is incomplete', async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const source = page.locator('.material-detail-dialog .material-detail-copy-source')
  await expect(source).toBeVisible()
  // 固定渐进排版尚未完成的时点，避免依赖设备快慢才能触发截断保护。
  await source.evaluate((node) => {
    const pending = document.createElement('p')
    pending.className = 'display-markdown-pending'
    pending.textContent = '正在排版后续内容'
    node.append(pending)
  })
  const anchor = page.locator('.material-detail-dialog .material-text-export-anchor')
  await anchor.getByRole('button', { name: '导出', exact: true }).click()
  await anchor.getByRole('button', { name: 'HTML', exact: true }).click()
  await expect(anchor.getByRole('status')).toContainText('正文仍在排版')
  await expect(anchor.getByRole('button', { name: 'HTML', exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await anchor.getByRole('button', { name: 'Markdown', exact: true }).click()
  expect((await download).suggestedFilename()).toMatch(/\.md$/)
})

test('material detail export menu delivers Markdown on touch', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, '触摸事件顺序由移动浏览器验证。')
  await mockApp(page)
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().tap()
  const anchor = page.locator('.material-detail-dialog .material-text-export-anchor')
  await anchor.getByRole('button', { name: '导出', exact: true }).tap()
  const download = page.waitForEvent('download')
  await anchor.getByRole('button', { name: 'Markdown', exact: true }).tap()
  expect((await download).suggestedFilename()).toMatch(/\.md$/)
})

test('mobile reading responds to native selection changes and saves notes beside the editor', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await mockApp(page)
  const state = { status: 'unread', progress: 0, positionOffset: 0, positionLabel: '', summary: '', reviewQuestions: [], insightsHash: null, lastReadAt: null, completedAt: null, updatedAt: null }
  await page.route('**/api/get_reading_workspace', (route) => route.fulfill({
    json: { itemId: 1, textLength: SECTIONED_DETAIL.length, insightsStale: false, state, annotations: [] },
  }))
  await page.route('**/api/load_material_relations', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/save_reading_progress', (route) => route.fulfill({ json: { state } }))
  let saved: Record<string, unknown> | undefined
  let annotationId = 0
  await page.route('**/api/save_reading_annotation', async (route) => {
    saved = route.request().postDataJSON() as Record<string, unknown>
    await route.fulfill({ json: { annotation: { ...saved, id: ++annotationId, excerpt: SECTIONED_DETAIL.slice(0, 8), createdMaterialItemId: null, createdHistoryId: null, createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE } } })
  })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  const reader = dialog.locator('.reading-document')
  await expect(reader).toBeVisible()
  async function selectOpeningText() {
    // 原生手机选区手柄只触发 selectionchange；不派发鼠标或键盘事件。
    await reader.evaluate((element) => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!
      const range = document.createRange()
      range.setStart(text, 0)
      range.setEnd(text, 8)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
    })
  }
  await selectOpeningText()
  const tools = dialog.getByRole('toolbar', { name: '选中文本操作' })
  await expect(tools).toBeVisible()
  const overflow = await tools.evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await expect(tools.getByRole('button', { name: '高亮', exact: true })).toBeVisible()
  const notes = dialog.locator('.reading-inspector-card').filter({ has: page.getByRole('textbox', { name: '批注与书签备注' }) })
  await notes.getByRole('textbox', { name: '批注与书签备注' }).fill('移动阅读批注')
  await notes.getByRole('button', { name: '保存批注', exact: true }).click()
  await expect.poll(() => saved?.note).toBe('移动阅读批注')
  expect(saved).toMatchObject({ annotationType: 'note', startOffset: 0, endOffset: 8 })
  expect(saved?.color).toMatch(/^#[0-9a-f]{6}$/i)
  await expect(dialog.locator('.reading-annotation-row').first()).toContainText('移动阅读批注')

  await selectOpeningText()
  await expect(tools).toBeVisible()
  await dialog.locator('.reading-annotation-row').first().getByRole('button', { name: '编辑', exact: true }).click()
  await expect(notes.getByRole('button', { name: '保存修改', exact: true })).toBeVisible()
  await expect(tools).toBeHidden()
  await selectOpeningText()
  await expect(tools).toBeVisible()
  await expect(notes.getByRole('button', { name: '保存修改', exact: true })).toHaveCount(0)
  await expect(notes.getByRole('textbox', { name: '批注与书签备注' })).toHaveValue('')
  await notes.getByRole('textbox', { name: '批注与书签备注' }).fill('重新选区的新批注')
  await notes.getByRole('button', { name: '保存批注', exact: true }).click()
  await expect.poll(() => saved?.note).toBe('重新选区的新批注')
  expect(saved?.id ?? null).toBeNull()
  await expect(dialog.locator('.reading-annotation-row')).toHaveCount(2)
  await expect(dialog.locator('.reading-annotation-row').first()).toContainText('移动阅读批注')
})

test('mobile focus reading keeps long selections and the final text inside the viewport', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, '手机选区与退出操作需要触控布局。')
  await mockApp(page)
  const state = { status: 'unread', progress: 0, positionOffset: 0, positionLabel: '', summary: '', reviewQuestions: [], insightsHash: null, lastReadAt: null, completedAt: null, updatedAt: null }
  await page.route('**/api/get_reading_workspace', (route) => route.fulfill({
    json: { itemId: 1, textLength: SECTIONED_DETAIL.length, insightsStale: false, state, annotations: [] },
  }))
  await page.route('**/api/load_material_relations', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/save_reading_progress', (route) => route.fulfill({ json: { state } }))

  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 667, height: 375 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await openFixtureLibrary(page)
    await page.locator('.material-display-button').first().tap()
    const dialog = page.locator('.material-detail-dialog')
    await dialog.getByRole('radio', { name: '阅读', exact: true }).tap()
    const reader = dialog.locator('.reading-document')
    await expect(reader).toBeVisible()
    await dialog.getByTitle('只留正文，其余界面退场').tap()
    // 长选区预览会占用多行，验证原生 selectionchange 后正文仍有可阅读高度。
    await reader.evaluate((element) => {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!
      const range = document.createRange()
      range.setStart(text, 0)
      range.setEnd(text, 200)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
    })
    await expect(dialog.getByRole('toolbar', { name: '选中文本操作' })).toBeVisible()
    await expect.poll(() => reader.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return { readable: rect.height >= 120, inside: rect.top >= 0 && rect.bottom <= innerHeight + 1 && rect.left >= 0 && rect.right <= innerWidth + 1 }
    }), { message: `${viewport.width}×${viewport.height} 专注正文应完整留在视口内` }).toEqual({ readable: true, inside: true })
    // 不能仅检查容器尺寸：滚动到末尾后，最后一行也必须出现在正文可视区。
    await reader.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await expect.poll(() => reader.evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      let last = walker.nextNode()!
      for (let node = walker.nextNode(); node; node = walker.nextNode()) last = node
      const range = document.createRange()
      range.setStart(last, last.textContent!.length - 1)
      range.setEnd(last, last.textContent!.length)
      const text = range.getBoundingClientRect()
      const reader = element.getBoundingClientRect()
      return element.scrollTop > 0 && text.top >= reader.top - 1 && text.bottom <= reader.bottom + 1 && text.bottom <= innerHeight + 1
    })).toBe(true)
    await dialog.getByTitle('退出专注阅读（Esc）').tap()
    await expect(dialog.locator('.zen-focus-mode')).toHaveCount(0)
  }
})

test('reading annotation pages preserve navigation, editing and deletion', async ({ page }) => {
  // 正文必须实际溢出阅读区域，末页书签才能验证滚动定位，而不只是分页切换。
  const readingText = Array.from({ length: 8 }, () => SECTIONED_DETAIL).join('\n\n')
  await mockApp(page, { sectionText: readingText })
  const state = { status: 'unread', progress: 0, positionOffset: 0, positionLabel: '', summary: '', reviewQuestions: [], insightsHash: null, lastReadAt: null, completedAt: null, updatedAt: null }
  const annotations = Array.from({ length: 101 }, (_, index) => ({
    id: index + 1, itemId: 1, annotationType: 'bookmark',
    startOffset: Math.floor((index + 1) * readingText.length / 102),
    endOffset: Math.floor((index + 1) * readingText.length / 102),
    excerpt: '', note: `书签备注 ${index + 1}`, color: '', createdMaterialItemId: null,
    createdHistoryId: null, createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE,
  }))
  await page.route('**/api/get_reading_workspace', (route) => route.fulfill({
    json: { itemId: 1, textLength: readingText.length, insightsStale: false, state, annotations },
  }))
  await page.route('**/api/load_material_relations', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/save_reading_progress', (route) => route.fulfill({ json: { state } }))
  let saved: Record<string, unknown> | undefined
  await page.route('**/api/save_reading_annotation', async (route) => {
    saved = route.request().postDataJSON() as Record<string, unknown>
    const original = annotations.find((entry) => entry.id === saved?.id)!
    await route.fulfill({ json: { annotation: { ...original, note: saved.note } } })
  })
  let deleted: Record<string, unknown> | undefined
  await page.route('**/api/delete_reading_annotation', async (route) => {
    deleted = route.request().postDataJSON() as Record<string, unknown>
    await route.fulfill({ json: { deletedCount: 1, message: '标注已删除' } })
  })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  const reader = dialog.locator('.reading-document')
  await expect.poll(() => reader.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  const list = dialog.locator('.reading-annotation-list').first()
  const pagination = dialog.getByLabel('标注分页')
  await expect(list.locator('.reading-annotation-row')).toHaveCount(50)
  await expect(pagination).toContainText('1 / 3')
  await expect(pagination.getByRole('button', { name: '上一页' })).toBeDisabled()
  await expect(list).toContainText('书签备注 1')
  await expect(list).not.toContainText('书签备注 101')

  await pagination.getByRole('button', { name: '下一页' }).click()
  await expect(pagination).toContainText('2 / 3')
  await expect(list).toContainText('书签备注 51')
  await pagination.getByRole('button', { name: '上一页' }).click()
  await expect(pagination).toContainText('1 / 3')
  await expect(list).toContainText('书签备注 1')
  await pagination.getByRole('button', { name: '下一页' }).click()
  await pagination.getByRole('button', { name: '下一页' }).click()
  await expect(pagination).toContainText('3 / 3')
  await expect(list.locator('.reading-annotation-row')).toHaveCount(1)
  const last = list.locator('.reading-annotation-row').first()
  await expect(last).toContainText('书签备注 101')
  await reader.evaluate((element) => { element.scrollTop = 0 })
  await last.locator('.reading-annotation-content').click()
  await expect.poll(() => reader.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await last.getByRole('button', { name: '编辑', exact: true }).click()
  const notes = dialog.locator('.reading-inspector-card').filter({ has: page.getByRole('textbox', { name: '批注与书签备注' }) })
  await expect(notes.getByRole('textbox')).toHaveValue('书签备注 101')
  await notes.getByRole('textbox').fill('修改后的末页书签')
  await notes.getByRole('button', { name: '保存修改' }).click()
  await expect.poll(() => saved?.id).toBe(101)
  expect(saved?.note).toBe('修改后的末页书签')
  await expect(last).toContainText('修改后的末页书签')

  await last.getByRole('button', { name: '删除标注' }).click()
  await expect.poll(() => deleted?.id).toBe(101)
  await expect(pagination).toContainText('2 / 2')
  await expect(pagination.getByRole('button', { name: '下一页' })).toBeDisabled()
  await expect(list.locator('.reading-annotation-row')).toHaveCount(50)
  await expect(list).toContainText('书签备注 51')
  await expect(list).toContainText('书签备注 100')
  await pagination.getByRole('button', { name: '上一页' }).click()
  await expect(pagination).toContainText('1 / 2')
  await expect(list).toContainText('书签备注 1')
  await expect(list).toContainText('书签备注 50')
})


for (const theme of ['light', 'dark'] as const) {
  test(`touch detail exposes secondary actions without hover in ${theme}`, async ({ page, hasTouch }, testInfo) => {
    test.skip(!hasTouch, 'Touch-only discoverability regression')
    await mockApp(page, { theme })
    // 本 fixture 不启动后台服务；独立服务的错误提示不应遮住待测详情入口。
    await page.addLocatorHandler(page.getByRole('alert').filter({ hasText: '服务请求失败' }), async (alert) => { await alert.getByRole('button', { name: '关闭' }).click() })
    await page.goto('/')
    await openFixtureLibrary(page)
    await page.locator('.material-display-button').first().tap()
    const dialog = page.locator('.material-detail-dialog')
    await expect(dialog).toBeVisible()
    const actions = dialog.locator('.material-detail-extra-actions')
    await testInfo.attach('detail-secondary-actions', { body: await dialog.screenshot(), contentType: 'image/png' })
    await expect(actions).toHaveCSS('opacity', '1')
    const information = actions.getByRole('button', { name: '素材信息', exact: true })
    await information.tap()
    await expect(information).toHaveAttribute('aria-expanded', 'true')
    await expect(actions.getByRole('button', { name: '收藏素材', exact: true })).toBeVisible()
    await expect(actions.getByRole('button', { name: '置顶素材', exact: true })).toBeVisible()
  })
}

test('short material keeps the entire more button inside the preview card', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mockApp(page, { sectionText: '单行正文' })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const more = page.locator('.material-detail-copy-source .display-card-menu-anchor button').first()
  await expect(more).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '24px' })
  await expect(more).toBeInViewport({ ratio: 1 })
})

test('正文随机 can search and select beyond eighty candidates and preserves the exact selected pool', async ({ page }) => {
  const sectionText = Array.from({ length: 96 }, (_, index) => `## 候选${String(index + 1).padStart(3, '0')}\n这是正文候选段落的完整内容。`).join('\n\n')
  const api = await mockApp(page, { sectionText })
  await page.goto('/')
  await openFixtureLibrary(page)
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog.getByRole('radio', { name: '随机', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: '前往生成模块', exact: true }).click()
  await expect(page.locator('.generator-workspace-page')).toBeVisible()
  await expect(dialog.getByRole('radio', { name: '随机', exact: true })).toBeChecked()
  await expect(dialog.getByRole('button', { name: '前往生成模块', exact: true })).toHaveCount(0)
  await dialog.getByRole('radio', { name: '随机', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '素材正文随机生成', exact: true })
  const list = panel.getByLabel('正文切分候选', { exact: true })
  await expect(panel).toContainText('已识别 96 段')
  await expect(list.locator('article')).toHaveCount(80)
  await list.getByRole('button', { name: '继续显示 16 段候选', exact: true }).click()
  await expect(list.locator('article')).toHaveCount(96)
  await panel.getByRole('button', { name: '清空', exact: true }).click()
  await list.getByRole('searchbox', { name: '搜索正文候选段落', exact: true }).fill('候选095')
  await expect(list.locator('article')).toHaveCount(1)
  await list.getByRole('checkbox').check()
  await panel.getByLabel('正文随机固定种子').fill('selected-paragraph-seed')
  await panel.getByRole('button', { name: '随机生成', exact: true }).click()
  await expect.poll(api.historyRequestCount).toBe(1)
  const source = (api.lastHistoryRequest()?.ruleSnapshot as { sourceMeta: Record<string, unknown> }).sourceMeta
  expect(source.includedSectionIds).toHaveLength(1)
  expect(source.contentSignature).toBe('content:section-paging')
  expect(source.splitSignature).toEqual(expect.any(String))
  await expect(panel.getByRole('region', { name: '正文随机结果', exact: true })).toContainText('候选095')
  await dialog.getByRole('radio', { name: '预览', exact: true }).click()
  await dialog.getByRole('radio', { name: '随机', exact: true }).click()
  await expect(panel).toContainText('已选择 1 段')
  await expect(panel.getByLabel('正文随机固定种子')).toHaveValue('selected-paragraph-seed')
  await page.evaluate(() => {
    const key = 'random-token-studio-material-section-random-preferences-restore'
    const value = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...value, contentSignature: 'content:changed' }))
  })
  await dialog.getByRole('radio', { name: '预览', exact: true }).click()
  await dialog.getByRole('radio', { name: '随机', exact: true }).click()
  await expect(panel).toContainText('来源正文或切分规则已变化')
  await expect(panel).toContainText('已选择 96 段')
})