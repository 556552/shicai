import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('applying temporary candidates cancels an unfinished library draw before it can replace or save the new workspace', async ({ page }) => {
  const state = await openCategories(page)
  const item = { ...state.data.items[0], value: '迟到的普通素材库生成结果' }
  let releaseDraw = () => {}
  const held = new Promise<void>((resolve) => { releaseDraw = resolve })
  let drawStarted = false
  let drawSettled = false
  let historyWrites = 0
  await page.route('**/api/generate_random_selection', async (route) => {
    drawStarted = true
    await held
    try {
      await route.fulfill({ json: {
        selections: [{ id: item.id, groupId: item.groupId, uniqueKey: `item:${item.id}`, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }],
        meta: { generatedAt: '2026-11-06T15:00:00Z', engine: 'server', candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1 },
      } })
    } catch (error) {
      // 修复后浏览器会主动取消旧请求；仅容忍这一已终止请求的响应写回。
      if (!route.request().failure()) throw error
    } finally { drawSettled = true }
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/api/save_generation_history')) historyWrites += 1
  })
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 91 } }))
  try {
    const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
    await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
    const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByTestId('generation-count').fill('1')
    await page.getByTestId('generation-submit').click()
    await expect.poll(() => drawStarted).toBe(true)

    // 在旧请求仍在等待响应时切入临时来源，覆盖真实用户可以执行的来源入口。
    const source = page.getByRole('button', { name: '选择生成范围', exact: true })
    await source.click()
    await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
    const editor = dialog.getByRole('region', { name: '简单生成', exact: true })
    await editor.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('新的临时来源素材')
    await editor.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(source).toContainText('临时素材 · 1 条')
    releaseDraw()
    await expect.poll(() => drawSettled).toBe(true)
    await expect(page.getByTestId('generation-submit')).toBeEnabled()
    const results = page.getByTestId('generation-results')
    await expect(results).not.toContainText(item.value)
    expect(historyWrites).toBe(0)

    await page.getByTestId('generation-submit').click()
    await expect(results).toContainText('新的临时来源素材')
    await expect(results).not.toContainText(item.value)
    expect(historyWrites).toBe(0)
  } finally { releaseDraw() }
})

test('replacing a temporary pool during its first lazy module load keeps the new generation request', async ({ page }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', 'This race holds the Vite source module before its first evaluation')
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events|record_display_observation|record_product_event)$/.test(path)) persistentRequests.push(path)
  })
  let releaseModule = () => {}
  const held = new Promise<void>((resolve) => { releaseModule = resolve })
  let moduleRequested = false
  await page.route('**/src/modules/temporaryGenerationResult.ts*', async (route) => {
    moduleRequested = true
    await held
    try { await route.continue() }
    catch (error) { if (!route.request().failure()) throw error }
  })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const source = page.getByRole('button', { name: '选择生成范围', exact: true })
  async function applyPool(value: string) {
    await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
    const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
    await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(value)
    await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  try {
    await applyPool('首次等待中的旧池')
    const settings = page.getByRole('region', { name: '生成设置', exact: true })
    await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
    await page.getByTestId('generation-submit').click()
    await expect.poll(() => moduleRequested).toBe(true)
    await settings.getByRole('button', { name: '清空临时素材', exact: true }).click()
    await source.click()
    await applyPool('切换后应正常生成的新池')
    // 旧模块还没加载完成时已经发起新请求；不能要求用户等加载结束后再点击一次。
    await page.getByTestId('generation-submit').click()
    releaseModule()
    const results = page.getByTestId('generation-results')
    await expect(results).toContainText('切换后应正常生成的新池')
    await expect(results).not.toContainText('首次等待中的旧池')
    expect(persistentRequests).toEqual([])
  } finally { releaseModule() }
})

async function openTemporaryPool(page: Page, value: string) {
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(value)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('region', { name: '生成设置', exact: true }).getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
}

function observeTemporaryWrites(page: Page) {
  const requests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events|record_display_observation|record_product_event)$/.test(path)) requests.push(path)
  })
  return requests
}

test('temporary generation recovers after its first module request fails without discarding the pool', async ({ page }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', 'This recovery audit controls the Vite source module requests')
  const persistentRequests = observeTemporaryWrites(page)
  let networkRestored = false
  let moduleRequests = 0
  await page.route('**/src/modules/temporaryGenerationResult.ts*', (route) => {
    moduleRequests += 1
    return networkRestored ? route.continue() : route.abort('failed')
  })
  await openTemporaryPool(page, '弱网恢复后仍保留的临时素材')
  await page.getByTestId('generation-submit').click()
  const results = page.getByTestId('generation-results')
  const failure = results.getByRole('alert')
  await expect(failure).toBeVisible()
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材 · 1 条')
  expect(moduleRequests).toBeGreaterThan(0)
  // 同一失败模块身份可能被浏览器缓存；恢复网络后重试必须真正取得可用模块。
  networkRestored = true
  await failure.getByRole('button', { name: '重新尝试生成', exact: true }).click()
  await expect(results).toContainText('弱网恢复后仍保留的临时素材')
  await expect(failure).toHaveCount(0)
  expect(moduleRequests).toBeGreaterThan(1)
  expect(persistentRequests).toEqual([])
})

test('a temporary module preload failure keeps the current document and pool available for retry', async ({ page }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', 'This audit reproduces the production preload-error protocol in a Vite module')
  const persistentRequests = observeTemporaryWrites(page)
  let failModule = true
  await page.route('**/src/modules/temporaryGenerationResult.ts*', (route) => {
    if (!failModule) return route.continue()
    failModule = false
    // Vite 生产预加载器先派发带同一异常的事件再拒绝；局部加载器应阻止全局刷新恢复。
    return route.fulfill({ contentType: 'application/javascript', body: `
      const failure = new Error('temporary preload failed');
      const event = new Event('vite:preloadError', { cancelable: true });
      event.payload = failure;
      window.dispatchEvent(event);
      throw failure;
    ` })
  })
  await openTemporaryPool(page, '预加载失败不能清空的临时素材')
  let documentNavigations = 0
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) documentNavigations += 1 })
  await page.getByTestId('generation-submit').click()
  // 全局恢复通过零延时定时器刷新；跨过这一任务，检查真实文档而非瞬时错误提示。
  await page.waitForTimeout(250)
  expect(documentNavigations).toBe(0)
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材 · 1 条')
  const results = page.getByTestId('generation-results')
  const failure = results.getByRole('alert')
  await expect(failure).toBeVisible()
  await failure.getByRole('button', { name: '重新尝试生成', exact: true }).click()
  await expect(results).toContainText('预加载失败不能清空的临时素材')
  expect(persistentRequests).toEqual([])
})

test('repeated temporary preload failures retain the pool and use only two static module identities', async ({ page }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', 'This audit rejects both Vite source module identities')
  const persistentRequests = observeTemporaryWrites(page)
  const moduleRequests: string[] = []
  await page.route('**/src/modules/temporaryGenerationResult.ts*', (route) => {
    moduleRequests.push(route.request().url())
    return route.fulfill({ contentType: 'application/javascript', body: `
      const failure = new Error('both temporary modules unavailable');
      const event = new Event('vite:preloadError', { cancelable: true });
      event.payload = failure;
      window.dispatchEvent(event);
      throw failure;
    ` })
  })
  const value = '连续加载失败后仍要保留的临时原文'
  await openTemporaryPool(page, value)
  let documentNavigations = 0
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) documentNavigations += 1 })
  const results = page.getByTestId('generation-results')
  const failure = results.getByRole('alert')
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt === 0) await page.getByTestId('generation-submit').click()
    else await failure.getByRole('button', { name: '重新尝试生成', exact: true }).click()
    await expect(failure).toContainText(attempt === 0 ? '暂时无法加载' : '仍无法加载')
    if (attempt > 0) await expect(failure).toContainText('刷新前请先复制需要保留的文本')
  }
  // 跨过全局 preload 恢复的定时任务；第三次失败不应换出第三个模块 URL 或刷新文档。
  await page.evaluate(() => new Promise<void>((resolve) => window.setTimeout(resolve, 0)))
  expect(documentNavigations).toBe(0)
  expect(moduleRequests).toHaveLength(2)
  expect(moduleRequests.map((url) => new URL(url).searchParams.has('retry'))).toEqual([false, true])
  const source = page.getByRole('button', { name: '选择生成范围', exact: true })
  await expect(source).toContainText('临时素材 · 1 条')
  await source.click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '编辑临时素材 1', exact: true }).click()
  const editor = page.getByRole('dialog', { name: '编辑临时素材', exact: true })
  await expect(editor.getByRole('textbox', { name: '素材内容', exact: true })).toHaveValue(value)
  await editor.getByRole('button', { name: '取消', exact: true }).click()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  expect(persistentRequests).toEqual([])
})