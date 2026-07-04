import { expect, test, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-06-27 00:00:00'
const BACKGROUND_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b1636"/>
      <stop offset="0.45" stop-color="#1d5fbf"/>
      <stop offset="1" stop-color="#ff375f"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="34%" r="52%">
      <stop offset="0" stop-color="#ffd60a" stop-opacity="0.9"/>
      <stop offset="0.55" stop-color="#5e5ce6" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <circle cx="456" cy="122" r="170" fill="url(#glow)"/>
  <path d="M52 280 C 172 196, 286 326, 414 236 S 556 246, 620 190" fill="none" stroke="#ffffff" stroke-width="22" stroke-opacity="0.42"/>
  <rect x="88" y="68" width="190" height="34" rx="17" fill="#ffffff" fill-opacity="0.28"/>
  <rect x="88" y="122" width="284" height="22" rx="11" fill="#ffffff" fill-opacity="0.18"/>
</svg>
`)}`
const ALTERNATE_BACKGROUND_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0" stop-color="#240a32"/>
      <stop offset="0.52" stop-color="#7a2cff"/>
      <stop offset="1" stop-color="#32d74b"/>
    </linearGradient>
    <radialGradient id="glow" cx="28%" cy="36%" r="56%">
      <stop offset="0" stop-color="#64d2ff" stop-opacity="0.86"/>
      <stop offset="0.6" stop-color="#ff9f0a" stop-opacity="0.32"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <circle cx="190" cy="130" r="178" fill="url(#glow)"/>
  <path d="M34 104 C 176 34, 274 164, 402 92 S 550 112, 618 72" fill="none" stroke="#ffffff" stroke-width="20" stroke-opacity="0.36"/>
  <rect x="344" y="246" width="190" height="34" rx="17" fill="#ffffff" fill-opacity="0.24"/>
  <rect x="268" y="296" width="284" height="22" rx="11" fill="#ffffff" fill-opacity="0.16"/>
</svg>
`)}`

const backgroundAsset = {
  id: 7,
  title: '动态背景测试',
  fileName: 'dynamic-background.svg',
  mimeType: 'image/svg+xml',
  fileSize: 2048,
  contentHash: 'fullscreen-background-e2e',
  palette: {
    primary: 'rgb(10, 132, 255)',
    secondary: 'rgb(94, 92, 230)',
    accent: 'rgb(255, 214, 10)',
    primarySoft: 'rgb(10 132 255 / 0.34)',
    secondarySoft: 'rgb(94 92 230 / 0.3)',
    accentSoft: 'rgb(255 214 10 / 0.24)',
    surface: 'rgb(22 24 30 / 0.72)',
    ink: 'rgb(245 245 247)',
  },
  tags: ['e2e'],
  weight: 1,
  enabled: true,
  motionPreset: 'soft',
  url: BACKGROUND_SVG,
  thumbnailUrl: BACKGROUND_SVG,
  createdAt: FIXTURE_DATE,
  updatedAt: FIXTURE_DATE,
}
const alternateBackgroundAsset = {
  ...backgroundAsset,
  id: 8,
  title: '随机切换背景',
  fileName: 'random-background.svg',
  contentHash: 'fullscreen-background-random-e2e',
  palette: {
    primary: 'rgb(191, 90, 242)',
    secondary: 'rgb(50, 215, 75)',
    accent: 'rgb(100, 210, 255)',
    primarySoft: 'rgb(191 90 242 / 0.34)',
    secondarySoft: 'rgb(50 215 75 / 0.3)',
    accentSoft: 'rgb(100 210 255 / 0.24)',
    surface: 'rgb(24 20 32 / 0.72)',
    ink: 'rgb(245 245 247)',
  },
  tags: ['e2e', 'random'],
  url: ALTERNATE_BACKGROUND_SVG,
  thumbnailUrl: ALTERNATE_BACKGROUND_SVG,
}

type BackgroundFixtureAsset = typeof backgroundAsset

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function appData(backgroundAssets: BackgroundFixtureAsset[] = [backgroundAsset]) {
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const items = Array.from({ length: 40 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: `动态背景验证素材 ${index + 1}：系统渲染、色彩管理、材料模糊管线。`,
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `fullscreen-background-${index + 1}`,
    assetCount: 0,
    createdAt: FIXTURE_DATE,
    updatedAt: FIXTURE_DATE,
  }))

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
      name: '动态背景样例库',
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
        reader: { fontScale: 'standard', lineHeight: 'standard', highlightKeywords: [] },
        featureFlags: { diagnostics: false, visualScoring: false, worker: false, safeRenderer: true },
      },
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
      itemCount: items.length,
    }],
    activeGroupId: 1,
    items,
    history: [],
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE, itemCount: 0 }],
    quoteItems: [],
    tagStats: [],
    backgroundAssets,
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

// 中文注释：是什么：randomSelectionResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomSelectionResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function randomSelectionResult(items: ReturnType<typeof appData>['items'], count: number) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const selections = items.slice(0, count).map((item) => ({
    id: item.id,
    groupId: item.groupId,
    uniqueKey: item.contentHash,
    value: item.value,
    weight: item.weight,
    item,
    baseWeight: item.weight,
    effectiveWeight: item.weight,
    fairnessMultiplier: 1,
  }))
  const diagnostics = {
    inputCount: items.length,
    disabledCount: 0,
    emptyValueCount: 0,
    zeroWeightCount: 0,
    groupRatioExcludedCount: 0,
    previousExcludedCount: 0,
    fairnessExcludedCount: 0,
    effectiveCandidateCount: items.length,
    uniqueCandidateCount: items.length,
  }
  return {
    selections,
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    values: selections.map((selection) => selection.value),
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    itemIds: selections.map((selection) => selection.id),
    diagnostics,
    meta: {
      algorithm: 'e2e',
      generatedAt: FIXTURE_DATE,
      engine: 'server',
      rng: 'seeded',
      allowRepeat: true,
      weightMode: 'item',
      fairnessMode: 'off',
      excludeScope: 'itemId',
      mixedMode: false,
      candidateCount: items.length,
      uniqueCandidateCount: items.length,
      sourceGroupCount: 1,
      seed: 'fullscreen-background-render',
      poolHash: 'fullscreen-background-pool',
      poolSnapshot: { sampleSize: 0, truncatedCount: 0, totalEffectiveWeight: items.length, items: [] },
      diagnostics,
    },
  }
}

// 中文注释：是什么：mockApp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mockApp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mockApp(
  page: Page,
  options: {
    backgroundAssets?: BackgroundFixtureAsset[]
    pickAsset?: BackgroundFixtureAsset | null
    onPickBackground?: () => void
    onUploadBackground?: () => void
  } = {},
) {
  const backgroundAssets = options.backgroundAssets ?? [backgroundAsset]
  const data = appData(backgroundAssets)
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/save_app_settings', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_material_page', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false }),
    }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/generate_random_selection', (route) => {
    const payload = route.request().postDataJSON() as { rule?: { count?: number } }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(randomSelectionResult(data.items, payload.rule?.count ?? 12)),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_random_stats', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/pick_background_asset', (route) => {
    options.onPickBackground?.()
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(options.pickAsset ?? backgroundAsset) })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/upload_background_asset', (route) => {
    options.onUploadBackground?.()
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...backgroundAsset, id: 99, title: '粘贴背景', fileName: 'pasted-background.png' }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/list_background_assets', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: backgroundAssets,
        total: backgroundAssets.length,
        limit: 80,
        offset: 0,
        hasMore: false,
        summary: {
          total: backgroundAssets.length,
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          enabledCount: backgroundAssets.filter((asset) => asset.enabled && asset.weight > 0).length,
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          disabledCount: backgroundAssets.filter((asset) => !asset.enabled || asset.weight <= 0).length,
          // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          totalWeight: backgroundAssets.reduce((sum, asset) => sum + asset.weight, 0),
        },
      }),
    }),
  )
}

// 中文注释：是什么：generateAndOpenFullscreen 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generateAndOpenFullscreen 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function generateAndOpenFullscreen(page: Page) {
  await openGeneratorWorkspace(page)
  const generatorPage = page.locator('.generator-page')
  await generatorPage.getByPlaceholder('留空则每次随机').fill('fullscreen-background-render')
  await generatorPage.getByLabel('生成数量').fill('12')
  await generatorPage.locator('.generate-button').first().click()
  await expect(page.locator('.media-result-card').first()).toBeVisible()
  await page
    .getByTitle('全屏预览')
    .first()
    // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .evaluate((button) => (button as HTMLButtonElement).click())
  await expect(page.locator('.result-fullscreen')).toBeVisible()
  await expect(page.locator('.fullscreen-dynamic-background')).toBeVisible()
}

// 中文注释：是什么：openGeneratorWorkspace 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openGeneratorWorkspace 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function openGeneratorWorkspace(page: Page) {
  await expect(page.locator('.ambient-workbench.app-ready')).toBeVisible({ timeout: 15_000 })
  const generatorPage = page.locator('.generator-page')
  if (!(await generatorPage.isVisible())) {
    await page.locator('.module-nav-row').filter({ hasText: '生成' }).first().click()
  }
  await expect(generatorPage).toBeVisible()
}

// 中文注释：是什么：openFullscreenResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openFullscreenResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function openFullscreenResult(page: Page) {
  await mockApp(page)
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'generator')
  })
  await page.goto('/')
  await generateAndOpenFullscreen(page)
}

// 中文注释：是什么：openBackgroundWorkspace 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openBackgroundWorkspace 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function openBackgroundWorkspace(page: Page) {
  await expect(page.locator('.ambient-workbench.app-ready')).toBeVisible({ timeout: 15_000 })
  const backgroundPage = page.locator('.background-workspace-page')
  if (!(await backgroundPage.isVisible())) {
    await page.locator('.module-nav-row').filter({ hasText: '背景库' }).first().click()
  }
  await expect(backgroundPage).toBeVisible()
}

// 中文注释：是什么：expectFullscreenBackgroundSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 expectFullscreenBackgroundSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function expectFullscreenBackgroundSource(page: Page, asset: BackgroundFixtureAsset) {
  // 中文注释：是什么：poll 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 poll 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await expect.poll(async () => page.locator('.fullscreen-dynamic-background .fallback-blur').evaluate((image) =>
    (image as HTMLImageElement).src,
  ), { timeout: 15_000 }).toBe(asset.thumbnailUrl || asset.url)
}

// 中文注释：是什么：readCompositedBackgroundReport 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readCompositedBackgroundReport 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readCompositedBackgroundReport(page: Page, screenshot: Buffer) {
  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const metrics = await page.locator('.result-fullscreen').evaluate((root) => {
    const rootRect = root.getBoundingClientRect()
    const panelRect = root.querySelector<HTMLElement>('.result-fullscreen-panel')?.getBoundingClientRect()
    return {
      rootWidth: rootRect.width,
      rootHeight: rootRect.height,
      panel: panelRect
        ? {
            x: panelRect.left - rootRect.left,
            y: panelRect.top - rootRect.top,
            width: panelRect.width,
            height: panelRect.height,
          }
        : null,
    }
  })

  return page.evaluate(
    // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    async ({ imageDataUrl, metrics }) => {
      // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const nextImage = new Image()
        // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        nextImage.onload = () => resolve(nextImage)
        // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        nextImage.onerror = () => reject(new Error('Unable to load fullscreen screenshot for pixel sampling'))
        nextImage.src = imageDataUrl
      })
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d') ?? canvas.getContext('2d', { willReadFrequently: true })
      if (!context) {
        return {
          sampledPixels: 0,
          nonBlankPixels: 0,
          uniqueColors: 0,
          luminanceSpread: 0,
          imageWidth: canvas.width,
          imageHeight: canvas.height,
          rootWidth: metrics.rootWidth,
          rootHeight: metrics.rootHeight,
          reason: 'missing-2d-context',
        }
      }
      context.drawImage(image, 0, 0)

      const colors = new Set<string>()
      const panelPadding = 24
      const scaleX = canvas.width / Math.max(1, metrics.rootWidth)
      const scaleY = canvas.height / Math.max(1, metrics.rootHeight)
      let sampledPixels = 0
      let nonBlankPixels = 0
      let minLuminance = 255
      let maxLuminance = 0

      for (let row = 0; row < 12; row += 1) {
        for (let column = 0; column < 18; column += 1) {
          const cssX = (column + 0.5) * metrics.rootWidth / 18
          const cssY = (row + 0.5) * metrics.rootHeight / 12
          const panel = metrics.panel
          const panelAreaRatio = panel
            ? panel.width * panel.height / Math.max(1, metrics.rootWidth * metrics.rootHeight)
            : 0
          if (
            panel &&
            panelAreaRatio < 0.72 &&
            cssX >= panel.x - panelPadding &&
            cssX <= panel.x + panel.width + panelPadding &&
            cssY >= panel.y - panelPadding &&
            cssY <= panel.y + panel.height + panelPadding
          ) {
            continue
          }

          const x = Math.max(0, Math.min(canvas.width - 1, Math.round(cssX * scaleX)))
          const y = Math.max(0, Math.min(canvas.height - 1, Math.round(cssY * scaleY)))
          const [red, green, blue, alpha] = context.getImageData(x, y, 1, 1).data
          const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue
          sampledPixels += 1
          if (alpha > 8 && luminance > 4) nonBlankPixels += 1
          minLuminance = Math.min(minLuminance, luminance)
          maxLuminance = Math.max(maxLuminance, luminance)
          colors.add(`${red >> 4}-${green >> 4}-${blue >> 4}`)
        }
      }

      return {
        sampledPixels,
        nonBlankPixels,
        uniqueColors: colors.size,
        luminanceSpread: maxLuminance - minLuminance,
        imageWidth: canvas.width,
        imageHeight: canvas.height,
        rootWidth: metrics.rootWidth,
        rootHeight: metrics.rootHeight,
        reason: 'ok',
      }
    },
    {
      imageDataUrl: `data:image/png;base64,${Buffer.from(screenshot).toString('base64')}`,
      metrics,
    },
  )
}

// 中文注释：是什么：readScreenshotMotionReport 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readScreenshotMotionReport 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readScreenshotMotionReport(page: Page, firstScreenshot: Buffer, secondScreenshot: Buffer) {
  return page.evaluate(
    // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    async ({ firstImageDataUrl, secondImageDataUrl }) => {
      // 中文注释：是什么：loadImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
        const nextImage = new Image()
        // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        nextImage.onload = () => resolve(nextImage)
        // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        nextImage.onerror = () => reject(new Error('Unable to load fullscreen motion screenshot'))
        nextImage.src = src
      })
      const [firstImage, secondImage] = await Promise.all([
        loadImage(firstImageDataUrl),
        loadImage(secondImageDataUrl),
      ])
      const width = Math.min(96, firstImage.naturalWidth, secondImage.naturalWidth)
      const height = Math.min(64, firstImage.naturalHeight, secondImage.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context || width <= 0 || height <= 0) {
        return { averageDelta: 0, changedPixels: 0, sampledPixels: 0, reason: 'missing-2d-context' }
      }
      context.drawImage(firstImage, 0, 0, width, height)
      const first = context.getImageData(0, 0, width, height).data
      context.clearRect(0, 0, width, height)
      context.drawImage(secondImage, 0, 0, width, height)
      const second = context.getImageData(0, 0, width, height).data
      let totalDelta = 0
      let changedPixels = 0
      for (let index = 0; index < first.length; index += 4) {
        const pixelDelta =
          Math.abs(first[index] - second[index]) +
          Math.abs(first[index + 1] - second[index + 1]) +
          Math.abs(first[index + 2] - second[index + 2])
        totalDelta += pixelDelta
        if (pixelDelta > 2) changedPixels += 1
      }
      return {
        averageDelta: totalDelta / Math.max(1, first.length / 4),
        changedPixels,
        sampledPixels: first.length / 4,
        reason: 'ok',
      }
    },
    {
      firstImageDataUrl: `data:image/png;base64,${Buffer.from(firstScreenshot).toString('base64')}`,
      secondImageDataUrl: `data:image/png;base64,${Buffer.from(secondScreenshot).toString('base64')}`,
    },
  )
}

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('fullscreen dynamic background renders nonblank WebGL canvas and material profile', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)

  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/has-image/)
  await expect(background).toHaveClass(/quality-/)
  await expect(page.locator('.result-fullscreen')).toHaveClass(/result-fullscreen/)

  // 中文注释：是什么：poll 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 poll 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await expect.poll(async () => background.evaluate((node) => node.classList.contains('webgl-ready')), {
    timeout: 8000,
  }).toBe(true)

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const canvasReport = await page.locator('.fullscreen-dynamic-background canvas').evaluate((canvasElement) => {
    const canvas = canvasElement as HTMLCanvasElement
    return { width: canvas.width, height: canvas.height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight }
  })
  const firstMotionScreenshot = await background.screenshot({ animations: 'allow' })
  await page.waitForTimeout(1800)
  const secondMotionScreenshot = await background.screenshot({ animations: 'allow' })
  const motionReport = await readScreenshotMotionReport(page, firstMotionScreenshot, secondMotionScreenshot)
  const fullscreenScreenshot = await page.locator('.result-fullscreen').screenshot({ animations: 'disabled' })
  const screenshotReport = await readCompositedBackgroundReport(page, fullscreenScreenshot)

  await testInfo.attach('fullscreen-background.png', {
    body: fullscreenScreenshot,
    contentType: 'image/png',
  })

  expect(canvasReport.width).toBeGreaterThan(300)
  expect(canvasReport.height).toBeGreaterThan(180)
  expect(canvasReport.clientWidth).toBeGreaterThan(300)
  expect(canvasReport.clientHeight).toBeGreaterThan(180)
  expect(motionReport.reason, JSON.stringify(motionReport)).toBe('ok')
  expect(motionReport.averageDelta, JSON.stringify(motionReport)).toBeGreaterThan(0.15)
  expect(motionReport.changedPixels, JSON.stringify(motionReport)).toBeGreaterThan(24)
  expect(screenshotReport.sampledPixels, JSON.stringify(screenshotReport)).toBeGreaterThan(80)
  expect(screenshotReport.nonBlankPixels, JSON.stringify(screenshotReport)).toBeGreaterThan(70)
  expect(screenshotReport.uniqueColors, JSON.stringify(screenshotReport)).toBeGreaterThan(6)
  expect(screenshotReport.luminanceSpread, JSON.stringify(screenshotReport)).toBeGreaterThan(12)

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const materialVars = await page.locator('.result-fullscreen').evaluate((node) => {
    const style = getComputedStyle(node as HTMLElement)
    return {
      blur: style.getPropertyValue('--fullscreen-material-blur').trim(),
      opacity: style.getPropertyValue('--fullscreen-material-opacity').trim(),
      outline: style.getPropertyValue('--fullscreen-material-outline-opacity').trim(),
      shadow: style.getPropertyValue('--fullscreen-material-shadow-opacity').trim(),
      contrast: style.getPropertyValue('--fullscreen-background-contrast').trim(),
      toneMap: style.getPropertyValue('--fullscreen-shader-tone-map').trim(),
    }
  })
  expect(materialVars.blur).toMatch(/px$/)
  expect(Number(materialVars.opacity)).toBeGreaterThanOrEqual(0.5)
  expect(Number(materialVars.outline)).toBeGreaterThan(0.1)
  expect(Number(materialVars.shadow)).toBeGreaterThan(0.2)
  expect(Number(materialVars.contrast)).toBeGreaterThan(1)
  expect(Number(materialVars.toneMap)).toBeGreaterThan(0)
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('fullscreen background stays framed on mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openFullscreenResult(page)

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const report = await page.locator('.result-fullscreen').evaluate((root) => {
    const viewportWidth = window.innerWidth
    const background = root.querySelector<HTMLElement>('.fullscreen-dynamic-background')
    const panel = root.querySelector<HTMLElement>('.result-fullscreen-panel')
    const canvas = root.querySelector<HTMLCanvasElement>('.fullscreen-dynamic-background canvas')
    const image = root.querySelector<HTMLImageElement>('.fullscreen-dynamic-background img')
    const backgroundRect = background?.getBoundingClientRect()
    const panelRect = panel?.getBoundingClientRect()
    const imageRect = image?.getBoundingClientRect()
    return {
      hasBackground: Boolean(background),
      hasPanel: Boolean(panel),
      renderState: background?.classList.contains('webgl-ready') ? 'webgl' : 'fallback',
      canvasWidth: canvas?.width ?? 0,
      canvasHeight: canvas?.height ?? 0,
      imageVisible: Boolean(imageRect && imageRect.width > 100 && imageRect.height > 100),
      backgroundCoversViewport: Boolean(
        backgroundRect &&
        backgroundRect.left <= 1 &&
        backgroundRect.top <= 1 &&
        backgroundRect.right >= viewportWidth - 1,
      ),
      panelOverflowsX: panelRect ? panelRect.right - viewportWidth : 0,
    }
  })

  expect(report.hasBackground).toBe(true)
  expect(report.hasPanel).toBe(true)
  if (report.renderState === 'webgl') {
    expect(report.canvasWidth).toBeGreaterThan(200)
    expect(report.canvasHeight).toBeGreaterThan(400)
  } else {
    expect(report.imageVisible).toBe(true)
  }
  expect(report.backgroundCoversViewport).toBe(true)
  expect(report.panelOverflowsX).toBeLessThanOrEqual(2)
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('fullscreen keeps the selected background until switch background is clicked', async ({ page }) => {
  let pickCount = 0
  await mockApp(page, {
    backgroundAssets: [backgroundAsset, alternateBackgroundAsset],
    pickAsset: alternateBackgroundAsset,
    // 中文注释：是什么：onPickBackground 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onPickBackground 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    onPickBackground: () => {
      pickCount += 1
    },
  })
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.goto('/')

  await openBackgroundWorkspace(page)
  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  await expect(page.locator('.background-library-backdrop')).toBeVisible()
  await page.getByRole('button', { name: '设为当前' }).first().click()
  await expect(page.locator('.background-workspace-page .module-page-summary')).toContainText(backgroundAsset.title)

  await page.locator('.module-nav-row').filter({ hasText: '生成' }).first().click()
  await generateAndOpenFullscreen(page)
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  expect(pickCount).toBe(0)

  const background = page.locator('.fullscreen-dynamic-background')
  await page.locator('.result-fullscreen').getByTitle('打开图片背景库').click()
  await expect(page.locator('.background-library-backdrop')).toBeVisible()
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/quality-static/)
  await page.locator('.background-library-backdrop').getByTitle('关闭').click()

  await page.locator('.result-fullscreen').getByTitle('随机切换背景').click()
  await expectFullscreenBackgroundSource(page, alternateBackgroundAsset)
  expect(pickCount).toBe(1)
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('background library keeps a dedicated scroll region and handles duplicate paste events once', async ({ page }) => {
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const backgroundAssets = Array.from({ length: 10 }, (_, index) => ({
    ...backgroundAsset,
    id: index + 1,
    title: `背景 ${index + 1}`,
    fileName: `background-${index + 1}.svg`,
    contentHash: `background-library-${index + 1}`,
  }))
  let uploadCount = 0
  await mockApp(page, {
    backgroundAssets,
    // 中文注释：是什么：onUploadBackground 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 onUploadBackground 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    onUploadBackground: () => {
      uploadCount += 1
    },
  })
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')

  await openBackgroundWorkspace(page)
  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  const dialog = page.locator('.background-library-backdrop')
  await expect(dialog).toBeVisible()

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const scrollReport = await dialog.locator('.background-library-grid').evaluate((grid) => {
    const element = grid as HTMLElement
    const before = element.scrollTop
    element.scrollTop = element.scrollHeight
    return {
      before,
      after: element.scrollTop,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      overflowY: getComputedStyle(element).overflowY,
    }
  })
  expect(scrollReport.overflowY).toBe('scroll')
  expect(scrollReport.scrollHeight).toBeGreaterThan(scrollReport.clientHeight)
  expect(scrollReport.after).toBeGreaterThan(scrollReport.before)

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await dialog.evaluate((root) => {
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
      // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      (value) => value.charCodeAt(0),
    )
    const file = new File([bytes], 'clipboard.png', { type: 'image/png', lastModified: 1 })
    for (let index = 0; index < 2; index += 1) {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(file)
      root.dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }))
    }
  })

  // 中文注释：是什么：poll 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 poll 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await expect.poll(() => uploadCount).toBe(1)
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('mobile background library and detail keep scrollable, contained layout', async ({ page }) => {
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const backgroundAssets = Array.from({ length: 12 }, (_, index) => ({
    ...backgroundAsset,
    id: index + 1,
    title: `移动端背景 ${index + 1}`,
    fileName: `mobile-background-${index + 1}.svg`,
    contentHash: `mobile-background-library-${index + 1}`,
  }))
  const firstAsset = backgroundAssets[0]
  if (!firstAsset) throw new Error('missing mobile background fixture')
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApp(page, { backgroundAssets })
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.goto('/')

  await expect(page.locator('.mobile-nav')).toBeVisible()
  await expect(page.locator('.background-workspace-page')).toBeVisible()
  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  const dialog = page.locator('.background-library-backdrop')
  await expect(dialog).toBeVisible()

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const libraryReport = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('.background-library-panel')
    const grid = document.querySelector<HTMLElement>('.background-library-grid')
    const nav = document.querySelector<HTMLElement>('.mobile-nav')
    const panelRect = panel?.getBoundingClientRect()
    const gridBefore = grid?.scrollTop ?? 0
    if (grid) grid.scrollTop = grid.scrollHeight
    return {
      pageOverflowsX: document.documentElement.scrollWidth - window.innerWidth,
      panelWithinViewport: Boolean(panelRect && panelRect.left >= 0 && panelRect.right <= window.innerWidth + 1 && panelRect.height <= window.innerHeight),
      gridScrollable: Boolean(grid && grid.scrollHeight > grid.clientHeight && grid.scrollTop > gridBefore),
      gridOverflowY: grid ? getComputedStyle(grid).overflowY : '',
      dialogAboveNav: Boolean(nav && panel && Number(getComputedStyle(panel.closest('.background-library-backdrop') ?? panel).zIndex) > Number(getComputedStyle(nav).zIndex)),
    }
  })
  expect(libraryReport.pageOverflowsX).toBeLessThanOrEqual(1)
  expect(libraryReport.panelWithinViewport).toBe(true)
  expect(libraryReport.gridScrollable).toBe(true)
  expect(['auto', 'scroll']).toContain(libraryReport.gridOverflowY)
  expect(libraryReport.dialogAboveNav).toBe(true)

  await dialog.getByRole('button', { name: `查看背景详情：${firstAsset.title}`, exact: true }).click()
  const detail = page.locator('.background-detail-overlay')
  await expect(detail).toBeVisible()
  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const detailReport = await detail.evaluate((root) => {
    const preview = root.querySelector<HTMLElement>('.background-detail-preview')
    const image = root.querySelector<HTMLImageElement>('.background-detail-preview img')
    const body = root.querySelector<HTMLElement>('.background-detail-body')
    const previewRect = preview?.getBoundingClientRect()
    const imageRect = image?.getBoundingClientRect()
    return {
      bodyScrollable: Boolean(body && body.scrollHeight >= body.clientHeight),
      imageContained: Boolean(
        previewRect &&
        imageRect &&
        imageRect.left >= previewRect.left - 1 &&
        imageRect.right <= previewRect.right + 1 &&
        imageRect.top >= previewRect.top - 1 &&
        imageRect.bottom <= previewRect.bottom + 1,
      ),
      imageVisible: Boolean(imageRect && imageRect.width > 80 && imageRect.height > 44),
    }
  })
  expect(detailReport.bodyScrollable).toBe(true)
  expect(detailReport.imageContained).toBe(true)
  expect(detailReport.imageVisible).toBe(true)
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('background thumbnails open detail without implicitly selecting the asset', async ({ page }) => {
  await mockApp(page, {
    backgroundAssets: [backgroundAsset, alternateBackgroundAsset],
  })
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.goto('/')

  await openBackgroundWorkspace(page)
  const summary = page.locator('.background-workspace-page .module-page-summary')
  await expect(summary).toContainText('未选择')
  await expect(page.locator('.background-workspace-strip')).toBeVisible()

  await page.getByRole('button', { name: `查看背景详情：${backgroundAsset.title}` }).first().click()
  const detail = page.locator('.background-detail-overlay')
  await expect(detail).toBeVisible()
  await expect(detail).toContainText(backgroundAsset.fileName)
  await expect(detail).toContainText('参与随机')
  await expect(summary).toContainText('未选择')

  await detail.getByRole('button', { name: '设为当前' }).click()
  await expect(detail.getByRole('button', { name: '当前使用中' })).toBeVisible()
  await expect(summary).toContainText(backgroundAsset.title)
  await detail.getByRole('button', { name: '完成' }).click()
  await expect(detail).toBeHidden()

  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  const libraryDialog = page.locator('.background-library-backdrop')
  await expect(libraryDialog).toBeVisible()
  await libraryDialog.getByRole('button', { name: `查看背景详情：${alternateBackgroundAsset.title}` }).click()
  await expect(detail).toBeVisible()
  await expect(detail).toContainText(alternateBackgroundAsset.fileName)
  await expect(libraryDialog).toBeVisible()
  await expect(summary).toContainText(backgroundAsset.title)
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('fullscreen background uses static fallback when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)

  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/quality-static/)
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/webgl-fallback/)
  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const fallback = await background.locator('.fallback-blur').evaluate((image) => {
    const rect = image.getBoundingClientRect()
    const style = getComputedStyle(image)
    return { width: rect.width, height: rect.height, display: style.display, opacity: Number(style.opacity) }
  })
  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const staticFields = await background.evaluate((node) => {
    const color = node.querySelector<HTMLElement>('.fullscreen-background-color')
    const flow = node.querySelector<HTMLElement>('.fullscreen-background-flow')
    const colorStyle = color ? getComputedStyle(color) : null
    const flowStyle = flow ? getComputedStyle(flow) : null
    return {
      colorOpacity: Number(colorStyle?.opacity ?? 0),
      flowOpacity: Number(flowStyle?.opacity ?? 0),
      flowAnimation: flowStyle?.animationName ?? '',
    }
  })
  expect(fallback.width).toBeGreaterThan(300)
  expect(fallback.height).toBeGreaterThan(180)
  expect(fallback.display).not.toBe('none')
  expect(fallback.opacity).toBeLessThanOrEqual(0.1)
  expect(staticFields.colorOpacity).toBeGreaterThan(0.2)
  expect(staticFields.flowOpacity).toBeGreaterThan(0.3)
  expect(staticFields.flowAnimation).toBe('none')
})
