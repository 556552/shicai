import { expect, test, type Page } from '@playwright/test'

const fixtureValues = [
  '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
  '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
  '{"name":"demo","items":[1,2,3]}',
  '这是一段用于验证长文本展示的内容。'.repeat(20),
  '65 公共入口/页面 登录、注册、首页、主门户、SSO、第三方登录、重定向、错误页 登录、退出、跳转、进入首页',
]

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function appData() {
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const items = Array.from({ length: 140 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: fixtureValues[index % fixtureValues.length],
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `fixture-${index + 1}`,
    assetCount: 0,
    createdAt: '2026-06-24 00:00:00',
    updatedAt: '2026-06-24 00:00:00',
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
      name: '展示样例库',
      displayConfig: {
        defaultMode: 'auto',
        preferReaderForLongText: true,
        forceRawWhenLowConfidence: false,
        actionWords: [],
        resultWords: [],
        fieldLabels: [],
      },
      createdAt: '2026-06-24 00:00:00',
      updatedAt: '2026-06-24 00:00:00',
      itemCount: items.length,
      enabledCount: items.length,
    }],
    activeGroupId: 1,
    items,
    materialPage: { total: items.length, limit: 120, offset: 0, hasMore: true },
    history: [],
    historyPage: { total: 0, limit: 100, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: '2026-06-24 00:00:00', updatedAt: '2026-06-24 00:00:00', itemCount: 0 }],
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

// 中文注释：是什么：mockApp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mockApp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mockApp(page: Page) {
  const data = appData()
  const backgroundPage = {
    items: [],
    total: 0,
    limit: 80,
    offset: 0,
    hasMore: false,
    summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
  }
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_material_page', (route) => {
    const body = route.request().postDataJSON() as { limit?: number; offset?: number }
    const limit = Math.max(1, Number(body.limit ?? 120))
    const offset = Math.max(0, Number(body.offset ?? 0))
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: data.items.slice(offset, offset + limit),
        total: data.items.length,
        limit,
        offset,
        hasMore: offset + limit < data.items.length,
      }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_history_page', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_recycle_bin', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_operation_journal', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/ops_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'fixture', startedAt: '2026-06-24 00:00:00', time: '2026-06-24 00:00:00', uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: null }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/list_background_assets', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(backgroundPage) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/save_app_settings', async (route) => {
    const body = route.request().postDataJSON() as { settings?: Record<string, unknown> }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...data, settings: { ...data.settings, ...body.settings } }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/generate_random_selection', (route) => {
    const body = route.request().postDataJSON() as { rule?: { count?: number } }
    const count = Math.max(1, Math.min(100, Number(body.rule?.count ?? 12)))
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const selections = data.items.slice(0, count).map((item) => ({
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
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        selections,
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        values: selections.map((selection) => selection.value),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        itemIds: selections.map((selection) => selection.id),
        diagnostics: {
          inputCount: data.items.length,
          disabledCount: 0,
          emptyValueCount: 0,
          zeroWeightCount: 0,
          groupRatioExcludedCount: 0,
          previousExcludedCount: 0,
          fairnessExcludedCount: 0,
          effectiveCandidateCount: data.items.length,
          uniqueCandidateCount: data.items.length,
        },
        meta: {
          algorithm: 'e2e',
          generatedAt: '2026-06-24 00:00:00',
          engine: 'server',
          rng: 'seeded',
          allowRepeat: true,
          weightMode: 'item',
          fairnessMode: 'off',
          excludeScope: 'itemId',
          mixedMode: false,
          candidateCount: data.items.length,
          uniqueCandidateCount: data.items.length,
          sourceGroupCount: 1,
          seed: 'display-regression',
          poolHash: 'display-engine-pool',
          poolSnapshot: { sampleSize: 0, truncatedCount: 0, totalEffectiveWeight: data.items.length, items: [] },
        },
      }),
    })
  })
}

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('display engine renders robust result modes', async ({ page }) => {
  await mockApp(page)
  // 中文注释：是什么：addInitScript 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addInitScript 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.addInitScript(() => {
    window.localStorage.setItem('random-token-studio-workspace-module', 'generator')
  })
  await page.goto('/')

  const generatorPage = page.locator('.generator-page')
  await expect(generatorPage).toBeVisible()
  await generatorPage.getByPlaceholder('留空则每次随机').fill('display-regression')
  await generatorPage.locator('.generate-button').click()

  const resultBox = page.locator('.media-result-box')
  await expect(resultBox).toBeVisible()
  await expect(resultBox.locator('.media-result-card').first()).toBeVisible()
  await expect(resultBox.locator('.display-field-list, .display-field-table').first()).toBeVisible()

  await page.locator('.result-display-mode select').first().selectOption('raw')
  await expect(resultBox.locator('.display-raw-text').first()).toBeVisible()

  const screenshot = await resultBox.screenshot({ animations: 'disabled' })
  expect(screenshot.length).toBeGreaterThan(1000)

  await page.getByTitle('全屏预览').first().click()
  await expect(page.locator('.result-fullscreen')).toBeVisible()
  await expect(page.locator('.result-fullscreen .media-result-card').first()).toBeVisible()
})
