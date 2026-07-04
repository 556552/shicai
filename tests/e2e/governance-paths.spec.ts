import { expect, test, type Page } from '@playwright/test'

const FIXTURE_DATE = '2026-06-25 00:00:00'

// 中文注释：是什么：baseAppData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 baseAppData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function baseAppData() {
  const items = [
    material(1, '既有素材'),
    material(2, '移动端关键路径素材'),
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
      name: '治理样例库',
      displayConfig: {
        version: 2,
        presetId: 'general',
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
async function mockApp(page: Page, options: { failFirstImport?: boolean } = {}) {
  let data = baseAppData()
  let addItemsAttempts = 0

  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/list_import_sessions', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/save_app_settings', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/import_text_file', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        fileName: 'backup.json',
        content: JSON.stringify({ version: 4, exportedAt: FIXTURE_DATE }),
      }),
    }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_material_page', (route) => {
    const body = route.request().postDataJSON() as { groupId?: number; limit?: number; offset?: number }
    const groupId = Number(body.groupId ?? data.activeGroupId)
    const offset = Math.max(0, Number(body.offset ?? 0))
    const limit = Math.max(1, Number(body.limit ?? data.items.length))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const items = data.items.filter((item) => item.groupId === groupId)
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: items.slice(offset, offset + limit),
        total: items.length,
        limit,
        offset,
        hasMore: offset + limit < items.length,
      }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_items_for_groups', (route) => {
    const body = route.request().postDataJSON() as { groupIds?: number[] }
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const groupIds = new Set(body.groupIds ?? [data.activeGroupId].filter((id): id is number => id !== null))
    route.fulfill({
      contentType: 'application/json',
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      body: JSON.stringify(data.items.filter((item) => groupIds.has(item.groupId))),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_history_page', (route) => {
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ items: data.history, total: data.history.length, limit: 100, offset: 0, hasMore: false }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/generate_random_selection', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'fallback to client' }) }),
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
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/add_items', (route) => {
    addItemsAttempts += 1
    if (options.failFirstImport && addItemsAttempts === 1) {
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: '导入写入失败' }) })
      return
    }

    const body = route.request().postDataJSON() as { rawText?: string }
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const values = `${body.rawText ?? ''}`.split(/\r\n|\r|\n/).map((value) => value.trim()).filter(Boolean)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const inserted = values.map((value, index) => material(100 + index, value))
    data = {
      ...data,
      items: [...inserted, ...data.items],
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      groups: data.groups.map((group) => ({
        ...group,
        itemCount: group.itemCount + inserted.length,
        enabledCount: (group.enabledCount ?? group.itemCount) + inserted.length,
      })),
    }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ message: `已新增 ${inserted.length} 条素材`, data }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/restore_backup', (route) => {
    const restoredItem = material(200, '恢复后的素材')
    data = {
      ...baseAppData(),
      groups: [{ ...baseAppData().groups[0], name: '恢复素材库', itemCount: 1, enabledCount: 1 }],
      items: [restoredItem],
    }
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ message: '备份已恢复', data }),
    })
  })
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/ops_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(opsStatus()) }),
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
  await page.route('**/api/list_background_assets', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        items: [],
        total: 0,
        limit: 80,
        offset: 0,
        hasMore: false,
        summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
      }),
    }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }),
  )

  return {
    // 中文注释：是什么：addItemsAttempts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addItemsAttempts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    addItemsAttempts: () => addItemsAttempts,
  }
}

// 中文注释：是什么：openGovernanceApp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openGovernanceApp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function openGovernanceApp(page: Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.workspace, .app-error-fallback').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
}

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('import preview keeps state after failed save and succeeds on retry', async ({ page }) => {
  const api = await mockApp(page, { failFirstImport: true })
  await openGovernanceApp(page)

  await page.getByRole('button', { name: /打开当前库/ }).click()
  const libraryDialog = page.locator('.material-library-dialog')
  await expect(libraryDialog).toBeVisible()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    libraryDialog.getByRole('button', { name: '导入' }).click(),
  ])
  await chooser.setFiles({
    name: 'materials.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('导入新增素材\n既有素材'),
  })

  await expect(page.locator('.import-preview-dialog')).toBeVisible()
  await page.getByRole('button', { name: /确认处理/ }).click()
  await expect(page.getByText('导入写入失败')).toBeVisible()
  await expect(page.locator('.import-preview-dialog')).toBeVisible()

  await page.getByRole('button', { name: /确认处理/ }).click()
  await expect(page.locator('.import-preview-dialog')).toBeHidden()
  expect(api.addItemsAttempts()).toBe(2)
  await expect(page.getByText('导入新增素材').first()).toBeVisible()
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('backup restore confirms overwrite and refreshes app data', async ({ page }) => {
  await mockApp(page)
  await openGovernanceApp(page)

  await page.getByLabel('打开 MySQL 与运维设置').click()
  const settingsDialog = page.getByRole('dialog', { name: /MySQL 与运维设置/ })
  await expect(settingsDialog).toBeVisible()
  await settingsDialog.getByRole('button', { name: /导入恢复/ }).click()
  const restoreDialog = page.locator('.confirm-overlay').filter({ hasText: '覆盖当前数据' })
  await expect(restoreDialog).toContainText('覆盖当前数据')

  const fileChooserPromise = page.waitForEvent('filechooser')
  await restoreDialog.getByRole('button', { name: '确认恢复' }).click()
  const fileChooser = await fileChooserPromise
  const restoreResponse = page.waitForResponse('**/api/restore_backup')
  await fileChooser.setFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 4, exportedAt: FIXTURE_DATE })),
  })
  await restoreResponse

  await page.getByRole('button', { name: '关闭 MySQL 与运维设置' }).click()
  await expect(page.getByText('恢复素材库').first()).toBeVisible()
  await page.locator('.workspace-module-nav').getByRole('button', { name: /素材库/ }).click()
  await page.getByRole('button', { name: /打开当前库/ }).click()
  await expect(page.getByRole('button', { name: '查看素材详情：恢复后的素材' })).toBeVisible()
})

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('mobile viewport can switch to generator and complete generation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockApp(page)
  await openGovernanceApp(page)

  await expect(page.locator('.mobile-nav')).toBeVisible()
  await page.locator('.mobile-nav').getByRole('button', { name: /生成/ }).click()
  await expect(page.locator('.generator-page')).toBeVisible()

  await page.getByPlaceholder('留空则每次随机').fill('mobile-critical')
  await page.locator('.generator-page label').filter({ hasText: '生成数量' }).locator('input').fill('1')
  await page.locator('.generator-page .generate-button').click()
  await expect(page.locator('.generator-workspace-page .result-header strong')).toContainText('1 条')
  await expect(page.locator('.generator-workspace-page .media-result-card').first()).toContainText(/既有素材|移动端关键路径素材/)

  // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const overflowReport = await page.locator('main').evaluate((main) => {
    const viewportWidth = window.innerWidth
    const pageOverflow = main.scrollWidth - main.clientWidth
    const offenders = [main, ...Array.from(main.querySelectorAll<HTMLElement>('*'))]
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((element) => {
        const rect = element.getBoundingClientRect()
        const overflow = Math.max(rect.right - viewportWidth, -rect.left)
        return {
          className: element.className.toString(),
          tagName: element.tagName.toLowerCase(),
          text: element.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) ?? '',
          overflow: Math.round(overflow),
        }
      })
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((item) => item.overflow > 2)
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .sort((left, right) => right.overflow - left.overflow)
      .slice(0, 8)
    return { pageOverflow, offenders }
  })
  expect(overflowReport.pageOverflow, JSON.stringify(overflowReport.offenders)).toBeLessThanOrEqual(2)
})

// 中文注释：是什么：material 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function material(id: number, value: string) {
  return {
    id,
    groupId: 1,
    itemType: 'text',
    title: null,
    value,
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `governance-${id}`,
    assetCount: 0,
    createdAt: FIXTURE_DATE,
    updatedAt: FIXTURE_DATE,
  }
}

// 中文注释：是什么：opsStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 opsStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function opsStatus() {
  return {
    ok: true,
    service: 'random-token-studio',
    startedAt: FIXTURE_DATE,
    time: FIXTURE_DATE,
    uptimeSeconds: 60,
    database: { ok: true, latencyMs: 1, host: '127.0.0.1', database: 'test' },
    disk: { ok: true, freeBytes: 1024 * 1024 * 1024, totalBytes: 2 * 1024 * 1024 * 1024, usedPercent: 50 },
    backup: null,
    backupFiles: [],
    restoreDrills: [],
    alertHistory: [],
    imageStorage: { ok: true, fileCount: 0, totalBytes: 0 },
    displayObservations: {
      ok: true,
      totalCount: 0,
      feedbackCount: 0,
      lowQualityCount: 0,
      averageScore: 0,
      topRiskFlags: [],
      recent: [],
    },
    alerts: [],
    logs: { accessLogPath: '', errorLogPath: '' },
  }
}
