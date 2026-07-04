import { expect, test, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-06-25 00:00:00'
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII='

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
      assetCount: 1,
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

// 中文注释：是什么：mockApp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mockApp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  await page.route('**/api/access_status', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/load_material_page', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/load_items_for_groups', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  await page.route('**/api/load_history_page', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/list_import_sessions', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_recycle_bin', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_operation_journal', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/ops_status', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'fixture', startedAt: FIXTURE_DATE, time: FIXTURE_DATE, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: null }) }),
  )
  await page.route('**/api/list_background_assets', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(backgroundPage) }),
  )
  await page.route('**/api/pick_background_asset', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }),
  )
  await page.route('**/api/save_app_settings', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/save_generation_history', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  await page.route('**/api/load_history_detail', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  await page.route('**/api/record_display_observation', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  await page.route('**/api/get_material_detail', /* 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (route) => {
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
    const item = data.items.find(/* 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (entry) => entry.id === payload.id) ?? data.items[1]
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
          }]
          : [],
      }),
    })
  })

  return {
    // 中文注释：是什么：detailRequestCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 detailRequestCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    detailRequestCount: () => detailRequests,
  }
}

test('material detail closes from keyboard and overlay, then jumps to edit', /* 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ async ({ page }) => {
  await mockApp(page)
  await page.goto('/')
  await page.getByRole('button', { name: /打开当前库/ }).click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()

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
  await page.locator('.material-detail-dialog').getByRole('button', { name: '编辑' }).click()
  await expect(page.locator('.material-editor-dialog')).toBeVisible()
})

test('material detail retries failed asset loading and reopens from cache', /* 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ async ({ page }) => {
  const api = await mockApp(page, { failFirstDetail: true })
  await page.goto('/')
  await page.getByRole('button', { name: /打开当前库/ }).click()
  await expect(page.locator('.material-library-dialog')).toBeVisible()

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
  const mobileOverflow = await page.locator('.material-detail-dialog').evaluate(/* 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (dialog) => ({
    dialog: dialog.scrollWidth - dialog.clientWidth,
    body: (dialog.querySelector('.material-detail-body') as HTMLElement).scrollWidth -
      (dialog.querySelector('.material-detail-body') as HTMLElement).clientWidth,
  }))
  expect(mobileOverflow.dialog).toBeLessThanOrEqual(2)
  expect(mobileOverflow.body).toBeLessThanOrEqual(2)
})
