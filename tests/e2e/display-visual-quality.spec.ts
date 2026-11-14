import { expect, test, type Page } from '@playwright/test'
import { revealFullscreenControls } from './fullscreen-controls'
import { mockFeedbackApp } from './feedback-fixture'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'

const fixtureValues = [
  '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
  '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
  '问题：如何处理登录失败？\n答案：先检查账号状态，再查看错误日志和请求 ID，最后确认网络和数据库连接。',
  '[2026-06-25 08:00:00] INFO request completed id=abc status=200 duration=18ms',
  '这是一段用于验证长文本展示的内容。它包含多个段落、中文标点、英文 token 和数字 12345，用来检查 reader 模式换行和按钮位置。'.repeat(8),
]

function appData(values = fixtureValues) {
  const items = Array.from({ length: 1200 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: values[index % values.length],
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `visual-${index + 1}`,
    assetCount: 0,
    createdAt: '2026-06-25 00:00:00',
    updatedAt: '2026-06-25 00:00:00',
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
      name: '视觉回归样例库',
      displayConfig: {
        version: 2,
        presetId: 'workflow',
        defaultMode: 'auto',
        preferReaderForLongText: true,
        forceRawWhenLowConfidence: false,
        actionWords: [],
        resultWords: [],
        fieldLabels: ['编号', '模块', '动作', '结果'],
        fieldMappings: [{ index: 0, label: '编号' }, { index: 1, label: '模块' }],
        templates: {},
        reader: { fontScale: 'standard', lineHeight: 'standard', highlightKeywords: ['风险', '答案'] },
        featureFlags: { diagnostics: false, visualScoring: true, worker: false, safeRenderer: true },
      },
      createdAt: '2026-06-25 00:00:00',
      updatedAt: '2026-06-25 00:00:00',
      itemCount: items.length,
    }],
    activeGroupId: 1,
    items,
    history: [],
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: '2026-06-25 00:00:00', updatedAt: '2026-06-25 00:00:00', itemCount: 0 }],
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

async function mockApp(page: Page, values = fixtureValues) {
  const data = appData(values)
  // 共用应用壳接口桩，避免新增后台请求落入真实服务并使模拟会话失效。
  await mockFeedbackApp(page.context(), { data })
  const diagnostics = {
    inputCount: data.items.length,
    disabledCount: 0,
    emptyValueCount: 0,
    zeroWeightCount: 0,
    groupRatioExcludedCount: 0,
    previousExcludedCount: 0,
    fairnessExcludedCount: 0,
    effectiveCandidateCount: data.items.length,
    uniqueCandidateCount: data.items.length,
  }
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/load_material_page', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: data.items, total: data.items.length, limit: data.items.length, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/load_config_templates', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_open_capabilities', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ settings: { webhook: { enabled: false, url: '', secret: '', events: [] } } }) }),
  )
  for (const command of ['list_import_sessions', 'load_recycle_bin', 'load_operation_journal']) {
    await page.route(`**/api/${command}`, (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
    )
  }
  await page.route('**/api/save_app_settings', (route) => {
    data.settings = { ...data.settings, ...route.request().postDataJSON().settings }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  await page.route('**/api/generate_random_selection', async (route) => {
    const body = (() => {
      try {
        return route.request().postDataJSON() as { rule?: { count?: number } }
      } catch {
        return {}
      }
    })()
    const count = Math.max(1, Math.min(1000, Number(body.rule?.count ?? 1000)))
    const selections = Array.from({ length: count }, (_, index) => {
      const item = data.items[index % data.items.length]
      return {
        id: item.id,
        groupId: item.groupId,
        uniqueKey: item.contentHash,
        value: item.value,
        weight: item.weight,
        item,
        baseWeight: item.weight,
        effectiveWeight: item.weight,
        fairnessMultiplier: 1,
      }
    })
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        selections,
        values: selections.map((selection) => selection.value),
        itemIds: selections.map((selection) => selection.id),
        meta: {
          algorithm: 'fixture',
          generatedAt: '2026-06-25 00:00:00',
          engine: 'server',
          rng: 'seeded',
          allowRepeat: true,
          weightMode: 'itemWeight',
          fairnessMode: 'off',
          excludeScope: 'material',
          mixedMode: false,
          candidateCount: data.items.length,
          uniqueCandidateCount: data.items.length,
          sourceGroupCount: 1,
          seed: 'visual-regression',
          excludePreviousResult: false,
          poolHash: 'fixture',
          poolSnapshot: { sampleSize: data.items.length, truncatedCount: 0, totalEffectiveWeight: data.items.length, items: [] },
          diagnostics,
        },
        diagnostics,
      }),
    })
  })
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: 'null' }),
  )
}

async function openGenerator(page: Page, values = fixtureValues) {
  await mockApp(page, values)
  await page.goto('/')
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })
  const generatorNavButton = page.locator('[data-workspace-module="generator"]')
  if (await generatorNavButton.isVisible({ timeout: 5000 }).catch(() => false)) {
    await generatorNavButton.click()
  } else {
    await page.locator('.mobile-nav').getByRole('button', { name: '生成' }).click()
  }
  await dismissGenerationNavigationScope(page)
  const inspector = page.locator('.module-inspector-generator')
  if (!(await inspector.isVisible())) {
    const trigger = page.getByRole('button', { name: '打开检查器', exact: true })
    if (await trigger.isVisible()) await trigger.click()
    else {
      await page.getByRole('button', { name: '更多操作', exact: true }).click()
      await page.locator('.topbar-more-menu').getByRole('button', { name: '检查器', exact: true }).click()
    }
  }
  await expect(page.locator('.module-inspector-generator')).toBeVisible()
}

async function configureDeterministicGeneration(page: Page) {
  const generatorInspector = page.locator('.module-inspector-generator')
  await page.getByTestId('generation-count').fill('1000')
  await generatorInspector.getByTestId('generation-advanced-toggle').click()
  await generatorInspector.getByTestId('generation-fixed-seed').fill('visual-regression')
  await generatorInspector.getByRole('button', { name: '关闭检查器', exact: true }).click()
  await expect(generatorInspector).toBeHidden()
}

async function submitGeneration(page: Page) {
  await page.getByTestId('generation-submit').click()
}

async function waitForGeneratedResults(page: Page) {
  const results = page.getByTestId('generation-results')
  await expect(results.locator('.media-result-box')).toBeVisible()
  await expect(page.locator('.result-row-editor')).toHaveCount(0)
  for (let index = 0; index < 6; index += 1) {
    const loadMore = page.getByRole('button', { name: /继续加载/ })
    if (!(await loadMore.isVisible())) break
    await loadMore.click()
  }
}

async function openFullscreenResults(page: Page) {
  const noticeClose = page.locator('.system-status-notice').getByTitle('关闭')
  if (await noticeClose.isVisible().catch(() => false)) {
    // 通知可能在检查后自动消失；只容忍这一次关闭与定时消失的竞争。
    await noticeClose.click({ timeout: 1000 }).catch(() => undefined)
    await expect(noticeClose).toBeHidden()
  }
  await page.getByTestId('generation-fullscreen').click()
  await expect(page.locator('.result-fullscreen-panel')).toBeVisible()
}

async function generateLargeResult(page: Page) {
  await openGenerator(page)
  await configureDeterministicGeneration(page)
  await submitGeneration(page)
  await waitForGeneratedResults(page)
}

test('result row editor opens only on demand', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await generateLargeResult(page)
  const results = page.getByTestId('generation-results')
  await results.getByRole('button', { name: '更多结果操作' }).click()
  const actions = page.getByRole('dialog', { name: '结果操作', exact: true })
  await actions.getByRole('button', { name: /^查看原文与诊断/ }).click()
  await page.getByRole('dialog', { name: '查看原文与诊断', exact: true }).getByRole('button', { name: '编辑结果', exact: true }).click()
  await expect(page.locator('.result-row-editor')).toBeVisible()
})

test('secondary result actions stay quiet but remain keyboard reachable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await generateLargeResult(page)
  const firstCard = page.locator('.media-result-card').first()
  const actions = firstCard.locator('.display-card-menu-anchor')
  const quietAtRest = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)
  await expect(actions).toHaveCSS('opacity', quietAtRest ? '0' : '1')
  await actions.getByRole('button', { name: '第 1 条结果更多操作' }).focus()
  await expect(actions).toHaveCSS('opacity', '1')
})

test('plain text results use reading typography without nested control surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await generateLargeResult(page)

  const readingText = page.locator('.media-result-card:not(.kind-code) .display-summary').first()
  await expect(readingText).toBeVisible()
  await expect(readingText).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(readingText).toHaveCSS('padding-left', '0px')
  await expect(page.locator('.result-source')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
})

test('fullscreen keeps large result streams virtualized', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await generateLargeResult(page)
  await openFullscreenResults(page)

  const grid = page.locator('.result-fullscreen .media-result-grid')
  const stream = page.locator('.result-fullscreen-stream')
  await expect(grid).toHaveClass(/virtualized/)
  await expect(grid.locator('.result-virtual-row').first()).toBeVisible()
  const renderedCards = grid.locator('.media-result-card')
  await expect(renderedCards.first()).toBeVisible()
  expect(await renderedCards.count()).toBeLessThan(60)
  expect(await grid.locator('.result-virtual-spacer').count()).toBeGreaterThan(0)
  await expect(grid.locator('.media-result-card-meta > span').first()).toHaveText('1')
  const readingText = grid.locator('.media-result-card:not(.kind-code) .display-raw-text').first()
  await expect(readingText).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(grid.locator('.result-expand-button')).toHaveCount(0)
  const fullText = await grid.locator('.display-raw-text').allTextContents()
  expect(fullText.every((text) => fixtureValues.includes(text))).toBe(true)
  expect((await renderedCards.first().boundingBox())!.width).toBeGreaterThan(300)
  await page.screenshot({ path: testInfo.outputPath('full-content-mobile.png') })
  const initialGeometry = await stream.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { left: rect.left, width: rect.width }
  })
  await page.locator('.result-fullscreen-stream').evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect.poll(async () => Number(await grid.locator('.media-result-card-meta > span').first().textContent())).toBeGreaterThan(10)
  expect(await renderedCards.count()).toBeLessThan(60)
  const settledGeometry = await stream.evaluate(async (element) => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const rect = element.getBoundingClientRect()
    return { left: rect.left, width: rect.width, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }
  })
  const geometryMessage = JSON.stringify({ initialGeometry, settledGeometry })
  expect(Math.abs(settledGeometry.left - initialGeometry.left), geometryMessage).toBeLessThanOrEqual(1)
  expect(Math.abs(settledGeometry.width - initialGeometry.width), geometryMessage).toBeLessThanOrEqual(1)
  expect(settledGeometry.scrollWidth).toBeLessThanOrEqual(settledGeometry.clientWidth + 1)
})

test('fullscreen marks are immediate, ordered and cleared after closing', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 2560, height: 980 })
  await openGenerator(page, ['1', '2', '3'])
  await page.getByTestId('generation-count').fill('120')
  await page.locator('.module-inspector-generator').getByRole('button', { name: '关闭检查器', exact: true }).click()
  await submitGeneration(page)
  await waitForGeneratedResults(page)
  await openFullscreenResults(page)
  const fullscreen = page.locator('.result-fullscreen')
  const layout = fullscreen.getByRole('combobox', { name: '每行展示数量', exact: true })
  await revealFullscreenControls(page)
  await layout.selectOption('50')
  const cards = fullscreen.locator('.media-result-card')
  const marks = fullscreen.locator('.result-mark-toggle')
  await cards.nth(2).locator('.display-body-clamp-measure').click()
  await expect(marks.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('1')
  await page.keyboard.press('1')
  await page.keyboard.press('1')
  // 点击已标记的第 3 条不会被键盘重复占用，第三次按键应到第 4 条。
  await expect(marks.nth(3)).toHaveAttribute('aria-pressed', 'true')
  await expect(fullscreen.locator('.result-mark-toggle[aria-pressed="true"]')).toHaveCount(4)
  await marks.nth(0).click()
  await expect(marks.nth(0)).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('1')
  await expect(marks.nth(0)).toHaveAttribute('aria-pressed', 'true')
  // 选择框使用数字时不触发全屏快捷键。
  await layout.focus()
  await page.keyboard.press('1')
  await expect(fullscreen.locator('.result-mark-toggle[aria-pressed="true"]')).toHaveCount(4)
  await cards.nth(0).locator('.display-body-clamp-measure').click()
  await expect(marks.nth(0)).toHaveAttribute('aria-pressed', 'false')
  const box = await cards.first().boundingBox()
  expect(box!.height).toBeLessThan(180)
  await page.screenshot({ path: testInfo.outputPath('compact-result-marks.png') })
  // 截图可能跨过工具栏自动隐藏时间；用真实交互唤醒后再切换布局。
  await revealFullscreenControls(page)
  // 虚拟行卸载后标记仍属于本次全屏，回滚时恢复；关闭后才清空。
  await layout.selectOption('compact')
  await page.setViewportSize({ width: 640, height: 800 })
  const stream = fullscreen.locator('.result-fullscreen-stream')
  // 缩窗后的列数由 ResizeObserver 重算；先等窄屏虚拟行和滚动范围就绪再滚到底。
  await expect.poll(() => stream.evaluate((element) => {
    const rendered = element.querySelectorAll('.media-result-card').length
    return rendered > 0 && rendered < 120 && element.scrollHeight > element.clientHeight
  })).toBe(true)
  await stream.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(fullscreen.locator('[data-result-mark-index="119"]')).toBeVisible()
  await expect(fullscreen.locator('[data-result-mark-index="1"]')).toHaveCount(0)
  await stream.evaluate((element) => { element.scrollTop = 0 })
  await expect(fullscreen.locator('[data-result-mark-index="1"] .result-mark-toggle')).toHaveAttribute('aria-pressed', 'true')
  await fullscreen.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(fullscreen).toHaveCount(0)
  await openFullscreenResults(page)
  await expect(fullscreen.locator('.result-mark-toggle[aria-pressed="true"]')).toHaveCount(0)
  await expect(fullscreen.locator('.result-mark-toggle')).not.toHaveCount(0)
})

for (const count of [24, 120]) {
  test(`compact fullscreen fills the available width with ${count} results`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 5080, height: 980 })
    // 两行短文本同时覆盖正文间距，避免单行被标题去重后只剩元信息。
    await openGenerator(page, ['7\n8'])
    await page.getByTestId('generation-count').fill(String(count))
    await page.locator('.module-inspector-generator').getByRole('button', { name: '关闭检查器', exact: true }).click()
    await submitGeneration(page)
    await waitForGeneratedResults(page)
    await openFullscreenResults(page)

    const fullscreen = page.locator('.result-fullscreen')
    const more = fullscreen.getByRole('button', { name: '更多结果操作', exact: true })
    const grid = fullscreen.locator('.media-result-grid')
    const rowLayout = fullscreen.getByRole('combobox', { name: '每行展示数量', exact: true })
    // 初次打开即为每行 40 个；紧凑选项实际切换密度，不再回退旧标准设置。
    await expect(rowLayout).toHaveValue('40')
    await expect(grid).toHaveClass(/compact/)
    await expect(grid).toHaveClass(/mode-card/)
    await expect(grid.locator('.result-expand-button')).toHaveCount(0)
    await expect(grid.locator('.display-raw-text').first()).toHaveText('7\n8')
    if (count > 30) {
      await page.setViewportSize({ width: 1920, height: 980 })
      await page.screenshot({ path: testInfo.outputPath('default-40-desktop.png') })
      await revealFullscreenControls(page)
      await more.click()
      await page.screenshot({ path: testInfo.outputPath('display-settings-menu.png') })
      await revealFullscreenControls(page)
      await more.click()
      await page.setViewportSize({ width: 5080, height: 980 })
    }
    await revealFullscreenControls(page)
    await rowLayout.selectOption('10')
    await expect(grid).toHaveClass(/compact/)
    await expect(grid).toHaveClass(/mode-card/)
    await rowLayout.selectOption('compact')
    await expect(grid).toHaveClass(/compact/)
    const stream = fullscreen.locator('.result-fullscreen-stream')
    await expect(grid).toHaveClass(/compact/)
    await expect(grid).toHaveClass(/mode-card/)
    await expect(grid.locator('.result-expand-button')).toHaveCount(0)
    await expect(grid.locator('.display-raw-text').first()).toHaveText('7\n8')
    if (count > 30) await expect(grid).toHaveClass(/virtualized/)
    else await expect(grid).not.toHaveClass(/virtualized/)

    const geometry = () => stream.evaluate((element) => {
      const cards = [...element.querySelectorAll<HTMLElement>('.media-result-card')]
      const first = cards[0]?.getBoundingClientRect()
      const body = element.parentElement!
      const style = getComputedStyle(body)
      return {
        width: element.getBoundingClientRect().width,
        availableWidth: body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        columns: cards.filter((card) => Math.abs(card.getBoundingClientRect().top - (first?.top ?? 0)) < 1).length,
        overflow: element.scrollWidth - element.clientWidth,
        cardMinWidth: cards[0] ? parseFloat(getComputedStyle(cards[0]).minWidth) || 0 : 0,
        gap: cards[0]?.parentElement ? parseFloat(getComputedStyle(cards[0].parentElement).columnGap) || 0 : 0,
      }
    })
    const expectFilledStage = async () => {
      await expect.poll(async () => {
        const { width, availableWidth } = await geometry()
        return Math.abs(width - availableWidth)
      }).toBeLessThanOrEqual(1)
      await expect.poll(async () => {
        const { columns, availableWidth, cardMinWidth, gap } = await geometry()
        return columns - Math.min(count, Math.max(1, Math.floor((availableWidth + gap) / (Math.max(96, cardMinWidth) + gap))))
      }).toBe(0)
      await expect.poll(async () => (await geometry()).overflow).toBeLessThanOrEqual(1)
    }
    await expectFilledStage()
    await expect(rowLayout).toHaveValue('compact')
    await expect(rowLayout.locator('option')).toHaveText(['自适应', '紧凑', '一行 10 个', '一行 20 个', '一行 30 个', '一行 40 个', '一行 50 个'])
    // 同时验证普通网格和虚拟行；不足一整行时仍保留所选列数，不拉伸末行。
    for (const columns of [10, 20, 30, 40, 50]) {
      await rowLayout.selectOption(String(columns))
      await expect.poll(async () => (await geometry()).columns).toBe(Math.min(count, columns))
      const row = count > 30 ? grid.locator('.result-virtual-row').first() : grid
      await expect.poll(async () => row.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(columns)
      await expect.poll(async () => (await geometry()).overflow).toBeLessThanOrEqual(1)
      await expect(grid.locator('.result-expand-button')).toHaveCount(0)
      await expect(grid.locator('.display-raw-text').first()).toHaveText('7\n8')
    }
    await page.screenshot({ path: testInfo.outputPath('fixed-50-columns.png') })
    // 列数同时受正文与标记按钮触控宽度保护，不能沿用未加标记前的 36px 最小卡宽。
    await page.setViewportSize({ width: 2560, height: 980 })
    await expect.poll(async () => {
      const { columns, availableWidth, cardMinWidth, gap } = await geometry()
      return columns - Math.min(count, 50, Math.max(1, Math.floor((availableWidth + gap) / (Math.max(36, cardMinWidth) + gap))))
    }).toBe(0)
    await expect.poll(async () => grid.locator('.media-result-card').evaluateAll((cards) => cards.every((card) => {
      const index = card.querySelector<HTMLElement>('.media-result-card-meta > span:first-child')!
      const body = card.querySelector<HTMLElement>('.display-body-clamp-measure')!
      const indexBox = index.getBoundingClientRect()
      const bodyBox = body.getBoundingClientRect()
      const text = document.createRange()
      text.selectNodeContents(index)
      const textBox = text.getBoundingClientRect()
      return textBox.width <= indexBox.width + 1
        && Math.abs((indexBox.left + indexBox.right - bodyBox.left - bodyBox.right) / 2) <= 1
        && getComputedStyle(body).textAlign === 'center'
    }))).toBe(true)
    await expect.poll(async () => (await geometry()).overflow).toBeLessThanOrEqual(1)
    await page.screenshot({ path: testInfo.outputPath('fixed-50-aligned.png') })
    await page.setViewportSize({ width: 5080, height: 980 })
    await rowLayout.selectOption('compact')
    await expectFilledStage()
    const wideColumns = (await geometry()).columns
    expect(wideColumns).toBeGreaterThan(3)
    const body = grid.locator('.compact-content pre').first()
    await expect(body).toHaveCSS('margin-top', '0px')
    await expect(body).toHaveCSS('margin-bottom', '0px')

    await page.setViewportSize({ width: 2560, height: 980 })
    await expectFilledStage()
    expect((await geometry()).columns).toBeLessThan(wideColumns)
    expect((await geometry()).columns).toBeGreaterThan(3)
    // 短内容随正文自然增高，不再按卡片宽度撑出整屏留白。
    const compactBox = await grid.locator('.media-result-card').first().boundingBox()
    expect(compactBox!.width).toBeLessThanOrEqual(120)
    expect(compactBox!.height).toBeLessThanOrEqual(180)
    await expect(grid.locator('.media-result-card').first()).toHaveCSS('aspect-ratio', 'auto')
    await page.screenshot({ path: testInfo.outputPath('compact-desktop.png') })
    await page.setViewportSize({ width: 5080, height: 980 })
    await expectFilledStage()
    await expect.poll(async () => (await geometry()).columns).toBe(wideColumns)

    if (count > 30) {
      // 超宽布局已验证；窄屏逐屏遍历降低浏览器合成成本，也覆盖跨断点重排行为。
      await page.setViewportSize({ width: 640, height: 800 })
      await expect.poll(async () => (await geometry()).columns).toBeLessThan(wideColumns)
      expect(await grid.locator('.media-result-card').count()).toBeLessThan(count)
    }
    // 逐屏收集序号，同时驱动自动加载，避免只验证最后一项而漏掉中间虚拟行。
    const seen = await stream.evaluate(async (element, count) => {
      const seen = new Set<number>()
      const started = performance.now()
      while (seen.size < count && performance.now() - started < 10_000) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        element.querySelectorAll('.media-result-card-meta > span:first-child')
          .forEach((node) => seen.add(Number(node.textContent)))
        element.scrollTop += element.clientHeight * 0.6
      }
      return [...seen].sort((left, right) => left - right)
    }, count)
    expect(seen).toEqual(Array.from({ length: count }, (_, index) => index + 1))
    await stream.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await expect(grid.locator('.media-result-card-meta > span:first-child').last()).toHaveText(String(count))
    await expect.poll(async () => (await geometry()).overflow).toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 390, height: 844 })
    await expectFilledStage()
    await expect.poll(async () => (await geometry()).columns).toBe(3)
    await page.screenshot({ path: testInfo.outputPath('compact-mobile.png') })
    await rowLayout.selectOption('40')
    await expect.poll(async () => {
      const { columns, availableWidth, cardMinWidth, gap } = await geometry()
      return columns - Math.min(count, 40, Math.max(1, Math.floor((availableWidth + gap) / (Math.max(36, cardMinWidth) + gap))))
    }).toBe(0)
    await expect.poll(async () => (await geometry()).overflow).toBeLessThanOrEqual(1)
    await rowLayout.selectOption('compact')
    if (count > 30) {
      await revealFullscreenControls(page)
      await more.click()
      await fullscreen.getByRole('radio', { name: '标准', exact: true }).click()
      await revealFullscreenControls(page)
      await more.click()
      await expect(grid).toHaveClass(/standard/)
      await expect(grid).toHaveClass(/mode-card/)
      await page.setViewportSize({ width: 5080, height: 980 })
      await expect.poll(async () => {
        const { width, availableWidth } = await geometry()
        return Math.abs(width - availableWidth)
      }).toBeLessThanOrEqual(1)
      expect((await grid.locator('.media-result-card').first().boundingBox())!.height).toBeLessThan(240)
    }
    // 四种密度只调整排版，均直接显示完整原文，不恢复展开/收起入口。
    for (const density of ['舒适', '标准', '演示']) {
      await revealFullscreenControls(page)
      await more.click()
      await fullscreen.getByRole('radio', { name: density, exact: true }).click()
      await revealFullscreenControls(page)
      await more.click()
      await expect(grid.locator('.result-expand-button')).toHaveCount(0)
      await expect(grid.locator('.display-raw-text').first()).toHaveText('7\n8')
    }
  })
}

test('cancelling during history save keeps results and stops downstream requests', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openGenerator(page)

  let releaseSave = () => {}
  let markSaveStarted = () => {}
  const saveRelease = new Promise<void>((resolve) => { releaseSave = resolve })
  const saveStarted = new Promise<void>((resolve) => { markSaveStarted = resolve })
  let historyDetailRequests = 0
  await page.unroute('**/api/save_generation_history')
  await page.route('**/api/save_generation_history', async (route) => {
    markSaveStarted()
    await saveRelease
    await route.abort('aborted')
  })
  await page.unroute('**/api/load_history_detail')
  await page.route('**/api/load_history_detail', (route) => {
    historyDetailRequests += 1
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) })
  })

  const inspector = page.locator('.module-inspector-generator')
  await page.getByTestId('generation-count').fill('12')
  await inspector.getByRole('button', { name: '关闭检查器', exact: true }).click()
  await submitGeneration(page)
  await saveStarted
  await page.locator('.generation-progress').getByRole('button', { name: '取消' }).click()
  releaseSave()

  await expect(page.locator('.generation-progress')).toHaveCount(0)
  await expect(page.getByTestId('generation-results').locator('.media-result-box')).toBeVisible()
  const notice = page.locator('.system-status-notice')
  await expect(notice).toContainText('已停止后续请求')
  const [noticeBox, contextBox] = await Promise.all([
    notice.boundingBox(),
    page.locator('.topbar-context').boundingBox(),
  ])
  expect(noticeBox && contextBox && (
    noticeBox.x + noticeBox.width <= contextBox.x
    || contextBox.x + contextBox.width <= noticeBox.x
    || noticeBox.y + noticeBox.height <= contextBox.y
    || contextBox.y + contextBox.height <= noticeBox.y
  )).toBe(true)
  expect(historyDetailRequests).toBe(0)
})

test('fullscreen result order does not create a featured first card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await generateLargeResult(page)
  await openFullscreenResults(page)

  const hierarchy = await page.locator('.result-fullscreen-panel').evaluate((panel) => {
    const cards = [...panel.querySelectorAll<HTMLElement>('.media-result-card')].slice(0, 2)
    return cards.map((card) => {
      const rect = card.getBoundingClientRect()
      const style = getComputedStyle(card)
      return {
        background: style.backgroundColor,
        border: style.borderColor,
        gridColumn: style.gridColumn,
        top: Math.round(rect.top),
        width: Math.round(rect.width),
      }
    })
  })

  expect(hierarchy).toHaveLength(2)
  expect({ ...hierarchy[0], top: 0 }).toEqual({ ...hierarchy[1], top: 0 })
  expect(hierarchy[1].top).toBeGreaterThanOrEqual(hierarchy[0].top)
})

test.describe('display visual quality gate', () => {
  for (const viewport of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    test(`${viewport.name} layout has no obvious visual regressions`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport)
      await generateLargeResult(page)

      const resultBox = page.locator('.media-result-box')
      const quietAtRest = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)
      await expect(page.locator('.media-result-card .display-card-menu-anchor').first()).toHaveCSS(
        'opacity',
        viewport.name === 'mobile' || !quietAtRest ? '1' : '0',
      )
      await testInfo.attach(`display-${viewport.name}.png`, {
        body: await resultBox.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      })

      const report = await page.locator('.media-result-box').evaluate((root) => {
        const issues: string[] = []
        const cards = [...root.querySelectorAll<HTMLElement>('.media-result-card')]
        const rootRect = root.getBoundingClientRect()
        const domNodeCount = root.querySelectorAll('*').length
        if (!cards.length) issues.push('no result cards rendered')
        if (rootRect.height < 240) issues.push(`result area height too small: ${Math.round(rootRect.height)}`)
        if (domNodeCount > 2600) issues.push(`too many DOM nodes: ${domNodeCount}`)
        cards.forEach((card, index) => {
          const rect = card.getBoundingClientRect()
          if (rect.right > rootRect.right + 2) issues.push(`card ${index} overflows horizontally`)
          if (rect.height > 900) issues.push(`card ${index} height too large: ${Math.round(rect.height)}`)
          if (card.scrollWidth > card.clientWidth + 2) issues.push(`card ${index} has horizontal scroll overflow`)
          const contentRect = card.querySelector<HTMLElement>('.media-result-content')?.getBoundingClientRect()
          if (contentRect && contentRect.width < rect.width * 0.65) issues.push(`card ${index} content width collapsed: ${Math.round(contentRect.width)}/${Math.round(rect.width)}`)
          const hasVisibleContent = Boolean(card.querySelector('strong, pre, .display-summary, .display-field-table, .display-field-list'))
          if (!hasVisibleContent) issues.push(`card ${index} has no visible content`)
        })
        const hiddenImportantButtons = [...root.querySelectorAll<HTMLElement>('.result-expand-button, .display-card-menu-anchor > .native-popover-anchor > button')]
          .filter((button) => {
            const rect = button.getBoundingClientRect()
            return rect.width < 4 || rect.height < 4 || rect.right < rootRect.left || rect.left > rootRect.right
          })
        if (hiddenImportantButtons.length) issues.push(`hidden important buttons: ${hiddenImportantButtons.length}`)
        return { issues, cardCount: cards.length, domNodeCount }
      })

      expect(report.issues).toEqual([])
      expect(report.cardCount).toBeGreaterThan(0)

      if (viewport.name === 'mobile') {
        await openFullscreenResults(page)
        const toolbarIssues = await page.locator('.result-fullscreen-toolbar').evaluate((toolbar) => {
          const issues: string[] = []
          const toolbarRect = toolbar.getBoundingClientRect()
          const panel = toolbar.closest<HTMLElement>('.result-fullscreen-panel')
          const panelRect = panel?.getBoundingClientRect()
          if (!panelRect) return ['fullscreen panel missing']
          if (toolbar.scrollWidth > toolbar.clientWidth + 1) issues.push('fullscreen toolbar requires horizontal scrolling')
          if (toolbar.querySelectorAll(':scope > button, :scope > .result-fullscreen-more-anchor').length > 3) issues.push('fullscreen exposes more than three default controls')
          for (const [index, control] of [...toolbar.querySelectorAll<HTMLElement>('button, select')].entries()) {
            const rect = control.getBoundingClientRect()
            if (rect.left < panelRect.left - 1 || rect.right > panelRect.right + 1) issues.push(`toolbar control ${index} is clipped`)
            if (rect.top < toolbarRect.top - 1 || rect.bottom > toolbarRect.bottom + 1) issues.push(`toolbar control ${index} escapes toolbar bounds`)
          }
          const card = panel?.querySelector<HTMLElement>('.media-result-card')
          const content = card?.querySelector<HTMLElement>('.media-result-content')
          if (card && content && content.getBoundingClientRect().width < card.getBoundingClientRect().width * 0.65) issues.push('fullscreen result content width collapsed')
          // 触屏常显的操作按钮不能覆盖正文首行，图片和长文本卡片共用这一边界。
          for (const [index, result] of [...panel!.querySelectorAll<HTMLElement>('.media-result-card')].entries()) {
            const action = result.querySelector<HTMLElement>('.display-card-menu-anchor button')?.getBoundingClientRect()
            const body = result.querySelector<HTMLElement>('.display-body-clamp-measure')?.getBoundingClientRect()
            if (action && body && action.bottom > body.top + 1 && action.top < body.bottom && action.left < body.right && action.right > body.left) issues.push(`fullscreen card ${index} action covers body: ${action.bottom} > ${body.top}`)
          }
          return issues
        })
        expect(toolbarIssues).toEqual([])
      }
    })
  }
})

test.describe('display screenshot regression', () => {
  for (const viewport of [
    { name: 'desktop-wide', width: 1440, height: 900 },
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    test(`${viewport.name} result area matches baseline`, async ({ page, browserName }, testInfo) => {
      test.skip(process.env.DISPLAY_SCREENSHOT !== '1' || !['chromium', 'webkit'].includes(browserName) || testInfo.project.use.isMobile, 'set DISPLAY_SCREENSHOT=1 and use Chromium or desktop WebKit')
      await page.setViewportSize(viewport)
      await generateLargeResult(page)
      await page.addStyleTag({
        content: `
          *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
          .media-result-box { scrollbar-width: none; }
          .media-result-box::-webkit-scrollbar { display: none; }
          .result-fullscreen.controls-hidden .result-fullscreen-header { opacity: 1 !important; pointer-events: auto !important; }
        `,
      })
      const engineSuffix = browserName === 'webkit' ? '-webkit' : ''
      await expect(page.locator('.media-result-box')).toHaveScreenshot(`display-${viewport.name}${engineSuffix}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.02,
      })

      await openFullscreenResults(page)
      await expect(page.locator('.result-fullscreen .media-result-card-meta > span').first()).toHaveText('1')
      // Headless Chromium needs one compositor frame window after the large virtual list mounts.
      await page.waitForTimeout(900)
      await expect(page.locator('.result-fullscreen-panel')).toHaveScreenshot(`display-fullscreen-${viewport.name}${engineSuffix}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.02,
        timeout: 15_000,
      })
    })
  }
})

test.describe('mobile result interaction regression', () => {
  test.use({ hasTouch: true })

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await openGenerator(page)
    await page.getByTestId('generation-count').fill('5')
    await page.getByRole('button', { name: '关闭检查器', exact: true }).click()
    await submitGeneration(page)
    await expect(page.getByTestId('generation-results').locator('.media-result-box')).toBeVisible()
  })

  test('touch result menu opens the editor before focus dismissal', async ({ page }) => {
    const results = page.getByTestId('generation-results')
    await results.getByRole('button', { name: '更多结果操作', exact: true }).tap()
    const actions = page.getByRole('dialog', { name: '结果操作', exact: true })
    await actions.getByRole('button', { name: /^查看原文与诊断/ }).tap()
    await page.getByRole('dialog', { name: '查看原文与诊断', exact: true }).getByRole('button', { name: '编辑结果', exact: true }).tap()
    await expect(page.locator('.result-row-editor')).toBeVisible()
  })

  test('touch fullscreen menu opens the background library', async ({ page }) => {
    // 背景库响应保持最小真实结构，避免无关接口错误遮住触摸入口。
    await page.route('**/api/list_background_assets', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: [], total: 0, limit: 80, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }),
    }))
    await openFullscreenResults(page)
    const preview = page.getByRole('dialog', { name: '结果预览', exact: true })
    await revealFullscreenControls(page)
    await preview.getByRole('button', { name: '更多结果操作', exact: true }).tap()
    await preview.getByRole('button', { name: '背景库', exact: true }).tap()
    await expect(page.locator('.background-library-backdrop')).toBeVisible()
  })

  async function configureClipboard(page: Page, writeSucceeds: boolean, fallbackSucceeds = false) {
    await page.evaluate(({ writeSucceeds, fallbackSucceeds }) => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => writeSucceeds ? Promise.resolve() : Promise.reject(new DOMException('Permission denied', 'NotAllowedError')) },
      })
      document.execCommand = () => fallbackSucceeds
    }, { writeSucceeds, fallbackSucceeds })
  }

  test('copy denial never announces button success', async ({ page }) => {
    await configureClipboard(page, false)
    const results = page.getByTestId('generation-results')
    await results.getByRole('button', { name: '复制', exact: true }).tap()
    await expect(page.getByText('剪贴板拒绝了复制请求', { exact: true })).toBeVisible()
    // 立即检查，不能等待旧版 1.2 秒成功计时器消退后才通过。
    expect(await results.locator('button[aria-label="已复制"]').count()).toBe(0)
  })

  test('copy success is cleared immediately when a new attempt fails and fallback success is preserved', async ({ page }) => {
    const results = page.getByTestId('generation-results')
    await configureClipboard(page, true)
    await results.getByRole('button', { name: '复制', exact: true }).tap()
    await expect(results.locator('button[aria-label="已复制"]')).toHaveCount(1)
    // 成功反馈是独立对话框，先关闭它再继续下一次真实复制。
    await page.getByRole('dialog', { name: '已复制', exact: true }).getByRole('button', { name: '关闭', exact: true }).tap()
    await configureClipboard(page, false)
    await results.getByRole('button', { name: '已复制', exact: true }).tap()
    await expect(page.getByText('剪贴板拒绝了复制请求', { exact: true })).toBeVisible()
    expect(await results.locator('button[aria-label="已复制"]').count()).toBe(0)
    await configureClipboard(page, false, true)
    await results.getByRole('button', { name: '复制', exact: true }).tap()
    await expect(results.locator('button[aria-label="已复制"]')).toHaveCount(1)
  })
})


test('Figma result export uses the actual result range and selected format', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await generateLargeResult(page)
  const results = page.getByTestId('generation-results')
  const count = await results.locator('.result-header strong').first().textContent()
  await results.getByRole('button', { name: '更多结果操作', exact: true }).click()
  await page.getByRole('dialog', { name: '结果操作', exact: true }).getByRole('button', { name: /^导出结果/ }).click()
  const dialog = page.getByRole('dialog', { name: '导出', exact: true })
  await expect(dialog.getByRole('textbox')).toHaveValue(`当前结果 · ${count?.replace(/\s/g, '')}`)
  await dialog.getByRole('combobox', { name: '导出格式' }).selectOption('markdown')
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '导出文件', exact: true }).click()
  expect((await download).suggestedFilename()).toMatch(/\.md$/)
  await expect(dialog).toHaveCount(0)
})
// 工具层与结果舞台保留 24px 公共留白；列数和扩展入口让工具条按内容、触控尺寸增长。
test('fullscreen shared chrome matches Figma desktop geometry', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openGenerator(page, ['先尝试独立复述，再核对遗漏。', '把复习分散到多天，依据回忆情况调整。'])
  await page.getByTestId('generation-count').fill('5')
  await page.locator('.module-inspector-generator').getByRole('button', { name: '关闭检查器', exact: true }).click()
  await submitGeneration(page)
  await waitForGeneratedResults(page)
  await openFullscreenResults(page)
  const root = page.locator('.result-fullscreen')
  const metrics = await root.evaluate((element) => {
    const rect = (selector: string) => {
      const node = element.querySelector<HTMLElement>(selector)!
      const { x, y, width, height } = node.getBoundingClientRect()
      const css = getComputedStyle(node)
      return { x, y, width, height, font: css.fontSize, line: css.lineHeight }
    }
    return { summary: rect('.result-fullscreen-header > div:first-child'), toolbar: rect('.result-fullscreen-toolbar'), stream: rect('.result-fullscreen-stream'), count: rect('.result-fullscreen-header strong'), icons: [...element.querySelectorAll<HTMLElement>('.result-fullscreen-toolbar .native-asset-icon')].map((n) => ({ width: n.getBoundingClientRect().width, height: n.getBoundingClientRect().height, mask: getComputedStyle(n).maskImage })) }
  })
  const coarsePointer = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  await testInfo.attach('fullscreen-chrome-geometry.json', { body: JSON.stringify(metrics), contentType: 'application/json' })
  expect(metrics.summary).toMatchObject({ x: 24, y: 24, width: 110, height: 56 })
  expect(metrics.toolbar).toMatchObject({ y: 24, height: coarsePointer ? 58 : 48 })
  expect(metrics.toolbar.x + metrics.toolbar.width).toBe(1416)
  expect(metrics.toolbar.x).toBeGreaterThan(metrics.summary.x + metrics.summary.width)
  expect(metrics.stream).toMatchObject({ x: 24, y: 24 + Math.max(56, metrics.toolbar.height) + 16, width: 1392 })
  expect(metrics.count).toMatchObject({ font: '16px', line: '22px' })
  expect(metrics.icons).toHaveLength(2)
  expect(metrics.icons.every((icon) => icon.width === 18 && icon.height === 18 && icon.mask.startsWith('url('))).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('fullscreen-desktop.png') })
  await revealFullscreenControls(page)
  await root.getByRole('button', { name: '更多结果操作', exact: true }).click()
  await expect(root.getByRole('button', { name: '背景库', exact: true })).toBeVisible()
  await revealFullscreenControls(page)
  await root.getByRole('button', { name: '更多结果操作', exact: true }).click()
  await root.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(root).toBeHidden()
})