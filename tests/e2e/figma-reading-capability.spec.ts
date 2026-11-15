import { expect, test, type Page } from '@playwright/test'

async function mockReadingApp(page: Page, theme: 'light' | 'dark' = 'light') {
  const createdAt = '2026-10-27 10:00:00'
  const item = { id: 1, groupId: 1, itemType: 'text', title: '阅读能力回归', value: '缺少系统朗读能力时，仍应保留素材正文、阅读进度、批注和书签。', tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, contentHash: null, createdAt, updatedAt: createdAt }
  const readingState = { status: 'unread', progress: 0, positionOffset: 0, positionLabel: '', summary: '', reviewQuestions: [], insightsHash: null, lastReadAt: null, completedAt: null, updatedAt: null }
  const data = {
    activeGroupId: 1, dbConfig: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'reading_fixture' },
    status: { ok: true, message: '阅读能力验收' }, categories: [],
    groups: [{ id: 1, name: '阅读样例库', categoryId: null, itemCount: 1, enabledCount: 1, createdAt, updatedAt: createdAt }], items: [item],
    materialPage: { total: 1, limit: 60, offset: 0, hasMore: false },
    history: [], historyPage: { total: 0, limit: 60, offset: 0, hasMore: false }, presets: [], tagStats: [],
    quoteGroups: [{ id: 1, name: '默认语录库', itemCount: 0, createdAt, updatedAt: createdAt }], quoteItems: [],
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { totalPlans: 0, totalReviews: 0, reviewedCount: 0, pendingCount: 0, dueCount: 0, overdueCount: 0, todayDueCount: 0, leechCount: 0, recallRate: 0, completionRate: 0, shouldNotify: false, notificationDate: '', notificationText: '' } },
    settings: { defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines', autoDeduplicate: true, includeIndex: true, resultDisplayMode: 'auto', resultDensity: 'standard', theme, language: 'zh-CN', memoryEnabled: false, memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryMaxDailyReviews: 50, memoryDesiredRetention: 0.9 },
  }
  const progressSaves: Record<string, unknown>[] = []
  await page.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop() ?? ''
    const payload = route.request().method() === 'POST' ? route.request().postDataJSON() as Record<string, unknown> : {}
    let response: unknown = {}
    if (command === 'access_status') response = { required: false, authenticated: true }
    if (command === 'load_app_data' || command === 'save_app_settings') response = data
    if (command === 'load_app_resources') {
      const slices = { materials: { activeGroupId: 1, groups: data.groups, categories: [], items: [item], materialPage: data.materialPage }, settings: { settings: data.settings, presets: [] }, tags: { tagStats: [] }, quotes: { quoteGroups: data.quoteGroups, quoteItems: [], quoteItemsTotal: 0, quoteItemsTruncated: false }, history: { history: [], historyPage: data.historyPage }, memory: { memory: data.memory } }
      response = { resources: slices, versions: Object.fromEntries(Object.keys(slices).map((name) => [name, 1])) }
    }
    if (command === 'load_material_page') response = { items: [item], total: 1, limit: 60, offset: 0, hasMore: false }
    if (command === 'load_items_for_groups') response = [item]
    if (command === 'get_material_detail') response = { item, assets: [] }
    if (command === 'global_search') response = { query: payload.query, total: 8, syntax: { terms: [payload.query], tags: [], kinds: [], typeFilter: null, weight: null }, groups: [{ kind: 'material', label: '素材', count: 8, items: Array.from({ length: 8 }, (_, index) => ({ id: `result-${index}`, kind: 'material', title: `阅读候选 ${index + 1}`, subtitle: '阅读样例库', snippet: item.value, sourceLabel: '素材', targetId: 1, groupId: 1, createdAt, updatedAt: createdAt })) }] }
    if (command === 'save_reading_progress') { progressSaves.push(payload); response = { state: { ...readingState, ...payload } } }
    if (command === 'load_search_index_status') response = { enabled: false, status: 'ready', pendingCount: 0, embedding: { provider: 'disabled' }, rerank: { provider: 'disabled' }, counts: { documents: 0, chunks: 0, embeddings: 0 } }
    if (command === 'get_reading_workspace') response = { itemId: 1, textLength: item.value.length, insightsStale: false, state: readingState, annotations: [] }
    if (['load_material_relations', 'list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command)) response = []
    if (command === 'load_workflow_launcher_state') response = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'off', onboardingVersion: 1 }
    if (['load_history_page', 'load_tag_center', 'load_quote_page'].includes(command)) response = { items: [], tags: [], total: 0, hasMore: false }
    if (command === 'list_background_assets') response = { items: [], total: 0, limit: 60, offset: 0, hasMore: false, summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 } }
    if (command === 'load_feedback_state') response = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(response) })
  })
  return { item, progressSaves, readingState }
}

test('reading remains usable when speech synthesis is unavailable', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    // 在模块初始化前移除浏览器能力，复现受限 WebView 的实际挂载路径。
    let owner: object | null = window
    while (owner) {
      if (Object.prototype.hasOwnProperty.call(owner, 'speechSynthesis')) Reflect.deleteProperty(owner, 'speechSynthesis')
      owner = Object.getPrototypeOf(owner) as object | null
    }
    localStorage.setItem('random-token-studio-workspace-module', 'materials')
  })
  const { item } = await mockReadingApp(page)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  expect(await page.evaluate(() => 'speechSynthesis' in window)).toBe(false)
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  const reader = dialog.getByRole('region', { name: '阅读工作区' })
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  await expect(reader.getByRole('document')).toHaveText(item.value)
  await expect(reader).toContainText('当前系统或浏览器未提供语音合成功能。')
  await expect(reader.getByRole('button', { name: '当前位置书签' })).toBeEnabled()
  await reader.getByRole('button', { name: '只留正文，其余界面退场', exact: true }).click()
  const document = reader.getByRole('document')
  await expect(reader).toHaveClass('reading-workspace is-zen')
  await document.focus()
  // 输入法候选取消和重复键不能退出专注；正常 Escape 只退出一层，保留素材详情。
  await document.dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  await document.dispatchEvent('keydown', { key: 'Escape', keyCode: 229 })
  await document.dispatchEvent('keydown', { key: 'Escape', repeat: true })
  await expect(reader).toHaveClass('reading-workspace is-zen')
  await document.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(reader).toHaveClass('reading-workspace')
  // 普通阅读也不能把输入法取消交给宿主的 Escape 关闭流程。
  await document.dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  await document.dispatchEvent('keydown', { key: 'Escape', keyCode: 229 })
  await expect(dialog).toBeVisible()
  await expect(reader.getByRole('document')).toHaveText(item.value)
  await dialog.getByRole('button', { name: '返回预览', exact: true }).click()
  await expect(reader).toHaveCount(0)
  await expect(dialog.getByRole('radio', { name: '预览', exact: true })).toBeFocused()
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  await expect(reader.getByRole('document')).toHaveText(item.value)
  await reader.getByRole('document').press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(errors).toEqual([])
})

test('reading controls preserve complete content with large text', async ({ page, isMobile }, info) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockReadingApp(page, isMobile ? 'dark' : 'light')
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  const reader = dialog.getByRole('region', { name: '阅读工作区' })
  const note = reader.getByRole('textbox', { name: '批注与书签备注', exact: true })
  for (const size of [16, 32]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, size)
    await note.fill('书签备注')
    const noteFits = await note.evaluate(element => {
      const style = getComputedStyle(element)
      return element.clientHeight >= Number.parseFloat(style.lineHeight) + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)
    })
    expect(noteFits).toBe(true)
    const labels = await reader.getByRole('radiogroup', { name: '阅读状态' }).locator('button > span').evaluateAll(elements => elements.map(element => ({ width: element.clientWidth, text: element.scrollWidth })))
    for (const label of labels) expect(label.text).toBeLessThanOrEqual(label.width + 1)
    if (await reader.locator('.reading-tts-settings').count()) {
      const fields = await reader.locator('.reading-tts-settings select').evaluateAll(elements => elements.map(element => ({ height: element.clientHeight, line: Number.parseFloat(getComputedStyle(element).lineHeight) })))
      for (const field of fields) expect(field.height).toBeGreaterThanOrEqual(field.line)
    }
  }
  await note.fill('第一行备注\n第二行备注\n第三行备注\n最后一行备注')
  await expect(note).toHaveValue(/最后一行备注/)
  expect(await note.evaluate(element => { element.scrollTop = element.scrollHeight; return element.scrollTop > 0 })).toBe(true)
  await note.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('reading-large-text.png'), scale: 'css' })
  await reader.getByRole('button', { name: '只留正文，其余界面退场', exact: true }).click()
  await expect(reader).toHaveClass('reading-workspace is-zen')
  await reader.getByRole('document').press('Escape')
  await expect(reader).toHaveClass('reading-workspace')
})

test('search detail returns to the same results with button and browser navigation', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockReadingApp(page)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  if (isMobile) await page.locator('.topbar-search-action').click()
  const search = page.getByRole('searchbox', { name: '全局搜索', exact: true })
  await search.fill('阅读')
  const lastResult = page.locator('.global-search-row').last()
  await expect(lastResult).toContainText('阅读候选 8')
  await lastResult.scrollIntoViewIfNeeded()
  await page.evaluate(() => history.replaceState({ ...history.state, unrelated: 'kept' }, ''))
  const historyLength = await page.evaluate(() => history.length)
  await lastResult.click()
  const dialog = page.locator('.material-detail-dialog')
  await expect(dialog).toBeVisible()
  expect(await page.evaluate(() => history.state.unrelated)).toBe('kept')
  await dialog.getByRole('button', { name: '返回搜索结果', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(search).toHaveValue('阅读')
  await expect(lastResult).toBeFocused()
  expect(await page.evaluate(() => history.state.rtsSearchDetail)).toBeUndefined()
  expect(await page.evaluate(() => history.length)).toBe(historyLength + 1)
  await lastResult.click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(search).toHaveValue('阅读')
  await expect(lastResult).toBeFocused()
  await page.goForward()
  await expect(dialog).toHaveCount(0)
  await expect(search).toHaveValue('阅读')
  await lastResult.click()
  await dialog.getByRole('button', { name: '开始学习', exact: true }).click()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-active-workspace', 'memory')
  await expect(page).toHaveURL(/workspace=memory/)
  await expect.poll(() => page.evaluate(() => history.state.rtsSearchDetail)).toBeUndefined()
})

test('reading continues across panel changes and closes through the global playback controls', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    const state = { cancelCount: 0, utterance: null as SpeechSynthesisUtterance | null }
    Object.assign(window, { __readingSpeech: state })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak: (utterance: SpeechSynthesisUtterance) => { state.utterance = utterance },
      cancel: () => { state.cancelCount += 1 }, pause: () => undefined, resume: () => undefined,
      getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
    } })
  })
  const { progressSaves } = await mockReadingApp(page)
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  await dialog.getByRole('button', { name: '朗读', exact: true }).click()
  const cancels = await page.evaluate(() => (window as typeof window & { __readingSpeech: { cancelCount: number } }).__readingSpeech.cancelCount)
  await dialog.getByRole('button', { name: '返回预览', exact: true }).click()
  expect(await page.evaluate(() => (window as typeof window & { __readingSpeech: { cancelCount: number } }).__readingSpeech.cancelCount)).toBe(cancels)
  await dialog.locator('.material-detail-header').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const player = page.getByRole('region', { name: '持续朗读', exact: true })
  await expect(player).toContainText('正在朗读')
  await page.evaluate(() => {
    const utterance = (window as typeof window & { __readingSpeech: { utterance: SpeechSynthesisUtterance } }).__readingSpeech.utterance
    utterance.onboundary?.call(utterance, { charIndex: 12 } as SpeechSynthesisEvent)
  })
  await player.getByRole('button', { name: '暂停朗读', exact: true }).click()
  await expect(player).toContainText('已暂停')
  await expect.poll(() => progressSaves.some((save) => save.positionOffset === 12)).toBe(true)
  await page.locator('.material-display-button').first().click()
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  await expect(dialog.locator('.reading-progress-copy strong')).toHaveText(`${Math.round(Number(progressSaves.at(-1)?.progress) * 100)}%`)
  await expect(dialog.getByRole('region', { name: '持续朗读', exact: true })).toContainText('已暂停')
  await dialog.locator('.material-detail-header').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await player.getByRole('button', { name: '继续朗读', exact: true }).click()
  await expect(player).toContainText('正在朗读')
  await player.getByRole('button', { name: '停止朗读', exact: true }).click()
  await expect(player).toHaveCount(0)
  expect(errors).toEqual([])
})

async function mockSpeechSession(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    const state = { utterance: null as SpeechSynthesisUtterance | null }
    Object.assign(window, { __readingSpeech: state })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak: (utterance: SpeechSynthesisUtterance) => { state.utterance = utterance },
      cancel: () => undefined, pause: () => undefined, resume: () => undefined,
      getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
    } })
  })
}

async function openReadingPanel(page: Page) {
  await page.goto('/?workspace=materials', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.locator('.material-display-button').first().click()
  const dialog = page.locator('.material-detail-dialog')
  await dialog.getByRole('radio', { name: '阅读', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '朗读', exact: true })).toBeVisible()
  return dialog
}

async function advanceSpeech(page: Page, offset: number) {
  await page.evaluate((charIndex) => {
    const utterance = (window as typeof window & { __readingSpeech: { utterance: SpeechSynthesisUtterance } }).__readingSpeech.utterance
    utterance.onboundary?.call(utterance, { charIndex } as SpeechSynthesisEvent)
  }, offset)
}

test('reading resumes from the exact stopped position even in a short document', async ({ page }) => {
  await mockSpeechSession(page)
  const { item, progressSaves } = await mockReadingApp(page)
  const dialog = await openReadingPanel(page)
  await dialog.getByRole('button', { name: '朗读', exact: true }).click()
  await advanceSpeech(page, 12)
  await dialog.locator('.reading-tts-actions').getByRole('button', { name: '停止朗读', exact: true }).click()
  await expect.poll(() => progressSaves.at(-1)?.positionOffset).toBe(12)
  await dialog.getByRole('button', { name: '朗读', exact: true }).click()
  expect(await page.evaluate(() => (window as typeof window & { __readingSpeech: { utterance: SpeechSynthesisUtterance } }).__readingSpeech.utterance.text)).toBe(item.value.slice(12))
  await page.evaluate(() => {
    const utterance = (window as typeof window & { __readingSpeech: { utterance: SpeechSynthesisUtterance } }).__readingSpeech.utterance
    utterance.onend?.call(utterance, {} as SpeechSynthesisEvent)
  })
  await expect(dialog.locator('.reading-progress-copy strong')).toHaveText('100%')
  await dialog.getByRole('button', { name: '朗读', exact: true }).click()
  expect(await page.evaluate(() => (window as typeof window & { __readingSpeech: { utterance: SpeechSynthesisUtterance } }).__readingSpeech.utterance.text)).toBe(item.value)
  await expect(dialog.locator('.reading-progress-copy strong')).toHaveText('0%')
})

test('reading serializes pending manual progress before speech and ignores its stale response', async ({ page }) => {
  await mockSpeechSession(page)
  const { item } = await mockReadingApp(page)
  item.value = '这是一段用于验证手动滚动与朗读并发保存的长正文。\n\n'.repeat(200)
  let release!: () => void
  const firstSave = new Promise<void>((resolve) => { release = resolve })
  const requests: Record<string, unknown>[] = []
  await page.route('**/api/save_reading_progress', async (route) => {
    requests.push(route.request().postDataJSON() as Record<string, unknown>)
    if (requests.length === 1) await firstSave
    await route.fallback()
  })
  const dialog = await openReadingPanel(page)
  await dialog.locator('.reading-document').evaluate((reader) => { reader.scrollTop = reader.scrollHeight * 0.25 })
  await expect.poll(() => requests.length).toBe(1)
  await dialog.getByRole('button', { name: '朗读', exact: true }).click()
  await advanceSpeech(page, 240)
  await dialog.locator('.reading-tts-actions').getByRole('button', { name: '暂停朗读', exact: true }).click()
  // 等待一个完整的保存周期；新写入必须等待先前已发送的滚动进度。
  await page.waitForTimeout(700)
  expect(requests).toHaveLength(1)
  release()
  await expect.poll(() => requests.length).toBe(2)
  expect(Number(requests[1].positionOffset)).toBe(Number(requests[0].positionOffset) + 240)
  await expect(dialog.locator('.reading-progress-copy strong')).toHaveText(`${Math.round(Number(requests[1].progress) * 100)}%`)
})

test('search learning replaces the detail history layer instead of adding an empty return step', async ({ page, isMobile }) => {
  await page.addInitScript(() => Object.defineProperty(window.crypto, 'randomUUID', { configurable: true, value: undefined }))
  await mockReadingApp(page)
  await page.goto('/?workspace=generator', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-workspace-module="materials"], .mobile-nav [data-mobile-tab-value="materials"]').filter({ visible: true }).first().click()
  if (isMobile) await page.locator('.topbar-search-action').click()
  await page.getByRole('searchbox', { name: '全局搜索', exact: true }).fill('阅读')
  await page.locator('.global-search-row').first().click()
  await page.locator('.material-detail-dialog').getByRole('button', { name: '开始学习', exact: true }).click()
  await expect(page).toHaveURL(/workspace=memory/)
  await page.goBack()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-active-workspace', 'materials')
  await page.goBack()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-active-workspace', 'generator')
})

test('new manual reading progress supersedes an unsaved stopped speech position', async ({ page }) => {
  await mockSpeechSession(page)
  const { item, progressSaves } = await mockReadingApp(page)
  item.value = '停止朗读失败之后，手动阅读的新位置应替换待重试旧进度。\n\n'.repeat(100)
  let fail = true
  await page.route('**/api/save_reading_progress', async (route) => {
    if (fail) { await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'save failed' }) }); return }
    await route.fallback()
  })
  const dialog = await openReadingPanel(page)
  await dialog.getByRole('button', { name: '朗读', exact: true }).click()
  await advanceSpeech(page, 240)
  await dialog.locator('.reading-tts-actions').getByRole('button', { name: '停止朗读', exact: true }).click()
  const player = page.getByRole('region', { name: '持续朗读', exact: true })
  await expect(player.getByRole('button').filter({ hasText: '重试保存进度' })).toBeVisible()
  fail = false
  await dialog.locator('.reading-document').evaluate((reader) => { reader.scrollTop = reader.scrollHeight * 0.5 })
  await expect.poll(() => Number(progressSaves.at(-1)?.positionOffset)).toBeGreaterThan(240)
  await expect(player).toHaveCount(0)
})

test('search detail consumes its return layer when the dataset changes', async ({ page, isMobile }) => {
  await mockReadingApp(page)
  await page.goto('/?workspace=generator', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-workspace-module="materials"], .mobile-nav [data-mobile-tab-value="materials"]').filter({ visible: true }).first().click()
  if (isMobile) await page.locator('.topbar-search-action').click()
  await page.getByRole('searchbox', { name: '全局搜索', exact: true }).fill('阅读')
  const result = page.locator('.global-search-row').first()
  await result.click()
  await expect(page.locator('.material-detail-dialog')).toBeVisible()
  await page.evaluate(() => {
    const key = 'random-token-studio:offline-queue-dataset-generation-v1'
    localStorage.setItem(key, 'review-dataset-b')
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'review-dataset-b' }))
  })
  await expect(page.locator('.material-detail-dialog')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => history.state.rtsSearchDetail)).toBeUndefined()
  await page.goBack()
  await expect(page.locator('.app-shell')).toHaveAttribute('data-active-workspace', 'generator')
})