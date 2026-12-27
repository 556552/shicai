import { mockFeedbackApp } from './feedback-fixture'
import { openMaterialLibraryAction } from './material-library-actions'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { dismissGenerationNavigationScope, selectLibraryGenerationNavigationScope } from './generation-navigation-scope'

const FIXTURE_DATE = '2026-07-16 10:00:00'

function appData() {
  const item = {
    id: 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: '世界级体验从稳定、清晰和可访问开始。',
    tags: ['质量基线'],
    enabled: true,
    weight: 1,
    contentHash: 'quality-closure-1',
    assetCount: 0,
    createdAt: FIXTURE_DATE,
    updatedAt: FIXTURE_DATE,
  }
  return {
    dbConfig: { driver: 'sqlite', path: '/tmp/quality.sqlite3', host: '', port: 0, user: '', password: '', database: 'random_token_studio' },
    status: { ok: true, message: 'quality fixture' },
    settings: {
      defaultGroupId: 1,
      defaultAllowRepeat: true,
      defaultOutputFormat: 'lines',
      autoDeduplicate: true,
      includeIndex: true,
      resultDisplayMode: 'auto',
      resultDensity: 'standard',
      theme: 'light',
      language: 'zh-CN',
      memoryEnabled: true,
      memoryAutoAddHistory: false,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    categories: [{
      id: 1,
      name: '核心素材',
      parentId: null as number | null,
      sortOrder: 0,
      groupCount: 1,
      itemCount: 1,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
    }],
    groups: [{
      id: 1,
      name: '质量基线素材库',
      categoryId: 1,
      sortOrder: 0,
      displayConfig: null,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
      itemCount: 1,
      enabledCount: 1,
    }],
    activeGroupId: 1,
    items: [item],
    materialPage: { total: 1, limit: 120, offset: 0, hasMore: false },
    history: [],
    historyPage: { total: 0, limit: 100, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE, itemCount: 0 }],
    quoteItems: [],
    tagStats: [{ tag: '质量基线', count: 1 }],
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

async function mockApp(
  page: Page,
  data = appData(),
  learningFixture: {
    overview?: Record<string, unknown>
    source?: Record<string, unknown>
    onAdvance?: (payload: Record<string, unknown>) => void
  } = {},
) {
  await mockFeedbackApp(page.context(), { data })
  let templates: Array<Record<string, unknown>> = []
  await page.route('**/api/*', (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    let body: unknown
    if (command === 'access_status') body = { required: false, authenticated: true }
    if (command === 'load_app_data') body = data
    if (command === 'load_config_templates') body = templates
    if (command === 'save_config_template') {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      templates = [{
        id: 1,
        templateType: payload.templateType,
        name: payload.name,
        description: payload.description,
        config: payload.config,
        sourceGroupId: null,
        createdAt: FIXTURE_DATE,
        updatedAt: FIXTURE_DATE,
      }]
      body = { message: '模板已保存', templates }
    }
    if (command === 'load_learning_overview') {
      body = learningFixture.overview ?? {
        activeSession: null,
        dueReviews: [],
        recentSessions: [],
        skillStates: [],
        stats: { todayMinutes: 0, completedSessions: 0, attemptCount: 0, averageScore: 0, confidenceGap: 0, hintRate: 0, weakErrors: [] },
      }
    }
    if (command === 'load_learning_source') body = learningFixture.source ?? {}
    if (command === 'advance_learning_session') {
      const payload = route.request().postDataJSON() as Record<string, unknown>
      learningFixture.onAdvance?.(payload)
      const activeSession = learningFixture.overview?.activeSession as Record<string, unknown> | undefined
      body = {
        session: { ...activeSession, status: 'completed', currentStep: 1, reviewIntervalDays: 3 },
        overview: { ...learningFixture.overview, activeSession: null },
      }
    }
    if (command === 'save_app_settings') {
      const payload = route.request().postDataJSON() as { settings?: Partial<typeof data.settings> }
      Object.assign(data.settings, payload.settings ?? {})
      body = data
    }
    if (command === 'list_import_sessions') body = []
    if (command === 'global_search') body = {
      query: route.request().postDataJSON().query,
      total: 0,
      groups: [],
      syntax: { terms: [], tags: [], kinds: [], typeFilter: null, weight: null },
    }
    if (command === 'list_background_assets') {
      body = { items: [], total: 0, limit: 80, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    }
    return body === undefined ? route.fallback() : route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
}

test('empty material library keeps first-use controls focused', async ({ page }) => {
  const data = appData()
  data.groups[0].itemCount = 0
  data.groups[0].enabledCount = 0
  data.categories[0].itemCount = 0
  data.items = []
  data.materialPage.total = 0
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })

  const navigation = await page.locator('.mobile-nav').isVisible()
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /素材/ }).click()
  await page.getByRole('button', { name: '添加素材', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '素材库内容' })
  await expect(dialog.getByRole('textbox', { name: '按行添加素材，每行一条' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '保存素材', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '导入文档', exact: true })).toHaveCount(1)
  await dialog.getByRole('textbox', { name: '按行添加素材，每行一条' }).fill('第一条素材')
  await expect(dialog.getByRole('button', { name: '保存素材', exact: true })).toBeEnabled()
})

test('complex material paste keeps async rich text and mixed images', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  const navigation = await page.locator('.mobile-nav').isVisible()
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /素材/ }).click()
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const dialog = page.getByRole('dialog', { name: '素材库内容' })
  await dialog.getByText('添加素材', { exact: true }).click()
  await dialog.getByRole('button', { name: '复杂素材', exact: true }).click()
  const textarea = dialog.getByPlaceholder('输入任意格式、多行文本；这里的内容可以作为一条完整素材')

  await textarea.evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '## 答案：C\n\n- 竖线\n- 横线')
    clipboardData.setData('text/html', '<h2>答案：<strong>C</strong></h2><ul><li>竖线</li><li>横线</li></ul>')
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  })
  await expect(textarea).toHaveValue('## 答案：**C**\n\n- 竖线\n- 横线')

  await textarea.fill('')
  await textarea.evaluate((element) => {
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
      (value) => value.charCodeAt(0),
    )
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '混合粘贴 C')
    clipboardData.setData('text/html', '<h2>混合粘贴 <strong>C</strong></h2>')
    clipboardData.items.add(new File([bytes], 'clipboard.png', { type: 'image/png', lastModified: 1 }))
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  })
  await expect(textarea).toHaveValue('## 混合粘贴 **C**')
  await expect(dialog.locator('.selected-image-list')).toContainText('clipboard.png')
  expect(consoleErrors).toEqual([])
})

test('a completely empty library offers a working creation path', async ({ page }, testInfo) => {
  const data = appData()
  data.groups = []
  data.categories = []
  data.items = []
  data.activeGroupId = null as never
  data.materialPage.total = 0
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })

  const navigation = testInfo.project.use.isMobile
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /素材/ }).click()
  const firstLibraryAction = page.locator('.material-library-grid').getByRole('button', { name: '创建第一个素材库' })
  await expect(firstLibraryAction).toBeEnabled()
  await firstLibraryAction.click()
  await expect(page.getByRole('textbox', { name: '新素材库名称' })).toBeFocused()
})

test('empty generation state keeps the recovery action visually primary', async ({ page }) => {
  const data = appData()
  data.groups[0].itemCount = 0
  data.groups[0].enabledCount = 0
  data.categories[0].itemCount = 0
  data.items = []
  data.materialPage.total = 0
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  const generatorNavigation = await page.locator('.mobile-nav').isVisible()
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await generatorNavigation.getByRole('button', { name: /生成/ }).click()
  await dismissGenerationNavigationScope(page)
  await expect(page.locator('.generator-workspace-page')).toBeVisible()

  const generationAction = page.locator('.generator-workspace-page').getByRole('button', { name: '开始生成', exact: true })
  await expect(generationAction).toBeDisabled()
  // 中文注释：chrome 减负后页头不再有统计条，空库引导由页面空状态与禁用态承载。
  await expect(page.locator('.generator-workspace-page .workspace-metric-strip')).toHaveCount(0)
  const colors = await generationAction.evaluate((button) => {
    const root = getComputedStyle(document.documentElement)
    return {
      background: getComputedStyle(button).backgroundColor,
      accent: root.getPropertyValue('--semantic-action-primary').trim(),
      neutral: root.getPropertyValue('--semantic-control').trim(),
    }
  })
  expect(colors.background).not.toBe(colors.accent)
  expect(colors.neutral).not.toBe('')
})

const pages = [
  { id: 'generator', nav: /生成/, selector: '.generator-workspace-page' },
  { id: 'materials', nav: /素材库/, selector: '.material-library-page' },
  { id: 'history', nav: /历史/, selector: '.history-workspace-page' },
  { id: 'memory', nav: /学习/, selector: '.memory-workspace-page' },
] as const

// 中文注释：历史/历法收进「更多」——学习作为每日目标常驻主导航。
async function openMoreWorkspaceModule(page: Page, _testInfo: TestInfo, module: 'history' | 'bazi') {
  if (await page.locator('.mobile-nav').isVisible()) {
    await page.locator('.mobile-nav').getByRole('button', { name: '更多' }).click()
    await page.locator(`[data-mobile-more-module="${module}"]`).click()
  } else {
    const button = page.locator(`[data-workspace-module="${module}"]`)
    if (!(await button.count())) await page.locator('.module-nav-more-toggle').click()
    await button.click()
  }
}

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'chromium' || testInfo.project.name === 'webkit') await page.setViewportSize({ width: 1440, height: 1000 })
  await page.addInitScript(() => {
    const metrics: unknown[] = []
    Object.defineProperty(window, '__qualityPerformanceMetrics', { value: metrics })
    window.addEventListener('shicai:performance', (event) => metrics.push((event as CustomEvent).detail))
  })
  await mockApp(page)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
})

// 中文注释：页面禁止横向滚动时，scrollWidth 不能识别被裁掉的按钮；同时检查实际控件边界。
async function expectMobileContentFits(page: Page, selector: string) {
  const issues = await page.locator(selector).evaluate((root) => {
    const problems: string[] = []
    for (const element of root.querySelectorAll<HTMLElement>('button, input:not([type="hidden"]), select, textarea')) {
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height || getComputedStyle(element).visibility === 'hidden') continue
      let horizontallyScrollable = false
      for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth + 1) {
          horizontallyScrollable = true
          break
        }
      }
      if (!horizontallyScrollable && (rect.left < -1 || rect.right > window.innerWidth + 1)) {
        problems.push(`${element.getAttribute('aria-label') || element.textContent || element.className}: ${Math.round(rect.left)}..${Math.round(rect.right)}`)
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push('page overflows horizontally')
    return problems
  })
  expect(issues, selector).toEqual([])
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 393, height: 852, inset: [59, 0, 34] },
  { width: 852, height: 393, inset: [0, 59, 21] },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1024, height: 768 },
]) {
  test(`mobile viewport ${viewport.width}x${viewport.height} keeps workspaces and material actions reachable`, async ({ page }, testInfo) => {
    test.skip(!testInfo.project.use.isMobile, 'touch viewport regression')
    await page.setViewportSize(viewport)
    if (viewport.inset) {
      const [top, side, bottom] = viewport.inset
      await page.addStyleTag({ content: `:root { --apple-safe-area-top: ${top}px; --apple-safe-area-bottom: ${bottom}px; --apple-safe-area-left: ${side}px; --apple-safe-area-right: ${side}px; }` })
    }
    const openModule = async (module: string) => {
      if (await page.locator('.mobile-nav').isVisible()) {
        const primary = page.locator(`[data-mobile-tab-value="${module}"]`)
        if (await primary.count()) await primary.click()
        else {
          await page.locator('[data-mobile-tab-value="more"]').click()
          await page.locator(`[data-mobile-more-module="${module}"]`).click()
        }
      } else {
        const button = page.locator(`[data-workspace-module="${module}"]`)
        if (!(await button.count())) await page.locator('.module-nav-more-toggle').click()
        await button.click()
      }
      if (module === 'generator') await dismissGenerationNavigationScope(page)
    }
    for (const module of ['generator', 'materials', 'memory', 'history', 'exam', 'bazi']) {
      await openModule(module)
      // 切换模块时旧页标题可能仍在，等目标内容挂载后再量尺寸与截图。
      const selector = pages.find(entry => entry.id === module)?.selector ?? `.${module}-page`
      await expect(page.locator(selector).locator('h1')).toBeVisible()
      await expect(page.locator('.workspace h1:visible')).toHaveCount(1)
      if (module === 'generator') {
        await expect(page.locator('.generator-quick-controls')).toBeVisible()
        if (viewport.height <= 568) {
          // 先检查首屏位置，避免 click 自动滚动掩盖底部导航遮挡。
          const generate = page.locator('.generator-home-settings .generate-button')
          await expect(generate).toBeInViewport({ ratio: 1 })
          const bottom = await generate.evaluate(button => button.getBoundingClientRect().bottom)
          expect(bottom).toBeLessThanOrEqual(await page.locator('.mobile-nav').evaluate(nav => nav.getBoundingClientRect().top))
        }
      }
      if (module === 'materials' && await page.locator('.mobile-nav').isVisible()) {
        const toolbar = page.locator('.material-library-header-actions')
        await expect(toolbar.getByRole('button', { name: '更多素材库操作' })).toBeVisible()
        expect(await toolbar.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      }
      await expectMobileContentFits(page, '.app-shell')
      await page.screenshot({ path: testInfo.outputPath(`${module}.png`), animations: 'disabled' })
    }
    await openModule('materials')
    await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
    const dialog = page.getByRole('dialog', { name: '素材库内容' })
    await expect(dialog).toBeVisible()
    await expectMobileContentFits(page, '.material-library-dialog')
    const composer = dialog.locator('.material-add-disclosure')
    await expect(composer).toHaveJSProperty('open', false)
    await composer.locator('summary').click()
    await expect(composer).toHaveJSProperty('open', true)
    await dialog.getByRole('textbox', { name: '按行添加素材，每行一条' }).fill('移动端操作验证')
    const save = dialog.getByRole('button', { name: '保存素材', exact: true })
    await save.click({ trial: true })
    if (viewport.inset) {
      const side = viewport.inset[1]
      const bounds = await save.evaluate(button => button.getBoundingClientRect().toJSON())
      expect(bounds.left).toBeGreaterThanOrEqual(side)
      expect(bounds.right).toBeLessThanOrEqual(viewport.width - side)
    }
    await expectMobileContentFits(page, '.material-library-dialog')
    if (viewport.width <= 780) {
      const row = dialog.locator('.material-row').first()
      const controls = await row.evaluate((element) => Array.from(element.querySelectorAll(':scope > .select-box, :scope > .native-switch-control, :scope > .material-sequence'), (control) => control.getBoundingClientRect().top))
      expect(Math.max(...controls) - Math.min(...controls)).toBeLessThanOrEqual(1)
    }
    await page.screenshot({ path: testInfo.outputPath('material-editor.png'), animations: 'disabled' })
    await dialog.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
    await expect(dialog).toBeHidden()
  })
}

test('mobile more navigation advances focus once and search tools retain touch targets', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'mobile navigation regression')
  await page.setViewportSize({ width: 320, height: 568 })
  const trigger = page.locator('[data-mobile-tab-value="more"]')
  await trigger.click()
  const sheet = page.locator('.mobile-more-sheet')
  await sheet.getByRole('button', { name: '关闭', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(sheet.locator('[data-mobile-more-module]').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: '全局搜索', exact: true }).click()
  await page.getByRole('searchbox', { name: '全局搜索', exact: true }).fill('触摸查询')
  const search = page.locator('.global-search-panel')
  // 索引维护收在搜索工具菜单，先验证常驻触控入口，再验证展开后的操作。
  for (const selector of ['.global-search-history-button', '.native-search-clear']) {
    const control = search.locator(selector)
    await expect(control).toBeVisible()
    // 弹层入场会缩放热区，等待最终几何后仍严格检查 44px。
    await expect.poll(async () => { const rect = await control.boundingBox(); return Math.min(rect?.width ?? 0, rect?.height ?? 0) }).toBeGreaterThanOrEqual(44)
  }
  await search.getByRole('button', { name: '最近搜索与索引', exact: true }).click()
  const rebuild = search.locator('.global-search-rebuild-button')
  await expect(rebuild).toBeVisible()
  await expect.poll(async () => { const rect = await rebuild.boundingBox(); return Math.min(rect?.width ?? 0, rect?.height ?? 0) }).toBeGreaterThanOrEqual(44)
  await page.keyboard.press('Escape')
  await search.locator('.native-search-clear').click()
  await expect(page.getByRole('searchbox', { name: '全局搜索', exact: true })).toHaveValue('')
})

test('generation quick controls keep fields aligned and options separated', async ({ page }, testInfo) => {
  const mobile = testInfo.project.use.isMobile
  const navigation = page.locator(mobile ? '.mobile-nav' : '.workspace-module-nav')
  await navigation.getByRole('button', { name: /生成/ }).click()
  await dismissGenerationNavigationScope(page)
  const controls = page.locator('.generator-quick-controls')
  await expect(controls).toBeVisible()
  // 中文注释：检查实际尺寸，防止复用表单移出检查器后失去网格和选项间距。
  const layout = await controls.evaluate((element) => {
    const bounds = (selector: string) => Array.from(element.querySelectorAll(selector), (node) => {
      const { left, right, top, bottom } = node.getBoundingClientRect()
      return { left, right, top, bottom }
    })
    return {
      fields: bounds('.form-grid > label'),
      options: bounds('.option-grid > label'),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
  const [first, second] = layout.options
  expect(second.left - first.right >= 8 || second.top - first.bottom >= 8).toBe(true)
  expect(layout.overflow).toBeLessThanOrEqual(1)
  if (!mobile) {
    expect(Math.abs(layout.fields[0].top - layout.fields[1].top)).toBeLessThanOrEqual(1)
    expect(layout.fields[1].left - layout.fields[0].right).toBeGreaterThanOrEqual(8)
  }
})

test('generation source picker supports whole categories across desktop and mobile', async ({ page }, testInfo) => {
  const data = appData()
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  const navigation = testInfo.project.use.isMobile
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /生成/ }).click()
  // 保留手动入口的焦点回归，再验证内容范围的应用。
  await dismissGenerationNavigationScope(page)

  const sourceTrigger = page.locator('.generator-source-trigger')
  await expect(sourceTrigger).toContainText('核心素材 › 质量基线素材库')
  await sourceTrigger.click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围' })
  await expect(dialog).toBeVisible()
  await expect.poll(async () => dialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Shift+Tab')
  await expect.poll(async () => dialog.evaluate((root) => root.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(sourceTrigger).toBeFocused()
  await sourceTrigger.click()
  await expect(dialog.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  await expect(dialog.getByRole('radiogroup', { name: '高级范围类型', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: /使用整个大类/ }).click()
  // 分类范围可以直接改选素材库，无需再切换一层范围类型。
  const library = dialog.locator('.generator-source-group').first()
  await library.click()
  await expect(library).toBeChecked()
  await dialog.getByRole('button', { name: /使用整个大类/ }).click()
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(sourceTrigger).toContainText('核心素材 · 普通素材库')
  await expect(sourceTrigger).toBeFocused()
  expect((data.settings as typeof data.settings & { generationSourceScope?: unknown }).generationSourceScope).toEqual({
    kind: 'category',
    categoryId: 1,
  })

  if (testInfo.project.use.isMobile) {
    await sourceTrigger.click()
    const bounds = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return { bottom: rect.bottom, left: rect.left, right: rect.right, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }
    })
    expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight)
    expect(bounds.left).toBeGreaterThanOrEqual(0)
    expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth)
  }
})

test('arbitrary-depth category outlines remain navigable and selectable', async ({ page }, testInfo) => {
  const data = appData()
  data.categories = Array.from({ length: 12 }, (_, index) => ({
    ...data.categories[0],
    id: index + 1,
    name: `层级 ${String(index + 1).padStart(2, '0')}`,
    parentId: index ? index : null,
    groupCount: index === 11 ? 1 : 0,
    itemCount: index === 11 ? 1 : 0,
  }))
  data.groups[0].categoryId = 12
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  const mobile = testInfo.project.use.isMobile
  const navigation = mobile ? page.locator('.mobile-nav') : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /素材/ }).click()

  if (mobile) {
    for (let level = 1; level < 12; level += 1) {
      await page.getByRole('button', { name: `进入 层级 ${String(level).padStart(2, '0')} 子分类` }).click()
    }
    const deepest = page.locator('.material-category-outline .category-outline-mobile-select').filter({ hasText: '层级 12' })
    await deepest.click()
  } else {
    const tree = page.getByRole('tree', { name: '分类与素材库', exact: true })
    const categoryRows = tree.locator('[data-category-key^="category:"]')
    await expect(categoryRows).toHaveCount(1)
    await expect(tree.locator('button:disabled')).toHaveCount(0)
    const first = categoryRows.first()
    await first.focus()
    for (let level = 2; level <= 12; level += 1) {
      // 第一次向右展开当前分支，第二次向右进入第一个子节点。
      await page.keyboard.press('ArrowRight')
      await expect(categoryRows).toHaveCount(level)
      await page.keyboard.press('ArrowRight')
      await expect(tree.getByRole('treeitem', { name: new RegExp(`层级 ${String(level).padStart(2, '0')}`) })).toBeFocused()
    }
    const deepest = tree.getByRole('treeitem', { name: /层级 12/ })
    await expect(deepest).toBeFocused()
    await expect(deepest).toHaveAttribute('aria-level', '12')
    await page.keyboard.press('Enter')
    await expect(deepest).toHaveAttribute('aria-selected', 'true')
    expect(await deepest.evaluate((element) => getComputedStyle(element).getPropertyValue('--category-outline-indent').trim())).toBe('96px')
  }

  await expect(page.locator('.material-category-scope-bar')).toContainText('层级 01 › 层级 02')
  await expect(page.locator('.material-category-scope-bar')).toContainText('层级 12')

  await navigation.getByRole('button', { name: /生成/ }).click()
  const generationTree = page.getByRole('tree', { name: '生成范围目录', exact: true })
  const deepestCategory = generationTree.getByRole('treeitem').filter({ has: page.getByText('层级 12', { exact: true }) })
  const deepestLibrary = generationTree.getByRole('treeitem', { name: /质量基线素材库/ })
  await expect(deepestCategory).toHaveAttribute('aria-level', '12')
  await expect(deepestLibrary).toHaveAttribute('aria-level', '13')
  await expect(deepestLibrary).toHaveAttribute('aria-selected', 'true')
  // 导航先恢复素材库选择，目录仍可直接改选深层分类。
  await deepestCategory.getByText('层级 12', { exact: true }).click()
  await expect(deepestCategory).toHaveAttribute('aria-selected', 'true')
  await expect(deepestLibrary).toHaveAttribute('aria-selected', 'false')
  const sourceTrigger = page.locator('.generator-source-trigger')
  const dialog = await selectLibraryGenerationNavigationScope(page)
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  await dialog.getByRole('button', { name: /使用整个大类/ }).click()
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(sourceTrigger).toContainText('层级 12 · 普通素材库')
})

test('material category outline remembers collapsed branches and sidebar width', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'desktop outline width behavior')
  const data = appData()
  data.categories.push({
    ...data.categories[0],
    id: 2,
    name: '深层素材',
    parentId: 1,
  })
  data.groups[0].categoryId = 2
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.workspace-module-nav').getByRole('button', { name: /素材/ }).click()

  const tree = page.getByRole('tree', { name: '分类与素材库', exact: true })
  const categoryRows = tree.locator('[data-category-key^="category:"]')
  await tree.getByRole('button', { name: '展开 核心素材' }).click()
  await expect(categoryRows).toHaveCount(2)
  await tree.getByRole('button', { name: '折叠 核心素材' }).click()
  await expect(categoryRows).toHaveCount(1)
  const resizer = page.getByRole('separator', { name: '调整分类栏宽度' })
  // 中文注释：分类栏入场时会重排，此时按键有可能落在旧的焦点目标上。等动画收束再操作。
  await expect.poll(() => resizer.evaluate((element) =>
    element.getAnimations({ subtree: true }).every((animation) => animation.playState === 'finished'),
  )).toBe(true)
  await resizer.focus()
  await expect(resizer).toBeFocused()
  await page.keyboard.press('End')
  await expect(resizer).toHaveAttribute('aria-valuenow', '360')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.locator('.workspace-module-nav').getByRole('button', { name: /素材/ }).click()
  await expect(categoryRows).toHaveCount(1)
  await expect(page.getByRole('separator', { name: '调整分类栏宽度' })).toHaveAttribute('aria-valuenow', '360')
})

test('material cards expose a keyboard-accessible context menu', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'desktop context menu behavior')
  await page.locator('.workspace-module-nav').getByRole('button', { name: /素材库/ }).click()
  const card = page.locator('[data-material-group-id]').first()
  const trigger = card.locator('.material-library-card-main')
  await trigger.focus()
  await page.keyboard.press('Shift+F10')

  const menu = page.getByRole('menu', { name: '质量基线素材库 操作' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: '打开素材库' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem', { name: '重命名' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()
})

for (const pageCase of pages) {
  test(`${pageCase.id} page meets accessibility and visual baseline`, async ({ page }, testInfo) => {
    if (pageCase.id === 'history') {
      await openMoreWorkspaceModule(page, testInfo, 'history')
    } else {
      const navigation = testInfo.project.use.isMobile
        ? page.locator('.mobile-nav')
        : page.locator('.workspace-module-nav')
      const navigationName = testInfo.project.use.isMobile && pageCase.id === 'materials'
        ? /素材/
        : pageCase.nav
      await navigation.getByRole('button', { name: navigationName }).click()
      if (pageCase.id === 'generator') await dismissGenerationNavigationScope(page)
    }
    await expect(page.locator(pageCase.selector)).toBeVisible()
    await expect(page.locator(pageCase.selector).locator('h1')).toHaveCount(1)
    if (pageCase.id === 'generator') await expect(page.locator(pageCase.selector).locator('h1')).toHaveText('随机生成')

    if (pageCase.id === 'materials') {
      const categoryEntry = testInfo.project.use.isMobile
        ? page.locator('.material-category-outline .category-outline-mobile-select').filter({ hasText: '核心素材' })
        : page.getByRole('treeitem', { name: /核心素材 1/ })
      await expect(categoryEntry).toBeVisible()
      await expect(page.locator('.material-library-card-actions').getByRole('button', { name: '打开', exact: true })).toHaveCount(0)
      await expect(page.locator('.material-library-create')).toHaveCount(0)
      await expect(page.locator('.material-category-create')).toHaveCount(0)
      await page.getByRole('button', { name: '新建素材库', exact: true }).click()
      const newLibraryName = page.getByRole('textbox', { name: '新素材库名称' })
      await expect(newLibraryName).toBeFocused()
      await newLibraryName.press('Escape')
      await expect(page.locator('.material-library-create')).toHaveCount(0)
      await expect(page.getByRole('button', { name: '新建素材库', exact: true })).toBeFocused()
      await page.getByRole('button', { name: '新建大类', exact: true }).click()
      const newCategoryName = page.getByRole('textbox', { name: '新素材库大类名称' })
      await expect(newCategoryName).toBeFocused()
      await newCategoryName.press('Escape')
      await expect(page.locator('.material-category-create')).toHaveCount(0)
      await expect(page.getByRole('button', { name: '新建大类', exact: true })).toBeFocused()
      await expect(page.locator('.material-library-card-actions').getByRole('button', { name: '删除', exact: true })).toHaveCount(0)
      await expect(page.locator('.material-library-card-actions').getByRole('button', { name: '管理素材库 质量基线素材库', exact: true })).toHaveCount(1)
      if (testInfo.project.use.isMobile) {
        // 高度限制属于可滚动的分类列表；标题和独立触控操作不挤占列表的点击区域。
        const categoryList = page.locator('.material-category-list')
        const more = page.getByRole('button', { name: '更多素材库操作' })
        await more.press('Enter')
        const menu = page.getByRole('menu', { name: '更多素材库操作' })
        await expect(menu.getByRole('menuitem')).toHaveText(['已归档', '关系图谱', '背景库'])
        await expect(menu.getByRole('menuitem', { name: '背景库', exact: true })).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(menu).toBeHidden()
        await expect(more).toBeFocused()
        await more.click()
        await expect(menu).toBeVisible()
        await more.click()
        await expect(menu).toBeHidden()
        await categoryEntry.click()
        const toggle = page.locator('.material-category-heading').getByRole('button', { name: '大类', exact: true })
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(categoryList).toBeHidden()
        await toggle.click()
        await expect(categoryEntry).toHaveAttribute('aria-current', 'page')
        const listGeometry = await categoryList.evaluate((element) => ({ height: element.getBoundingClientRect().height, limit: Number.parseFloat(getComputedStyle(element).maxHeight) }))
        expect(listGeometry.limit).toBe(176)
        expect(listGeometry.height).toBeLessThanOrEqual(listGeometry.limit)
        // 窄屏卡片随页面滚动；验证可滚动到真实操作面，而不强求卡片留在第一屏。
        const visibleCard = page.locator('[data-material-group-id="1"] .material-library-card-main')
        await visibleCard.scrollIntoViewIfNeeded()
        await expect(visibleCard).toBeInViewport({ ratio: 0.5 })
      }
      await page.getByRole('button', { name: '整理素材库' }).click()
      await expect(page.getByRole('group', { name: '批量整理素材库' })).toBeVisible()
      await expect(page.locator('.material-library-card-actions')).toHaveCount(1)
      await expect(page.locator('.material-library-card-actions').getByRole('button', { name: '删除', exact: true })).toBeVisible()
      const groupCard = page.locator('[data-material-group-id="1"] .material-library-card-main')
      await groupCard.click()
      await expect(groupCard).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: '退出整理' }).click()
      await expect(page.getByRole('group', { name: '批量整理素材库' })).toBeHidden()
      await expect(page.locator('.material-library-card-actions').getByRole('button', { name: '删除', exact: true })).toHaveCount(0)
      await expect(page.locator('.material-library-card-actions').getByRole('button', { name: '管理素材库 质量基线素材库', exact: true })).toHaveCount(1)
    }

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([])

    if (testInfo.project.name === 'chromium') {
      await expect(page.locator('.action-counter-widget').getByRole('button', { name: '增加点击计数，当前 0 次', exact: true })).toBeVisible()
      await expect(page).toHaveScreenshot(`core-${pageCase.id}.png`, {
        animations: 'disabled',
        fullPage: true,
        maxDiffPixelRatio: 0.01,
      })
    }
  })
}

test('secondary surfaces keep native semantics and WCAG 2.2 AA', async ({ page }, testInfo) => {
  const mobile = testInfo.project.use.isMobile
  const auditAccessibility = async (label: string) => {
    // 弹层淡入会临时降低按钮对比度，等待有限动画结束后检查最终可读性。
    await expect.poll(() => page.getByRole('dialog').evaluateAll((dialogs) => dialogs.every((dialog) =>
      dialog.getAnimations({ subtree: true }).every((animation) =>
        animation.effect?.getComputedTiming().iterations === Infinity || animation.playState === 'finished' || animation.playState === 'idle',
      ),
    ))).toBe(true)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(results.violations, `${label}: ${JSON.stringify(results.violations, null, 2)}`).toEqual([])
  }

  // 中文注释：八字排盘仍是独立工作区，保持单一 h1 页面语义。
  await openMoreWorkspaceModule(page, testInfo, 'bazi')
  const baziWorkspace = page.locator('.bazi-page')
  await expect(baziWorkspace).toBeVisible()
  await expect(baziWorkspace.locator('h1')).toHaveCount(1)
  await auditAccessibility('bazi')

  // 中文注释：IA 减法后导入任务住进素材库工具栏 Sheet，背景库住进设置「个性化」页签——按新宿主验收可访问性。
  if (mobile) await page.locator('.mobile-nav').getByRole('button', { name: '素材' }).click()
  else await page.locator('[data-workspace-module="materials"]').click()
  await page.locator('[data-import-tasks-trigger]').click()
  await expect(page.locator('.import-tasks-sheet')).toBeVisible()
  await auditAccessibility('import-tasks-sheet')
  await page.keyboard.press('Escape')
  await expect(page.locator('.import-tasks-sheet')).toBeHidden()

  await openMaterialLibraryAction(page, '背景库')
  await expect(page.locator('.system-settings-overlay .background-workspace-page')).toBeVisible()
  await auditAccessibility('backgrounds-personalization')
  await page.keyboard.press('Escape')
  await expect(page.locator('.system-settings-overlay')).toBeHidden()
})

test('deferred command and quote tools remain keyboard accessible', async ({ page }, testInfo) => {
  await page.keyboard.press('Control+k')
  const commandDialog = page.getByRole('dialog', { name: '命令面板' })
  await expect(commandDialog).toBeVisible()
  await expect(commandDialog.getByRole('searchbox', { name: '搜索命令' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(commandDialog).toBeHidden()

  await page.locator('.topbar-more-anchor').getByRole('button', { name: /^更多(?:操作)?$/, exact: true }).click()
  await page.locator('.topbar-more-menu').getByRole('button', { name: '语录管理', exact: true }).click()
  const quoteDialog = page.getByRole('dialog', { name: '随机语录管理' })
  await expect(quoteDialog).toBeVisible()
  // 中文注释：入场淡入期间取样会把过渡态的半透明前景当成配色问题，对比度读数每次还都不一样。
  // 等动画收束再扫描，量的是最终配色。
  await expect.poll(() => quoteDialog.evaluate((dialog) =>
    dialog.getAnimations().every((animation) => animation.playState === 'finished'),
  )).toBe(true)
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  expect(accessibility.violations, JSON.stringify(accessibility.violations, null, 2)).toEqual([])

  if (testInfo.project.use.isMobile) {
    const overflow = await quoteDialog.evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.quote-manager')
      return !panel || panel.scrollWidth > panel.clientWidth + 2 || document.documentElement.scrollWidth > window.innerWidth + 1
    })
    expect(overflow).toBe(false)
  }
  await quoteDialog.getByTitle('关闭').click()
  await expect(quoteDialog).toBeHidden()
})

test('quick theme action always changes the resolved system appearance', async ({ page }) => {
  const data = appData()
  data.settings.theme = 'system'
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('html')).not.toHaveAttribute('data-theme')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')

  await page.locator('.topbar-more-anchor').getByRole('button', { name: /^更多(?:操作)?$/, exact: true }).click()
  const themeAction = page.getByRole('button', { name: '切换到浅色模式', exact: true })
  await expect(themeAction).toBeVisible()
  await themeAction.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
})

test('stored dark theme is on the document before the app shell paints', async ({ page }) => {
  const data = appData()
  data.settings.theme = 'dark'
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify('dark'))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
})

test('learning onboarding creates a clear path into a focused session', async ({ page }, testInfo) => {
  const navigation = testInfo.project.use.isMobile
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /学习/ }).click()
  await page.getByRole('button', { name: '去练习', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '本次学习内容' })).toBeVisible()
  await page.getByRole('textbox', { name: '本次学习内容' }).fill('复习今天的学习笔记')
  await expect(page.getByRole('button', { name: '开始学习', exact: true })).toBeEnabled()
})

test('learning method editor creates an executable personal method', async ({ page }, testInfo) => {
  const navigation = testInfo.project.use.isMobile
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /学习/ }).click()
  await page.getByRole('radio', { name: '方法', exact: true }).click()
  await page.getByRole('button', { name: '创建方法', exact: true }).click()
  const editor = page.getByRole('region', { name: '创建学习方法' })
  const accessibility = await new AxeBuilder({ page }).include('.learning-method-editor').analyze()
  expect(accessibility.violations).toEqual([])
  await editor.getByRole('textbox', { name: '方法名称' }).fill('我的深度学习法')
  await editor.getByRole('textbox', { name: '一句话说明' }).fill('先明确目标，再练习和反馈。')
  await editor.getByRole('button', { name: '保存方法', exact: true }).click()
  await expect(page.getByText(/自定义学习方法已保存/)).toBeVisible()
  await expect(page.getByText('我的深度学习法', { exact: true })).toBeVisible()
})

test('learning method catalog makes specialized methods searchable', async ({ page }, testInfo) => {
  const navigation = testInfo.project.use.isMobile
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /学习/ }).click()
  await page.getByRole('radio', { name: '方法', exact: true }).click()
  await expect(page.getByText(/共 \d+ 种方法/)).toBeVisible()
  await page.getByRole('textbox', { name: '搜索学习方法' }).fill('橡皮鸭调试')
  await expect(page.getByText('橡皮鸭调试', { exact: true })).toBeVisible()
  await expect(page.getByText('向对象逐步解释代码逻辑', { exact: true })).toBeVisible()
  await expect(page.getByText('练习解题 · 条件方法', { exact: true })).toBeVisible()
})

test('learning session reveals its source on demand and records hint usage', async ({ page }, testInfo) => {
  let advancePayload: Record<string, unknown> | null = null
  const activeSession = {
    id: 9,
    methodId: 'active-recall',
    methodVersion: 1,
    sourceType: 'material',
    sourceId: 1,
    sourceTitle: '主动回忆',
    goal: 'remember',
    durationMinutes: 15,
    status: 'active',
    currentStep: 0,
    steps: [{ key: 'recall', action: 'recall', title: '先回忆', prompt: '先写下你记得的内容。' }],
    startedAt: FIXTURE_DATE,
    completedAt: null,
    nextReviewAt: null,
    reviewIntervalDays: null,
    reviewedBySessionId: null,
    createdAt: FIXTURE_DATE,
    updatedAt: FIXTURE_DATE,
  }
  const overview = {
    activeSession,
    dueReviews: [],
    recentSessions: [],
    skillStates: [],
    stats: { todayMinutes: 0, completedSessions: 0, attemptCount: 0, averageScore: 0, confidenceGap: 0, hintRate: 0, weakErrors: [] },
  }
  await page.unroute('**/api/*')
  await mockApp(page, appData(), {
    overview,
    source: {
      sourceType: 'material',
      sourceId: 1,
      title: '主动回忆',
      content: '主动回忆要求先尝试提取，再查看答案并修正。',
      truncated: false,
    },
    onAdvance: (payload) => { advancePayload = payload },
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })

  const navigation = testInfo.project.use.isMobile
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /学习/ }).click()
  await page.getByRole('button', { name: '继续学习' }).click()
  await page.getByPlaceholder('写下你的回答、解释、步骤或反思……').fill('先写自己的理解')
  const confidence = page.getByRole('group', { name: '你有多确定？', exact: true })
  await confidence.getByRole('button', { name: '有些把握', exact: true }).click()
  await confidence.getByRole('button', { name: '比较确定', exact: true }).click()
  await expect(confidence.getByRole('button', { pressed: true })).toHaveCount(1)
  const completion = page.getByRole('group', { name: '这一步完成得怎么样？', exact: true })
  await completion.getByRole('button', { name: '基本完成', exact: true }).click()
  await expect(completion.getByRole('button', { pressed: true })).toHaveCount(1)
  await page.getByRole('button', { name: '查看原始素材' }).click()
  await expect(page.getByText('主动回忆要求先尝试提取，再查看答案并修正。')).toBeVisible()
  await page.getByRole('dialog', { name: '参考内容', exact: true }).getByRole('button', { name: '回到当前步骤', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '参考内容', exact: true })).toBeHidden()
  await page.locator('.learning-session').screenshot({ path: testInfo.outputPath('figma-learning-session.png') })
  await page.getByRole('button', { name: '完成学习' }).click()
  await expect.poll(() => advancePayload?.usedHint).toBe(true)
  expect(advancePayload?.confidence).toBe(3)
  expect(advancePayload?.score).toBe(0.75)
})

test('history onboarding creates a clear path into generation', async ({ page }, testInfo) => {
  if (testInfo.project.use.isMobile) await openMoreWorkspaceModule(page, testInfo, 'history')
  else await page.locator('.workspace-module-nav').getByRole('button', { name: /历史/ }).click()
  await expect(page.getByText('生成第一条可回放记录', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '去生成第一批内容' }).click()
  await expect(page.locator('.generator-workspace-page')).toBeVisible()
})

test('import tasks sheet presents one clear primary action', async ({ page }) => {
  // 中文注释：IA 减法后导入任务由素材库工具栏 pill 汇总，Sheet 内保持唯一主操作与空态引导。
  if (await page.locator('.mobile-nav').isVisible()) {
    await page.locator('.mobile-nav').getByRole('button', { name: '素材' }).click()
  } else {
    await page.locator('[data-workspace-module="materials"]').click()
  }
  await page.locator('[data-import-tasks-trigger]').click()
  const sheet = page.locator('.import-tasks-sheet')
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('button', { name: '新建导入', exact: true })).toHaveCount(1)
  await expect(sheet).toHaveAccessibleName('导入任务')
  await expect(sheet.locator('.import-task-actions').getByRole('button', { name: '新建导入', exact: true })).toBeVisible()
  const header = await sheet.locator('.import-task-actions').boundingBox()
  const action = await sheet.getByRole('button', { name: '新建导入', exact: true }).boundingBox()
  expect(action && header && action.y >= header.y && action.y + action.height <= header.y + header.height + 1).toBeTruthy()
  await expect(sheet.getByText('还没有导入任务', { exact: true })).toBeVisible()
})

test('system settings reports the active database driver truthfully', async ({ page }, testInfo) => {
  const settingsButton = testInfo.project.use.isMobile
    ? page.locator('.topbar-more-menu').getByRole('button', { name: '设置', exact: true })
    : page.locator('.sidebar-system-button')
  if (testInfo.project.use.isMobile) await page.locator('.topbar-more-anchor').getByRole('button', { name: /^更多(?:操作)?$/, exact: true }).click()
  await settingsButton.click()
  const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
  await expect(dialog).toBeVisible()
  // 数据状态位于独立连接弹窗，按当前宽度使用侧栏或分区菜单进入。
  const sectionMenu = dialog.getByRole('combobox', { name: '基础设置分区', exact: true })
  if (await sectionMenu.isVisible()) await sectionMenu.selectOption('connection')
  else await dialog.getByRole('button', { name: '数据连接', exact: true }).click()
  const connection = page.getByRole('dialog', { name: '数据连接', exact: true })
  const storage = connection.getByRole('textbox', { name: '数据存储', exact: true })
  await expect(storage).toHaveValue('本地SQLite')
  await expect(storage).toHaveAttribute('aria-description', '已连接')
  await expect(storage).not.toHaveValue(/MySQL/)
})

test('performance telemetry stays opt-in and module CSS loads on demand', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'one browser is enough for the native observer and CSS loading contract')

  const performanceMetricCount = () => page.evaluate(() => (
    window as Window & { __qualityPerformanceMetrics?: unknown[] }
  ).__qualityPerformanceMetrics?.length ?? 0)
  const performanceEnabled = process.env.E2E_DEV_SERVER === '1'
    || Boolean(process.env.VITE_PERFORMANCE_REPORT_URL?.trim())
  if (performanceEnabled) {
    await expect.poll(performanceMetricCount).toBeGreaterThan(0)
    const metrics = await page.evaluate(() => (
      window as Window & { __qualityPerformanceMetrics?: Array<Record<string, unknown>> }
    ).__qualityPerformanceMetrics ?? [])
    expect(metrics.every((metric) => (
      Object.keys(metric).sort().join(',') === 'name,rating,unit,value' && typeof metric.value === 'number'
    ))).toBe(true)
  } else {
    expect(await performanceMetricCount()).toBe(0)
  }

  const calendarRequests: string[] = []
  page.on('request', (request) => {
    if (/\/(?:calendar\/solver|assets\/solver-)/.test(request.url())) calendarRequests.push(request.url())
  })
  const hasBaziStyles = () => page.evaluate(() => [...document.styleSheets].some((sheet) => {
    try {
      return [...sheet.cssRules].some((rule) => rule.cssText.includes('.bazi-workbench'))
    } catch {
      return false
    }
  }))
  expect(await hasBaziStyles()).toBe(false)
  await openMoreWorkspaceModule(page, testInfo, 'bazi')
  await expect(page.locator('.bazi-page')).toBeVisible()
  await expect.poll(hasBaziStyles).toBe(true)

  // Dev 模块数量可能超过 Resource Timing 默认缓冲区，直接观察请求以免漏计。
  const calendarEngineRequests = () => calendarRequests.length
  expect(await calendarEngineRequests()).toBe(0)
  await page.locator('.bazi-page input[type="date"]').fill('1990-01-01')
  await page.locator('.bazi-submit-row button[type="submit"]').click()
  await expect(page.locator('.bazi-results')).toBeVisible()
  await expect.poll(calendarEngineRequests).toBeGreaterThan(0)
})


test('宽屏触控分类树的展开与整理操作跟随文字大小', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, '覆盖平板宽度下保留的触控树形目录')
  const data = appData()
  data.categories.push({ ...data.categories[0], id: 2, name: '子分类', parentId: 1 })
  await page.unroute('**/api/*')
  await mockApp(page, data)
  await page.setViewportSize({ width: 1200, height: 1000 })
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
  const tree = page.getByRole('tree', { name: '分类与素材库', exact: true })
  const categoryRows = tree.locator('[data-category-key^="category:"]')
  const disclosure = tree.getByRole('button', { name: '展开 核心素材', exact: true })
  await expect.poll(() => disclosure.evaluate((node) => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height))).toBeGreaterThanOrEqual(44)
  await disclosure.click()
  await expect(categoryRows).toHaveCount(2)
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  const manage = tree.getByRole('button', { name: '管理分类 核心素材', exact: true })
  await expect.poll(() => manage.evaluate((node) => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height))).toBeGreaterThanOrEqual(44)
  await manage.click()
  const menu = page.getByRole('menu', { name: '核心素材 分类操作', exact: true })
  const rename = menu.getByRole('menuitem', { name: '重命名', exact: true })
  await expect.poll(() => rename.evaluate((node) => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height))).toBeGreaterThanOrEqual(44)
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await expect.poll(() => rename.evaluate((node) => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height))).toBeGreaterThanOrEqual(88)
  const category = categoryRows.first()
  await expect.poll(() => category.evaluate((node) => {
    const copy = node.querySelector('.category-outline-copy')!.getBoundingClientRect()
    const actions = node.querySelector('.category-outline-actions')!.getBoundingClientRect()
    return copy.width >= 26 && actions.top >= copy.bottom
  })).toBe(true)
  await tree.screenshot({ path: info.outputPath('category-touch-large.png') })
  await rename.click()
  await expect(category.getByRole('textbox', { name: '重命名大类 核心素材', exact: true })).toBeFocused()
  const cancel = category.getByRole('button', { name: '取消', exact: true })
  await expect.poll(() => cancel.evaluate((node) => Math.min(node.getBoundingClientRect().width, node.getBoundingClientRect().height))).toBeGreaterThanOrEqual(88)
  await cancel.click()
  await expect(category.getByRole('textbox')).toHaveCount(0)
  await expect(category.locator('.category-outline-label')).toHaveText('核心素材')
})
