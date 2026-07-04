import { expect, test, type Page } from '@playwright/test'

const fixtureValues = [
  '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
  '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
  '问题：如何处理登录失败？\n答案：先检查账号状态，再查看错误日志和请求 ID，最后确认网络和数据库连接。',
  '[2026-06-25 08:00:00] INFO request completed id=abc status=200 duration=18ms',
  '这是一段用于验证长文本展示的内容。它包含多个段落、中文标点、英文 token 和数字 12345，用来检查 reader 模式换行和按钮位置。'.repeat(8),
]

// 中文注释：是什么：appData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function appData() {
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const items = Array.from({ length: 1200 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: fixtureValues[index % fixtureValues.length],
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

// 中文注释：是什么：mockApp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mockApp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function mockApp(page: Page) {
  const data = appData()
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
  await page.route('**/api/generate_random_selection', async (route) => {
    // 中文注释：是什么：postDataJSONasrulecountnumbercatchreturn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 postDataJSONasrulecountnumbercatchreturn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const body = (() => {
      try {
        return route.request().postDataJSON() as { rule?: { count?: number } }
      } catch {
        return {}
      }
    })()
    const count = Math.max(1, Math.min(1000, Number(body.rule?.count ?? 1000)))
    // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        values: selections.map((selection) => selection.value),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  // 中文注释：是什么：route 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 route 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
}

// 中文注释：是什么：generateLargeResult 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generateLargeResult 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function generateLargeResult(page: Page) {
  await mockApp(page)
  await page.goto('/')
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()
  const generatorNavButton = page.locator('.workspace-module-nav').getByRole('button', { name: /生成/ }).first()
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (await generatorNavButton.isVisible({ timeout: 5000 }).catch(() => false)) {
    await generatorNavButton.click()
  } else {
    await page.locator('.mobile-nav').getByRole('button', { name: '生成' }).click()
  }
  const generatorInspector = page.locator('.module-inspector-generator')
  await expect(generatorInspector).toBeVisible()
  await generatorInspector.getByPlaceholder('留空则每次随机').fill('visual-regression')
  await generatorInspector.getByLabel('生成数量').fill('1000')
  await generatorInspector.locator('.generate-button').click()
  await expect(page.locator('.media-result-box')).toBeVisible()
  for (let index = 0; index < 6; index += 1) {
    const loadMore = page.getByRole('button', { name: /继续加载/ })
    if (!(await loadMore.isVisible())) break
    await loadMore.click()
  }
}

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test.describe('display visual quality gate', () => {
  for (const viewport of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    // 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
    test(`${viewport.name} layout has no obvious visual regressions`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport)
      await generateLargeResult(page)

      const resultBox = page.locator('.media-result-box')
      await testInfo.attach(`display-${viewport.name}.png`, {
        body: await resultBox.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      })

      // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const report = await page.locator('.media-result-box').evaluate((root) => {
        const issues: string[] = []
        const cards = [...root.querySelectorAll<HTMLElement>('.media-result-card')]
        const rootRect = root.getBoundingClientRect()
        const domNodeCount = root.querySelectorAll('*').length
        if (!cards.length) issues.push('no result cards rendered')
        if (domNodeCount > 2600) issues.push(`too many DOM nodes: ${domNodeCount}`)
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        cards.forEach((card, index) => {
          const rect = card.getBoundingClientRect()
          if (rect.right > rootRect.right + 2) issues.push(`card ${index} overflows horizontally`)
          if (rect.height > 900) issues.push(`card ${index} height too large: ${Math.round(rect.height)}`)
          if (card.scrollWidth > card.clientWidth + 2) issues.push(`card ${index} has horizontal scroll overflow`)
          const hasVisibleContent = Boolean(card.querySelector('strong, pre, .display-summary, .display-field-table, .display-field-list'))
          if (!hasVisibleContent) issues.push(`card ${index} has no visible content`)
        })
        const hiddenImportantButtons = [...root.querySelectorAll<HTMLElement>('.result-expand-button, .display-card-tools button')]
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .filter((button) => {
            const rect = button.getBoundingClientRect()
            return rect.width < 4 || rect.height < 4 || rect.right < rootRect.left || rect.left > rootRect.right
          })
        if (hiddenImportantButtons.length) issues.push(`hidden important buttons: ${hiddenImportantButtons.length}`)
        return { issues, cardCount: cards.length, domNodeCount }
      })

      expect(report.issues).toEqual([])
      expect(report.cardCount).toBeGreaterThan(0)
    })
  }
})

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test.describe('display screenshot regression', () => {
  test.skip(process.env.DISPLAY_SCREENSHOT !== '1', 'set DISPLAY_SCREENSHOT=1 to run snapshot regression')

  for (const viewport of [
    { name: 'desktop-wide', width: 1440, height: 900 },
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    // 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
    test(`${viewport.name} result area matches baseline`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await generateLargeResult(page)
      await page.addStyleTag({
        content: `
          *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
          .media-result-box { scrollbar-width: none; }
          .media-result-box::-webkit-scrollbar { display: none; }
        `,
      })
      await expect(page.locator('.media-result-box')).toHaveScreenshot(`display-${viewport.name}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.02,
      })

      // 中文注释：是什么：evaluate 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 evaluate 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      await page.locator('.result-actions').getByTitle('全屏预览').evaluate((button) => {
        (button as HTMLButtonElement).click()
      })
      await expect(page.locator('.result-fullscreen-panel')).toHaveScreenshot(`display-fullscreen-${viewport.name}.png`, {
        animations: 'disabled',
        maxDiffPixelRatio: 0.02,
      })
    })
  }
})
