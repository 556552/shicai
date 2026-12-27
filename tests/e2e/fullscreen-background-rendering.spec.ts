import { expect, test, type Page } from '@playwright/test'
import { openMaterialLibraryAction } from './material-library-actions'
import { revealFullscreenControls } from './fullscreen-controls'
import { mockFeedbackApp } from './feedback-fixture'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'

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

type BackgroundProbeSample = { at: number; time: number; transition: number; leftField: number[]; width: number; height: number; artworkCoverage: number; pixels?: number[] }
type BackgroundProbeSnapshot = {
  draws: BackgroundProbeSample[]
  contextCount: number
  liveResources: number
}
type BackgroundProbeWindow = Window & {
  backgroundRenderProbe: {
    read: () => BackgroundProbeSnapshot
    reset: () => void
    capturePixels: (enabled: boolean) => void
    visibility: (state: DocumentVisibilityState) => void
    lose: () => boolean
    restore: () => void
  }
}

// 仅在浏览器测试中观测原生 GL 调用，不为产品增加逐帧状态或调试界面。
async function installBackgroundRenderProbe(page: Page) {
  await page.addInitScript(() => {
    const samples: BackgroundProbeSample[] = []
    const contexts = new Set<WebGLRenderingContext | WebGL2RenderingContext>()
    const resources = new Set<unknown>()
    const uniformNames = new WeakMap<WebGLUniformLocation, string>()
    const times = new WeakMap<WebGLRenderingContext | WebGL2RenderingContext, number>()
    const transitions = new WeakMap<WebGLRenderingContext | WebGL2RenderingContext, number>()
    const leftFields = new WeakMap<WebGLRenderingContext | WebGL2RenderingContext, number[]>()
    const coverage = new WeakMap<WebGLRenderingContext | WebGL2RenderingContext, number>()
    let capturePixels = false
    let lossExtension: WEBGL_lose_context | null = null
    const isBackground = (gl: WebGLRenderingContext | WebGL2RenderingContext) =>
      gl.canvas instanceof HTMLCanvasElement && Boolean(gl.canvas.closest('.fullscreen-dynamic-background'))
    const prototypes = [WebGLRenderingContext.prototype]
    if (typeof WebGL2RenderingContext !== 'undefined') prototypes.push(WebGL2RenderingContext.prototype)
    for (const prototype of prototypes) {
      const methods = prototype as unknown as Record<string, (this: WebGLRenderingContext, ...args: unknown[]) => unknown>
      for (const kind of ['Buffer', 'Texture', 'Program', 'Shader']) {
        const create = methods[`create${kind}`]
        const remove = methods[`delete${kind}`]
        methods[`create${kind}`] = function (...args) {
          const resource = create.apply(this, args)
          if (resource && isBackground(this)) resources.add(resource)
          return resource
        }
        methods[`delete${kind}`] = function (...args) {
          resources.delete(args[0])
          return remove.apply(this, args)
        }
      }
      const getUniformLocation = methods.getUniformLocation
      methods.getUniformLocation = function (...args) {
        const location = getUniformLocation.apply(this, args) as WebGLUniformLocation | null
        if (location) uniformNames.set(location, String(args[1]))
        return location
      }
      const uniform1f = methods.uniform1f
      methods.uniform1f = function (...args) {
        if (uniformNames.get(args[0] as WebGLUniformLocation) === 'u_time') times.set(this, Number(args[1]))
        if (uniformNames.get(args[0] as WebGLUniformLocation) === 'u_transition') transitions.set(this, Number(args[1]))
        return uniform1f.apply(this, args)
      }
      const uniform3fv = methods.uniform3fv
      methods.uniform3fv = function (...args) {
        if (uniformNames.get(args[0] as WebGLUniformLocation) === 'u_left_field') leftFields.set(this, Array.from(args[1] as Iterable<number>))
        return uniform3fv.apply(this, args)
      }
      const uniform2f = methods.uniform2f
      methods.uniform2f = function (...args) {
        if (uniformNames.get(args[0] as WebGLUniformLocation) === 'u_artwork_mix') coverage.set(this, Number(args[2]))
        return uniform2f.apply(this, args)
      }
      const drawArrays = methods.drawArrays
      methods.drawArrays = function (...args) {
        const result = drawArrays.apply(this, args)
        if (isBackground(this)) {
          contexts.add(this)
          // 只在同色场静止用例开启同步读回，既有帧率检查不承担这项诊断成本。
          const pixels: number[] | undefined = capturePixels ? [] : undefined
          if (pixels) for (const [u, v] of [[0.2, 0.25], [0.5, 0.5], [0.8, 0.75]]) {
            const pixel = new Uint8Array(4)
            this.readPixels(Math.floor(u * this.drawingBufferWidth), Math.floor(v * this.drawingBufferHeight), 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel)
            pixels.push(...pixel.slice(0, 3))
          }
          samples.push({ at: performance.now(), time: times.get(this) ?? 0, transition: transitions.get(this) ?? 1, leftField: leftFields.get(this) ?? [], width: this.drawingBufferWidth, height: this.drawingBufferHeight, artworkCoverage: coverage.get(this) ?? 0, pixels })
          if (samples.length > 1800) samples.shift()
        }
        return result
      }
    }
    ;(window as BackgroundProbeWindow).backgroundRenderProbe = {
      read: () => ({ draws: samples.slice(), contextCount: contexts.size, liveResources: resources.size }),
      reset: () => { samples.length = 0 },
      capturePixels: (enabled) => { capturePixels = enabled },
      visibility: (state) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' })
        document.dispatchEvent(new Event('visibilitychange'))
      },
      lose: () => {
        lossExtension = [...contexts].at(-1)?.getExtension('WEBGL_lose_context') ?? null
        lossExtension?.loseContext()
        return Boolean(lossExtension)
      },
      restore: () => { lossExtension?.restoreContext() },
    }
  })
}

async function readBackgroundRenderProbe(page: Page) {
  return page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.read())
}

async function expectStaticBackgroundField(page: Page, hasArtwork = true) {
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveAttribute('data-background-state', 'static')
  if (!hasArtwork) {
    // 无图来源使用 CSS 渐变；静止时仍须可见，且不能创建 WebGL 或持续动画。
    await expect(background).toHaveAttribute('data-background-renderer', 'css-gradient')
    await expect(background.locator('canvas')).toHaveCount(0)
    const field = background.locator('.fullscreen-gradient-field')
    await expect(field).toBeVisible()
    await expect(field).toHaveCSS('background-image', /gradient\(/)
    await expect(field).toHaveCSS('animation-name', 'none')
    await expect(field).toHaveCSS('transform', 'none')
    const probe = await readBackgroundRenderProbe(page)
    expect(probe.contextCount).toBe(0)
    expect(probe.draws).toHaveLength(0)
    return
  }
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  if (hasArtwork) await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.at(-1)?.artworkCoverage).toBe(1)
  await expect.poll(() => background.locator('canvas').evaluate(node => Number(getComputedStyle(node).opacity))).toBe(1)
  await expect.poll(() => background.locator('.fullscreen-background-color').evaluate(node => Number(getComputedStyle(node).opacity))).toBe(0)
  const layers = await background.evaluate(node => {
    const style = (selector: string) => getComputedStyle(node.querySelector(selector)!)
    return { canvasDisplay: style('canvas').display, canvasOpacity: Number(style('canvas').opacity), canvasFilter: style('canvas').filter,
      imageOpacity: node.querySelector('img') ? Number(style('img').opacity) : 0,
      colorOpacity: Number(style('.fullscreen-background-color').opacity), scrimOpacity: Number(style('.fullscreen-background-scrim').opacity), vignetteOpacity: Number(style('.fullscreen-background-vignette').opacity),
      flowAnimation: style('.fullscreen-background-flow').animationName }
  })
  expect(layers.canvasDisplay).not.toBe('none')
  expect(layers.canvasOpacity).toBe(1)
  expect(layers.canvasFilter).toBe('none')
  expect(layers.imageOpacity).toBe(0)
  expect(layers.colorOpacity).toBe(0)
  expect(layers.scrimOpacity).toBe(0)
  expect(layers.vignetteOpacity).toBe(0)
  expect(layers.flowAnimation).toBe('none')
  // 初始化、源图就绪、ResizeObserver 都可分别绘一次；尺寸稳定后不得继续排帧。
  await page.waitForTimeout(200)
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.reset())
  await page.waitForTimeout(350)
  expect((await readBackgroundRenderProbe(page)).draws).toHaveLength(0)
}

function appData(backgroundAssets: BackgroundFixtureAsset[] = [backgroundAsset]) {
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

function randomSelectionResult(items: ReturnType<typeof appData>['items'], count: number) {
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
    values: selections.map((selection) => selection.value),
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
      seed: 'background-render',
      poolHash: 'fullscreen-background-pool',
      poolSnapshot: { sampleSize: 0, truncatedCount: 0, totalEffectiveWeight: items.length, items: [] },
      diagnostics,
    },
  }
}

async function mockApp(
  page: Page,
  options: {
    backgroundAssets?: BackgroundFixtureAsset[]
    pickAsset?: BackgroundFixtureAsset | null
    pickAssets?: Array<BackgroundFixtureAsset | null>
    onPickBackground?: () => void
    onGetBackground?: (id: number | undefined) => void
    onUploadBackground?: () => void
  } = {},
) {
  const backgroundAssets = options.backgroundAssets ?? [backgroundAsset]
  let pickIndex = 0
  const data = appData(backgroundAssets)
  // 背景页也会读取搜索/反馈/计时器状态，统一隔离应用壳请求，不能落入真实服务。
  await mockFeedbackApp(page.context(), { data })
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
  await page.route('**/api/save_app_settings', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_material_page', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false }),
    }),
  )
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  await page.route('**/api/generate_random_selection', (route) => {
    const payload = route.request().postDataJSON() as { rule?: { count?: number } }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(randomSelectionResult(data.items, payload.rule?.count ?? 12)),
    })
  })
  await page.route('**/api/load_random_stats', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  await page.route('**/api/pick_background_asset', (route) => {
    options.onPickBackground?.()
    const picked = options.pickAssets?.length
      ? options.pickAssets[Math.min(pickIndex++, options.pickAssets.length - 1)]
      : (options.pickAsset === undefined ? backgroundAsset : options.pickAsset)
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(picked) })
  })
  await page.route('**/api/get_background_asset', (route) => {
    const payload = route.request().postDataJSON() as { id?: number }
    options.onGetBackground?.(payload.id)
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(backgroundAssets.find((asset) => asset.id === payload.id) ?? null) })
  })
  await page.route('**/api/upload_background_asset', (route) => {
    options.onUploadBackground?.()
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...backgroundAsset, id: 99, title: '粘贴背景', fileName: 'pasted-background.png' }),
    })
  })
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
          enabledCount: backgroundAssets.filter((asset) => asset.enabled && asset.weight > 0).length,
          disabledCount: backgroundAssets.filter((asset) => !asset.enabled || asset.weight <= 0).length,
          totalWeight: backgroundAssets.reduce((sum, asset) => sum + asset.weight, 0),
        },
      }),
    }),
  )
}

async function generateAndOpenFullscreen(page: Page, waitForBackground = true) {
  await openGeneratorWorkspace(page)
  const generatorInspector = page.locator('.module-inspector-generator')
  await page.getByTestId('generation-count').fill('12')
  await generatorInspector.getByTestId('generation-advanced-toggle').click()
  await generatorInspector.getByTestId('generation-fixed-seed').fill('background-render')
  await generatorInspector.getByRole('button', { name: '关闭检查器', exact: true }).click()
  await page.getByTestId('generation-submit').click()
  await expect(page.locator('.media-result-card').first()).toBeVisible()
  await page.getByTitle('全屏预览').first().click()
  await expect(page.locator('.result-fullscreen')).toBeVisible()
  if (waitForBackground) await expect(page.locator('.fullscreen-dynamic-background')).toBeVisible()
}

async function openGeneratorWorkspace(page: Page) {
  await expect(page.locator('.ambient-workbench.app-ready')).toBeVisible({ timeout: 15_000 })
  const generatorPage = page.locator('.generator-page')
  const generatorActive = await page.locator('.ambient-workbench').evaluate((shell) => shell.classList.contains('workspace-module-generator'))
  if (!(await generatorPage.isVisible()) && !generatorActive) {
    const desktopEntry = page.locator('[data-workspace-module="generator"]')
    if (await desktopEntry.isVisible()) await desktopEntry.click()
    else await page.locator('.mobile-nav').getByRole('button', { name: '生成' }).click()
    await dismissGenerationNavigationScope(page)
  }
  if (!(await generatorPage.isVisible())) {
    const inspector = page.getByRole('button', { name: '打开检查器', exact: true })
    if (await inspector.isVisible()) await inspector.click()
    else {
      await page.getByRole('button', { name: '更多操作', exact: true }).click()
      await page.getByRole('dialog', { name: '更多操作', exact: true }).getByRole('button', { name: '检查器', exact: true }).click()
    }
  }
  await expect(generatorPage).toBeVisible()
}

async function openFullscreenResult(page: Page, options: Parameters<typeof mockApp>[1] = {}) {
  await mockApp(page, options)
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'generator')
  })
  await page.goto('/')
  await generateAndOpenFullscreen(page)
}

async function openBackgroundWorkspace(page: Page) {
  await expect(page.locator('.ambient-workbench.app-ready')).toBeVisible({ timeout: 15_000 })
  const backgroundPage = page.locator('.background-workspace-page')
  if (!(await backgroundPage.isVisible())) {
    // 中文注释：IA 减法后背景库住进设置「个性化」页签，双端都从素材库工具栏的「背景库」入口直达。
    const desktopMaterials = page.locator('[data-workspace-module="materials"]')
    if (await desktopMaterials.isVisible()) await desktopMaterials.click()
    else await page.locator('.mobile-nav').getByRole('button', { name: '素材' }).click()
    await openMaterialLibraryAction(page, '背景库')
  }
  await expect(backgroundPage).toBeVisible()
}

async function expectFullscreenBackgroundSource(page: Page, asset: BackgroundFixtureAsset) {
  await expect.poll(async () => page.locator('.fullscreen-dynamic-background .fallback-blur').evaluate((image) =>
    (image as HTMLImageElement).src,
  ), { timeout: 15_000 }).toBe(asset.thumbnailUrl || asset.url)
}

async function readCompositedBackgroundReport(page: Page, screenshot: Buffer) {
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
    async ({ imageDataUrl, metrics }) => {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const nextImage = new Image()
        nextImage.onload = () => resolve(nextImage)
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

async function readScreenshotMotionReport(page: Page, firstScreenshot: Buffer, secondScreenshot: Buffer) {
  return page.evaluate(
    async ({ firstImageDataUrl, secondImageDataUrl }) => {
      const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
        const nextImage = new Image()
        nextImage.onload = () => resolve(nextImage)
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

test('fullscreen results stay usable while the background module is loading', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  let releaseBackground!: () => void
  const backgroundReady = new Promise<void>((resolve) => { releaseBackground = resolve })
  let backgroundRequested = false
  // 同时覆盖开发模块与正式分包；阻塞真实网络请求，不替换实际对话框或背景组件。
  await page.route(/\/FullscreenDynamicBackground(?:-[\w-]+\.js|\.tsx)(?:\?|$)/, async (route) => {
    backgroundRequested = true
    await backgroundReady
    await route.continue()
  })
  try {
    await mockApp(page, { backgroundAssets: [], pickAsset: null })
    await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'generator'))
    await page.goto('/')
    await generateAndOpenFullscreen(page, false)
    await expect.poll(() => backgroundRequested).toBe(true)
    const fullscreen = page.getByRole('dialog', { name: '结果预览', exact: true })
    await expect(fullscreen.getByRole('toolbar', { name: '结果预览工具栏' })).toBeVisible()
    await expect(fullscreen.locator('.media-result-card').first()).toBeVisible()
    const fallback = fullscreen.locator('.fullscreen-background')
    await expect(fallback).toBeVisible()
    const gradient = await fallback.evaluate(element => getComputedStyle(element).backgroundImage)
    expect(gradient).toContain('gradient(')
    await expect(fullscreen).toHaveCSS('position', 'fixed')
    await expect(fullscreen.locator('.fullscreen-dynamic-background')).toHaveCount(0)
    const marker = fullscreen.getByRole('button', { name: '标记第 1 条结果', exact: true })
    await marker.click()
    await expect(fullscreen.getByRole('button', { name: '取消第 1 条结果标记', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await fullscreen.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
    await expect(fullscreen).toHaveCount(0)
    await page.getByTitle('全屏预览').first().click()
    await expect(fullscreen).toBeVisible()
    await expect(fullscreen.locator('.fullscreen-dynamic-background')).toHaveCount(0)
    releaseBackground()
    const background = fullscreen.locator('.fullscreen-dynamic-background')
    await expect(background).toBeVisible()
    await expect(background).toHaveAttribute('data-background-renderer', 'css-gradient')
    await expect(background).toHaveCSS('background-image', gradient)
    await expect(fullscreen.locator('.fullscreen-background')).toHaveCount(1)
  } finally { releaseBackground() }
})

test('fullscreen retains its static background and controls if the background module fails', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  let backgroundRequested = false
  await page.route(/\/FullscreenDynamicBackground(?:-[\w-]+\.js|\.tsx)(?:\?|$)/, async (route) => {
    backgroundRequested = true
    await route.abort('failed')
  })
  await mockApp(page, { backgroundAssets: [], pickAsset: null })
  await page.addInitScript(() => window.localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.goto('/')
  await generateAndOpenFullscreen(page, false)
  await expect.poll(() => backgroundRequested).toBe(true)
  const fullscreen = page.getByRole('dialog', { name: '结果预览', exact: true })
  await expect(fullscreen.getByRole('toolbar', { name: '结果预览工具栏' })).toBeVisible()
  await expect(fullscreen.locator('.media-result-card').first()).toBeVisible()
  const fallback = fullscreen.locator('.fullscreen-background')
  await expect(fallback).toBeVisible()
  expect(await fallback.evaluate(element => getComputedStyle(element).backgroundImage)).toContain('gradient(')
  await fullscreen.getByRole('button', { name: '标记第 1 条结果', exact: true }).click()
  await expect(fullscreen.getByRole('button', { name: '取消第 1 条结果标记', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await fullscreen.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(fullscreen).toHaveCount(0)
  await page.getByTitle('全屏预览').first().click()
  await expect(fullscreen).toBeVisible()
  await expect(fullscreen.locator('.fullscreen-background')).toBeVisible()
  expect(errors).toEqual([])
})

test('fullscreen dynamic background renders nonblank WebGL canvas and material profile', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices use the separately verified static background fallback')
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)

  const background = page.locator('.fullscreen-dynamic-background')
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  await expect(background).toHaveClass(/has-image/)
  await expect(background).toHaveClass(/quality-/)
  await expect(page.locator('.result-fullscreen')).toHaveClass(/result-fullscreen/)

  await expect.poll(async () => background.evaluate((node) => node.classList.contains('webgl-ready')), {
    timeout: 8000,
  }).toBe(true)

  const canvasReport = await page.locator('.fullscreen-dynamic-background canvas').evaluate((canvasElement) => {
    const canvas = canvasElement as HTMLCanvasElement
    return { width: canvas.width, height: canvas.height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight }
  })
  const firstMotionScreenshot = await background.screenshot({ animations: 'allow' })
  await page.waitForTimeout(1800)
  const secondMotionScreenshot = await background.screenshot({ animations: 'allow' })
  const motionReport = await readScreenshotMotionReport(page, firstMotionScreenshot, secondMotionScreenshot)
  const fullscreenScreenshot = await page.locator('.result-fullscreen').screenshot({
    animations: 'disabled',
    ...(process.env.BACKGROUND_VISUAL_DIR ? { path: `${process.env.BACKGROUND_VISUAL_DIR}/${testInfo.project.name}-color-fullscreen.png` } : {}),
  })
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

test('fullscreen background flows without an image and responds to the motion toggle', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static background fallback')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  // 空背景库必须返回 null，避免默认图片掩盖程序化色场的缺失。
  await openFullscreenResult(page, { backgroundAssets: [], pickAsset: null })

  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/fallback/)
  await expect(background.locator('img')).toHaveCount(0)
  await expect(background).toHaveAttribute('data-background-renderer', 'css-gradient')
  await expect(background).toHaveAttribute('data-background-state', 'running')
  await expect(background.locator('canvas')).toHaveCount(0)
  const field = background.locator('.fullscreen-gradient-field')
  await expect(field).toHaveCSS('animation-name', 'fullscreen-gradient-drift')
  // 截图包含前景；先等短暂通知退场，避免把通知消失误判为背景运动。
  await expect(page.locator('.system-status-notice')).toBeHidden()
  // ease-in-out 的端点接近静止；固定中段相位后观察真实播放，避免冷加载速度左右取样。
  const timing = await field.evaluate((node) => {
    const animation = node.getAnimations()[0]
    const duration = Number(animation?.effect?.getTiming().duration)
    if (!animation || !Number.isFinite(duration) || duration <= 0) throw Error('Gradient animation is unavailable')
    animation.currentTime = duration / 2
    return { durationMs: duration, easing: getComputedStyle(node).animationTimingFunction, playState: animation.playState, keyframes: (animation.effect as KeyframeEffect).getKeyframes() }
  })
  expect(timing.playState).toBe('running')
  const sampleAnimation = () => field.evaluate((node) => ({ timeMs: Number(node.getAnimations()[0]?.currentTime), transform: getComputedStyle(node).transform }))
  const firstSample = await sampleAnimation()
  // 启动响应仍限 1800ms；柔和 CSS 渐变按真实周期采样，避免沿用 WebGL 的像素观测窗口。
  await expect.poll(async () => (await sampleAnimation()).transform, { timeout: 1800 }).not.toBe(firstSample.transform)
  const responseSample = await sampleAnimation()
  const firstFrame = await background.screenshot({ animations: 'allow' })
  const observationMs = timing.durationMs / 4
  await page.waitForTimeout(observationMs)
  const secondFrame = await background.screenshot({ animations: 'allow' })
  const secondSample = await sampleAnimation()
  const motionReport = await readScreenshotMotionReport(page, firstFrame, secondFrame)
  await testInfo.attach('gradient-motion-report.json', { body: JSON.stringify({ timing, firstSample, responseSample, observationMs, secondSample, motionReport }), contentType: 'application/json' })
  await testInfo.attach('gradient-first-frame.png', { body: firstFrame, contentType: 'image/png' })
  await testInfo.attach('gradient-second-frame.png', { body: secondFrame, contentType: 'image/png' })
  expect(motionReport.reason, JSON.stringify(motionReport)).toBe('ok')
  expect(motionReport.averageDelta, JSON.stringify(motionReport)).toBeGreaterThan(0.15)
  expect(motionReport.changedPixels, JSON.stringify(motionReport)).toBeGreaterThan(24)

  const fullscreen = page.locator('.result-fullscreen')
  await revealFullscreenControls(page)
  await fullscreen.getByTitle('更多结果操作').click()
  const motionToggle = fullscreen.getByRole('button', { name: '动态背景', exact: true })
  await expect(motionToggle).toHaveAttribute('aria-pressed', 'true')
  await motionToggle.click()
  await expect(motionToggle).toHaveAttribute('aria-pressed', 'false')
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/quality-static/)
  await expectStaticBackgroundField(page, false)
  await motionToggle.click()
  await expect(motionToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(background).toHaveClass(/motion-dynamic/)
  await expect(background).toHaveAttribute('data-background-state', 'running')
  await expect(background.locator('.fullscreen-gradient-field')).toHaveCSS('animation-name', 'fullscreen-gradient-drift')
  expect((await readBackgroundRenderProbe(page)).contextCount).toBe(0)
})

test('background engine bounds a 5K drawing buffer and caps rendering at 30 frames', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static background fallback')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 5120, height: 2880 })
  await openFullscreenResult(page)
  await expect(page.locator('.fullscreen-dynamic-background')).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await page.waitForTimeout(700)
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.reset())
  await page.waitForTimeout(1400)
  const report = await readBackgroundRenderProbe(page)
  await testInfo.attach('background-5k-render-sample.json', { body: JSON.stringify(report), contentType: 'application/json' })
  expect(report.draws.length).toBeGreaterThan(0)
  expect(report.draws.length).toBeLessThanOrEqual(45)
  for (const sample of report.draws) {
    expect(sample.width * sample.height).toBeLessThanOrEqual(1280 * 720)
    expect(sample.width).toBeLessThanOrEqual(1280)
    expect(sample.height).toBeLessThanOrEqual(720)
  }
})

test('background engine freezes hidden time and reuses its context when switching images', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static background fallback')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page, { backgroundAssets: [backgroundAsset, alternateBackgroundAsset], pickAssets: [backgroundAsset, alternateBackgroundAsset] })
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await page.waitForTimeout(350)
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.visibility('hidden'))
  const paused = await readBackgroundRenderProbe(page)
  await page.waitForTimeout(1400)
  expect((await readBackgroundRenderProbe(page)).draws.length).toBe(paused.draws.length)
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.visibility('visible'))
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.length).toBeGreaterThan(paused.draws.length)
  const resumed = await readBackgroundRenderProbe(page)
  const lastVisibleTime = paused.draws.at(-1)?.time ?? 0
  const firstResumedTime = resumed.draws[paused.draws.length]?.time ?? 0
  expect(firstResumedTime - lastVisibleTime).toBeGreaterThanOrEqual(0)
  expect(firstResumedTime - lastVisibleTime).toBeLessThan(0.2)

  const contextCount = resumed.contextCount
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.reset())
  const fullscreen = page.locator('.result-fullscreen')
  await revealFullscreenControls(page)
  await fullscreen.getByTitle('更多结果操作').click()
  await fullscreen.getByRole('button', { name: /换背景|更换背景/ }).click()
  await expectFullscreenBackgroundSource(page, alternateBackgroundAsset)
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.filter((sample) => sample.transition > 0 && sample.transition < 1).length).toBeGreaterThan(2)
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.at(-1)?.transition, { timeout: 8000 }).toBe(1)
  await expect(background).toHaveClass(/webgl-ready/)
  const switched = await readBackgroundRenderProbe(page)
  expect(switched.contextCount).toBe(contextCount)
  const intermediate = switched.draws.filter((sample) => sample.transition > 0 && sample.transition < 1)
  expect(new Set(intermediate.map((sample) => sample.leftField.map((value) => value.toFixed(4)).join(','))).size).toBeGreaterThan(2)
})

test('background motion toggle preserves its canvas, phase and displayed field while static', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'this case starts with desktop motion enabled')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await expect.poll(async () => {
    const frame = (await readBackgroundRenderProbe(page)).draws.at(-1)
    return Boolean(frame?.transition === 1 && frame.artworkCoverage === 1)
  }, { timeout: 8000 }).toBe(true)
  const canvas = await background.locator('canvas').elementHandle()
  const fullscreen = page.locator('.result-fullscreen')
  await revealFullscreenControls(page)
  await fullscreen.getByTitle('更多结果操作').click()
  const toggle = fullscreen.getByRole('button', { name: '动态背景', exact: true })
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.capturePixels(true))
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.at(-1)?.pixels?.length).toBe(9)
  // 同一任务里记录最后已显示帧并触发开关，避免 Playwright 输入前等待新增动画帧。
  const before = await toggle.evaluate(button => {
    const result = (window as BackgroundProbeWindow).backgroundRenderProbe.read()
    ;(button as HTMLButtonElement).click()
    return result
  })
  await expect(background).toHaveAttribute('data-background-state', 'static')
  await expect(background).toHaveClass(/webgl-ready/)
  const stopped = await readBackgroundRenderProbe(page)
  const lastDynamic = before.draws.at(-1)!, lastStatic = stopped.draws.at(-1)!
  expect(stopped.contextCount).toBe(before.contextCount)
  expect(await background.locator('canvas').evaluate((node, previous) => node === previous, canvas)).toBe(true)
  expect(lastStatic.time).toBe(lastDynamic.time)
  expect(lastStatic.transition).toBe(1)
  expect(lastStatic.pixels).toHaveLength(9)
  lastStatic.pixels!.forEach((value, channel) => expect(Math.abs(value - lastDynamic.pixels![channel])).toBeLessThanOrEqual(2))
  expect(stopped.liveResources).toBe(before.liveResources)
  await expectStaticBackgroundField(page)
  await toggle.evaluate(button => (button as HTMLButtonElement).click())
  await expect(background).toHaveAttribute('data-background-state', 'running')
  const resumed = await readBackgroundRenderProbe(page)
  expect(resumed.contextCount).toBe(before.contextCount)
  expect(await background.locator('canvas').evaluate((node, previous) => node === previous, canvas)).toBe(true)
  expect(resumed.draws[0].time - lastStatic.time).toBeGreaterThanOrEqual(0)
  expect(resumed.draws[0].time - lastStatic.time).toBeLessThan(0.05)
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.capturePixels(false))
  await page.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).liveResources).toBe(0)
  const closed = await readBackgroundRenderProbe(page)
  await page.waitForTimeout(250)
  expect((await readBackgroundRenderProbe(page)).draws.length).toBe(closed.draws.length)
  await testInfo.attach('background-static-renderer-continuity.json', { body: JSON.stringify({ before, stopped, resumed, closed }), contentType: 'application/json' })
})

test('background engine rebuilds after WebGL context restoration', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static background fallback')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  const supported = await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.lose())
  test.skip(!supported, 'browser does not expose WEBGL_lose_context')
  await expect(background).toHaveClass(/webgl-fallback/)
  const lost = await readBackgroundRenderProbe(page)
  await page.waitForTimeout(250)
  expect((await readBackgroundRenderProbe(page)).draws.length).toBe(lost.draws.length)
  await page.evaluate(() => (window as BackgroundProbeWindow).backgroundRenderProbe.restore())
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.length).toBeGreaterThan(lost.draws.length)
})

test('forced colors hide the background and suspend its renderer until the surface is visible again', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'this case starts with desktop motion enabled')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  const before = await readBackgroundRenderProbe(page)
  await page.emulateMedia({ forcedColors: 'active' })
  test.skip(!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)), 'browser cannot emulate forced colors')
  await expect(background).toBeHidden()
  await page.waitForTimeout(250)
  const hidden = await readBackgroundRenderProbe(page)
  await page.waitForTimeout(350)
  expect((await readBackgroundRenderProbe(page)).draws.length).toBe(hidden.draws.length)
  await page.emulateMedia({ forcedColors: 'none' })
  await expect(background).toBeVisible()
  await expect(background).toHaveClass(/webgl-ready/)
  await expect.poll(async () => (await readBackgroundRenderProbe(page)).draws.length).toBeGreaterThan(hidden.draws.length)
  const visible = await readBackgroundRenderProbe(page)
  expect(visible.contextCount).toBe(before.contextCount)
  expect(visible.draws[hidden.draws.length].time - hidden.draws.at(-1)!.time).toBeLessThan(0.1)
})

test('background engine releases GL resources and stops drawing after repeated close', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static background fallback')
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)
  for (let cycle = 0; cycle < 3; cycle += 1) {
    await expect(page.locator('.fullscreen-dynamic-background')).toHaveClass(/webgl-ready/, { timeout: 8000 })
    await page.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
    await expect(page.locator('.result-fullscreen')).toBeHidden()
    await expect.poll(async () => (await readBackgroundRenderProbe(page)).liveResources).toBe(0)
    const closed = await readBackgroundRenderProbe(page)
    await page.waitForTimeout(200)
    expect((await readBackgroundRenderProbe(page)).draws.length).toBe(closed.draws.length)
    if (cycle < 2) await page.getByTitle('全屏预览').first().click()
  }
})

test('background engine keeps a grayscale image neutral through palette analysis', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static background fallback')
  const neutralSvg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="gray"><stop stop-color="#282828"/><stop offset=".45" stop-color="#c4c4c4"/><stop offset="1" stop-color="#555555"/></linearGradient></defs><rect width="640" height="360" fill="url(#gray)"/></svg>')}`
  const neutralAsset = { ...backgroundAsset, contentHash: 'neutral-image-engine-e2e', url: neutralSvg, thumbnailUrl: neutralSvg }
  await page.setViewportSize({ width: 1280, height: 800 })
  // 保留彩色元数据以确认真正分析了所选图像，而非沿用默认的蓝/暖色种子。
  await openFullscreenResult(page, { backgroundAssets: [neutralAsset], pickAsset: neutralAsset })
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await page.waitForTimeout(1800)
  const screenshot = await background.screenshot({
    animations: 'allow',
    ...(process.env.BACKGROUND_VISUAL_DIR ? { path: `${process.env.BACKGROUND_VISUAL_DIR}/${testInfo.project.name}-neutral-background.png` } : {}),
  })
  const tone = await page.evaluate(async (source) => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 20
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('missing image sampler')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    let chroma = 0
    let brightness = 0
    for (let index = 0; index < data.length; index += 4) {
      chroma += Math.max(data[index], data[index + 1], data[index + 2]) - Math.min(data[index], data[index + 1], data[index + 2])
      brightness += (data[index] + data[index + 1] + data[index + 2]) / 3
    }
    return { meanChroma: chroma / (data.length / 4), meanBrightness: brightness / (data.length / 4) }
  }, `data:image/png;base64,${screenshot.toString('base64')}`)
  await testInfo.attach('neutral-background.png', { body: screenshot, contentType: 'image/png' })
  await testInfo.attach('neutral-background-tone.json', { body: JSON.stringify(tone), contentType: 'application/json' })
  expect(tone.meanBrightness).toBeGreaterThan(10)
  expect(tone.meanChroma).toBeLessThan(6)
})

test('background engine preserves solid artwork tone and chroma through real image analysis', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static fallback')
  type ToneSample = { transition: number; coverage: number; started: boolean; rgb: number[]; brightness: number; chroma: number; lab: number[] }
  type ToneWindow = Window & { backgroundToneProbe: { read: () => ToneSample; reset: () => void } }
  await page.addInitScript(() => {
    const states = new WeakMap<HTMLCanvasElement, { transition: number; coverage: number; started: boolean }>()
    const state = (canvas: HTMLCanvasElement) => {
      if (!states.has(canvas)) states.set(canvas, { transition: 0, coverage: 0, started: false })
      return states.get(canvas)!
    }
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type: string, options?: object) {
      return getContext.call(this, type, type === 'webgl' ? { ...options, preserveDrawingBuffer: true } : options)
    } as typeof getContext
    const names = new WeakMap<WebGLUniformLocation, string>()
    const getUniform = WebGLRenderingContext.prototype.getUniformLocation
    WebGLRenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = getUniform.call(this, program, name)
      if (location) names.set(location, name)
      return location
    }
    const scalar = WebGLRenderingContext.prototype.uniform1f
    WebGLRenderingContext.prototype.uniform1f = function (location, value) {
      const name = location ? names.get(location) : ''
      if (name === 'u_transition') state(this.canvas as HTMLCanvasElement).transition = value
      return scalar.call(this, location, name === 'u_time' ? 0 : value)
    }
    const pair = WebGLRenderingContext.prototype.uniform2f
    WebGLRenderingContext.prototype.uniform2f = function (location, first, second) {
      if (location && names.get(location) === 'u_artwork_mix') state(this.canvas as HTMLCanvasElement).coverage = second
      // 顶点运动已从 u_time 拆为小角度，固定同一初始相位后再比较来源颜色。
      return pair.call(this, location, location && names.get(location) === 'u_motion_phase' ? Math.PI / 4 : first, location && names.get(location) === 'u_motion_phase' ? 1.3 : second)
    }
    const draw = WebGLRenderingContext.prototype.drawArrays
    WebGLRenderingContext.prototype.drawArrays = function (...args) {
      const result = draw.apply(this, args)
      const current = state(this.canvas as HTMLCanvasElement)
      if (current.coverage === 1 && current.transition < 1) current.started = true
      return result
    }
    // 只冻结着色器相位；必须等真实 CPU 切图完成再取样，避免读到前一张图。
    ;(window as ToneWindow).backgroundToneProbe = {
      reset: () => { const canvas = document.querySelector<HTMLCanvasElement>('.fullscreen-dynamic-background canvas'); if (canvas) state(canvas).started = false },
      read: () => {
        const canvas = document.querySelector<HTMLCanvasElement>('.fullscreen-dynamic-background canvas')!
        const gl = canvas.getContext('webgl')!
        const pixel = new Uint8Array(4)
        const rgb = [0, 0, 0]
        for (let row = 0; row < 5; row++) for (let column = 0; column < 5; column++) {
          gl.readPixels(Math.floor(canvas.width * (0.3 + column * 0.1)), Math.floor(canvas.height * (0.3 + row * 0.1)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          for (let channel = 0; channel < 3; channel++) rgb[channel] += pixel[channel] / 25
        }
        let linear = rgb.map((channel) => { const value = channel / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 })
        if ((gl as WebGLRenderingContext & { drawingBufferColorSpace?: string }).drawingBufferColorSpace === 'display-p3') {
          const [r, g, b] = linear
          linear = [1.2249401763 * r - 0.2249401763 * g, -0.0420569547 * r + 1.0420569547 * g, -0.0196375546 * r - 0.0786360456 * g + 1.0982736001 * b]
        }
        const [r, g, b] = linear
        const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
        const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
        const n = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
        const lab = [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * n, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * n, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * n]
        return { ...state(canvas), rgb, lab, brightness: rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722, chroma: Math.max(...rgb) - Math.min(...rgb) }
      },
    }
  })
  const colors = ['#404040', '#e0e0e0', '#b75a66', '#406ab0']
  const assets = colors.map((color, index) => {
    const url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="${color}" d="M0 0h128v128H0z"/></svg>`)}`
    return { ...backgroundAsset, id: 70 + index, title: `色调测试 ${color}`, contentHash: `solid-tone-${color.slice(1)}`, url, thumbnailUrl: url, palette: { primary: color, secondary: color, accent: color, primarySoft: color, secondarySoft: color, accentSoft: color, surface: 'rgb(22 24 30 / 0.72)', ink: 'rgb(245 245 247)' } }
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page, { backgroundAssets: assets, pickAssets: assets })
  const background = page.locator('.fullscreen-dynamic-background')
  const samples: Array<ToneSample & { color: string }> = []
  for (let index = 0; index < assets.length; index++) {
    if (index > 0) {
      await page.evaluate(() => (window as ToneWindow).backgroundToneProbe.reset())
      const fullscreen = page.locator('.result-fullscreen')
      const changeBackground = fullscreen.getByRole('button', { name: /从随机池更换背景/ })
      await revealFullscreenControls(page)
      if (!(await changeBackground.isVisible())) await fullscreen.getByTitle('更多结果操作').click()
      await changeBackground.click()
    }
    await expectFullscreenBackgroundSource(page, assets[index])
    await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
    await page.waitForTimeout(1800)
    await expect.poll(() => page.evaluate(() => {
      const sample = (window as ToneWindow).backgroundToneProbe.read()
      return sample.started && sample.transition === 1 && sample.coverage === 1
    }), { timeout: 8000 }).toBe(true)
    const sample = await page.evaluate(() => (window as ToneWindow).backgroundToneProbe.read())
    samples.push({ color: colors[index], ...sample })
  }
  await testInfo.attach('solid-artwork-tone.json', { body: JSON.stringify(samples), contentType: 'application/json' })
  expect(samples[0].chroma).toBeLessThan(3)
  expect(samples[1].chroma).toBeLessThan(3)
  expect(samples[1].brightness - samples[0].brightness).toBeGreaterThan(30)
  // 暗图保留深色基调、亮图压低高光；宽范围合同同时覆盖 Chromium 和 WebKit。
  expect.soft(samples[0].brightness, '暗色素材不应被抬成浅灰').toBeLessThan(54)
  expect.soft(samples[1].brightness, '亮色素材应压低背景高光').toBeLessThan(180)
  // 在统一感知空间检查颜色浓度，避免 P3 原始通道差值与 sRGB 不可比。
  for (const sample of samples.slice(2)) {
    expect(Math.hypot(sample.lab[1], sample.lab[2])).toBeGreaterThan(0.065)
    expect(Math.hypot(sample.lab[1], sample.lab[2])).toBeLessThan(0.16)
  }
  const hue = (sample: ToneSample) => Math.atan2(sample.lab[2], sample.lab[1]) * 180 / Math.PI
  expect(hue(samples[2])).toBeGreaterThan(5)
  expect(hue(samples[2])).toBeLessThan(30)
  expect(hue(samples[3])).toBeGreaterThan(-110)
  expect(hue(samples[3])).toBeLessThan(-80)
  for (const sample of samples) {
    expect(sample.brightness).toBeGreaterThan(0)
    expect(sample.brightness).toBeLessThan(255)
  }
  expect(samples[2].rgb[0]).toBeGreaterThan(samples[2].rgb[2])
  expect(samples[2].rgb[2]).toBeGreaterThan(samples[2].rgb[1])
  expect(samples[3].rgb[2]).toBeGreaterThan(samples[3].rgb[1])
  expect(samples[3].rgb[1]).toBeGreaterThan(samples[3].rgb[0])
})

test('artwork field preserves vertical source colors instead of collapsing them into a shared palette', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'touch devices retain the static fallback')
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type: string, options?: object) {
      return getContext.call(this, type, type === 'webgl' ? { ...options, preserveDrawingBuffer: true } : options)
    } as typeof getContext
    const locations = new WeakSet<WebGLUniformLocation>()
    const motionLocations = new WeakSet<WebGLUniformLocation>()
    const getUniform = WebGLRenderingContext.prototype.getUniformLocation
    WebGLRenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = getUniform.call(this, program, name)
      if (location && name === 'u_time') locations.add(location)
      if (location && name === 'u_motion_phase') motionLocations.add(location)
      return location
    }
    const uniform = WebGLRenderingContext.prototype.uniform1f
    WebGLRenderingContext.prototype.uniform1f = function (location, value) {
      return uniform.call(this, location, location && locations.has(location) ? 0 : value)
    }
    const pair = WebGLRenderingContext.prototype.uniform2f
    WebGLRenderingContext.prototype.uniform2f = function (location, first, second) {
      return pair.call(this, location, location && motionLocations.has(location) ? Math.PI / 4 : first, location && motionLocations.has(location) ? 1.3 : second)
    }
  })
  const band = (top: string, bottom: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="${top}" d="M0 0h128v64H0z"/><path fill="${bottom}" d="M0 64h128v64H0z"/></svg>`)}`
  const first = { ...backgroundAsset, url: band('#d15a32', '#315bb0'), thumbnailUrl: '', contentHash: 'vertical-warm-cool' }
  const second = { ...alternateBackgroundAsset, palette: first.palette, url: band('#315bb0', '#d15a32'), thumbnailUrl: '', contentHash: 'vertical-cool-warm' }
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page, { backgroundAssets: [first, second], pickAssets: [first, second] })
  const background = page.locator('.fullscreen-dynamic-background')
  const spatialDifference = () => background.locator('canvas').evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const gl = canvas.getContext('webgl')!
    const pixel = new Uint8Array(4)
    const sample = (y: number) => {
      gl.readPixels(Math.floor(canvas.width / 2), Math.floor(canvas.height * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return pixel[0] - pixel[2]
    }
    return sample(0.85) - sample(0.15)
  })
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await expect.poll(spatialDifference).toBeGreaterThan(15)
  const fullscreen = page.locator('.result-fullscreen')
  await revealFullscreenControls(page)
  await fullscreen.getByTitle('更多结果操作').click()
  await fullscreen.getByRole('button', { name: /从随机池更换背景/ }).click()
  await expectFullscreenBackgroundSource(page, second)
  await expect.poll(spatialDifference, { timeout: 8000 }).toBeLessThan(-15)
})

test('fullscreen background without an image retains its static field with reduced motion', async ({ page }) => {
  await installBackgroundRenderProbe(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page, { backgroundAssets: [], pickAsset: null })

  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background.locator('img')).toHaveCount(0)
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/quality-static/)
  await expectStaticBackgroundField(page, false)
})

test('background engine keeps an asset configured as still static', async ({ page }) => {
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  const stillAsset = { ...backgroundAsset, motionPreset: 'still' }
  await openFullscreenResult(page, { backgroundAssets: [stillAsset], pickAsset: stillAsset })
  const background = page.locator('.fullscreen-dynamic-background')
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/quality-static/)
  await expect(background).toHaveAttribute('data-background-state', 'static')
  await expectStaticBackgroundField(page)
})

test('fullscreen background initializes the selected field when motion is disabled before opening', async ({ page }) => {
  await installBackgroundRenderProbe(page)
  await page.addInitScript(() => window.localStorage.setItem('random-token-studio-fullscreen-background-motion', 'false'))
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)
  const background = page.locator('.fullscreen-dynamic-background')
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/quality-static/)
  await expectStaticBackgroundField(page)
  expect((await readBackgroundRenderProbe(page)).contextCount).toBe(1)
})

test('fullscreen background stays framed on mobile viewport', async ({ page }) => {
  await installBackgroundRenderProbe(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await openFullscreenResult(page)
  await expectFullscreenBackgroundSource(page, backgroundAsset)

  const report = await page.locator('.result-fullscreen').evaluate((root) => {
    const viewportWidth = window.innerWidth
    const rootRect = root.getBoundingClientRect()
    const background = root.querySelector<HTMLElement>('.fullscreen-dynamic-background')
    const panel = root.querySelector<HTMLElement>('.result-fullscreen-panel')
    const image = root.querySelector<HTMLImageElement>('.fullscreen-dynamic-background img')
    const backgroundRect = background?.getBoundingClientRect()
    const panelRect = panel?.getBoundingClientRect()
    const imageRect = image?.getBoundingClientRect()
    return {
      hasBackground: Boolean(background),
      hasPanel: Boolean(panel),
      renderState: background?.classList.contains('webgl-ready') ? 'webgl' : 'fallback',
      imageVisible: Boolean(imageRect && imageRect.width > 100 && imageRect.height > 100),
      backgroundCoversPreview: Boolean(
        backgroundRect &&
        backgroundRect.left <= 1 &&
        backgroundRect.top <= rootRect.top + 1 &&
        backgroundRect.bottom >= rootRect.bottom - 1 &&
        backgroundRect.right >= viewportWidth - 1,
      ),
      panelOverflowsX: panelRect ? panelRect.right - viewportWidth : 0,
    }
  })

  expect(report.hasBackground).toBe(true)
  expect(report.hasPanel).toBe(true)
  await expectStaticBackgroundField(page)
  expect(report.imageVisible).toBe(true)
  await expect(page.locator('.fullscreen-dynamic-background')).toHaveClass(/quality-static/)
  expect(report.backgroundCoversPreview).toBe(true)
  expect(report.panelOverflowsX).toBeLessThanOrEqual(2)
})

test('fullscreen keeps the selected background until switch background is clicked', async ({ page }, testInfo) => {
  let pickCount = 0
  const restoredIds: Array<number | undefined> = []
  await mockApp(page, {
    backgroundAssets: [backgroundAsset, alternateBackgroundAsset],
    pickAsset: alternateBackgroundAsset,
    onPickBackground: () => {
      pickCount += 1
    },
    onGetBackground: (id) => { restoredIds.push(id) },
  })
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.goto('/')

  await openBackgroundWorkspace(page)
  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  await expect(page.locator('.background-library-backdrop')).toBeVisible()
  await page.locator('.background-library-card').first().getByRole('button', { name: '更多背景操作', exact: true }).click()
  await page.getByRole('menuitem', { name: '设为当前', exact: true }).click()
  await expect(page.locator('.background-workspace-page .module-page-summary')).toContainText(backgroundAsset.title)

  // 中文注释：背景库面板住进设置对话框后，需先收起设置才能回到工作区导航。
  await page.keyboard.press('Escape')
  await expect(page.locator('.system-settings-overlay')).toBeHidden()

  // 固定选图需在刷新后经按 ID 授权的接口恢复，不能只依赖本次页面内存。
  const preference = await page.evaluate(() => JSON.parse(window.localStorage.getItem('random-token-studio-background-selection-v1') ?? 'null') as {
    scope: string
    selection: { id: number; contentHash: string }
  } | null)
  expect(preference?.selection).toEqual({ id: backgroundAsset.id, contentHash: backgroundAsset.contentHash })
  expect(preference).not.toHaveProperty('url')
  await page.reload()
  await page.keyboard.press('Escape')

  if (testInfo.project.use.isMobile) {
    await page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }).click()
  } else {
    await page.locator('[data-workspace-module="generator"]').click()
  }
  await dismissGenerationNavigationScope(page)
  await generateAndOpenFullscreen(page)
  await expect.poll(() => restoredIds.includes(backgroundAsset.id)).toBe(true)
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  expect(pickCount).toBe(0)

  await page.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(page.locator('.result-fullscreen')).toBeHidden()
  // 沿用已经设好的生成参数，直接生成新结果，避免重复开合检查器干扰关闭动画。
  await page.getByTestId('generation-submit').click()
  await expect(page.locator('.media-result-card').first()).toBeVisible()
  await page.getByTitle('全屏预览').first().click()
  await expect(page.locator('.result-fullscreen')).toBeVisible()
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  expect(pickCount).toBe(0)

  const background = page.locator('.fullscreen-dynamic-background')
  const fullscreen = page.locator('.result-fullscreen')
  await revealFullscreenControls(page)
  await fullscreen.getByTitle('更多结果操作').click()
  await fullscreen.getByRole('button', { name: '背景库', exact: true }).click()
  await expect(page.locator('.background-library-backdrop')).toBeVisible()
  await expect(background).toHaveClass(/motion-still/)
  await expect(background).toHaveClass(/quality-static/)
  await page.locator('.background-library-backdrop').getByTitle('关闭').click()

  await revealFullscreenControls(page)
  await fullscreen.getByTitle('更多结果操作').click()
  await fullscreen.getByRole('button', { name: /换背景|更换背景/ }).click()
  await expectFullscreenBackgroundSource(page, alternateBackgroundAsset)
  expect(pickCount).toBe(1)
  const selectionCleared = await page.evaluate(() => window.localStorage.getItem('random-token-studio-background-selection-v1'))
  expect(selectionCleared).toBeNull()
})

test('background library keeps a dedicated scroll region and handles duplicate paste events once', async ({ page }) => {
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
    onUploadBackground: () => {
      uploadCount += 1
    },
  })
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')

  await openBackgroundWorkspace(page)
  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  const dialog = page.locator('.background-library-backdrop')
  await expect(dialog).toBeVisible()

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
  expect(['auto', 'scroll']).toContain(scrollReport.overflowY)
  expect(scrollReport.scrollHeight).toBeGreaterThan(scrollReport.clientHeight)
  expect(scrollReport.after).toBeGreaterThan(scrollReport.before)

  await dialog.evaluate((root) => {
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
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

  await expect.poll(() => uploadCount).toBe(1)
})

test('mobile background library and detail keep scrollable, contained layout', async ({ page }) => {
  const backgroundAssets = Array.from({ length: 12 }, (_, index) => ({
    ...backgroundAsset,
    id: index + 1,
    title: `移动端背景 ${index + 1}`,
    fileName: `mobile-background-${index + 1}.svg`,
    contentHash: `mobile-background-library-${index + 1}`,
  }))
  const lastAsset = backgroundAssets.at(-1)
  if (!lastAsset) throw new Error('missing mobile background fixture')
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApp(page, { backgroundAssets })
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'backgrounds')
  })
  await page.goto('/')

  await expect(page.locator('.mobile-nav')).toBeVisible()
  await openBackgroundWorkspace(page)
  await page.locator('.background-workspace-page').getByRole('button', { name: /管理背景库/ }).first().click()
  const dialog = page.locator('.background-library-backdrop')
  await expect(dialog).toBeVisible()

  const libraryReport = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('.background-library-panel')
    const nav = document.querySelector<HTMLElement>('.mobile-nav')
    const panelRect = panel?.getBoundingClientRect()
    // 手机布局由整个面板承载滚动，验证最后一张卡片能被真实滚动到。
    const panelBefore = panel?.scrollTop ?? 0
    if (panel) panel.scrollTop = panel.scrollHeight
    return {
      pageOverflowsX: document.documentElement.scrollWidth - window.innerWidth,
      panelWithinViewport: Boolean(panelRect && panelRect.left >= 0 && panelRect.right <= window.innerWidth + 1 && panelRect.height <= window.innerHeight),
      panelScrollable: Boolean(panel && panel.scrollHeight > panel.clientHeight && panel.scrollTop > panelBefore),
      panelOverflowY: panel ? getComputedStyle(panel).overflowY : '',
      dialogAboveNav: Boolean(nav && panel && Number(getComputedStyle(panel.closest('.background-library-backdrop') ?? panel).zIndex) > Number(getComputedStyle(nav).zIndex)),
    }
  })
  expect(libraryReport.pageOverflowsX).toBeLessThanOrEqual(1)
  expect(libraryReport.panelWithinViewport).toBe(true)
  expect(libraryReport.panelScrollable).toBe(true)
  expect(['auto', 'scroll']).toContain(libraryReport.panelOverflowY)
  expect(libraryReport.dialogAboveNav).toBe(true)

  const lastThumbnail = dialog.getByRole('button', { name: `查看背景详情：${lastAsset.title}`, exact: true })
  await expect(lastThumbnail).toBeInViewport()
  await lastThumbnail.click()
  const detail = page.locator('.background-detail-overlay')
  await expect(detail).toBeVisible()
  await expect(detail).toContainText(lastAsset.title)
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

test('background thumbnails open detail without implicitly selecting the asset', async ({ page }) => {
  await mockApp(page, {
    backgroundAssets: [backgroundAsset, alternateBackgroundAsset],
  })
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
  await expect(detail.getByRole('button', { name: '当前背景', exact: true })).toBeDisabled()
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

test('fullscreen background retains the same renderer when reduced motion is requested', async ({ page }) => {
  await installBackgroundRenderProbe(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)

  const background = page.locator('.fullscreen-dynamic-background')
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  await expect(background).toHaveClass(/quality-static/)
  await expect(background).toHaveClass(/motion-still/)
  await expectStaticBackgroundField(page)
})

test('fullscreen background keeps a quiet CSS fallback when WebGL is unavailable', async ({ page }) => {
  await installBackgroundRenderProbe(page)
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (...args: Parameters<typeof getContext>) {
      if (args[0] === 'webgl' && this.closest('.fullscreen-dynamic-background')) return null
      return getContext.apply(this, args)
    } as typeof getContext
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openFullscreenResult(page)
  const background = page.locator('.fullscreen-dynamic-background')
  await expectFullscreenBackgroundSource(page, backgroundAsset)
  await expect(background).toHaveClass(/webgl-fallback/)
  const fallback = await background.locator('.fallback-blur').evaluate((image) => {
    const rect = image.getBoundingClientRect()
    const style = getComputedStyle(image)
    return { width: rect.width, height: rect.height, display: style.display, opacity: Number(style.opacity) }
  })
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
  expect(staticFields.flowOpacity).toBeGreaterThan(0.1)
  expect(staticFields.flowOpacity).toBeLessThanOrEqual(0.3)
  expect(staticFields.flowAnimation).toBe('none')
  await page.waitForTimeout(250)
  expect((await readBackgroundRenderProbe(page)).draws).toHaveLength(0)
})