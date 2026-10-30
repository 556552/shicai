import { expect, test } from '@playwright/test'
import { join } from 'node:path'
import { mockFeedbackApp } from './feedback-fixture'

// 同一真实页面在两档视口验证登录、生成及导航；请求桩只替代服务端，不替代界面状态。
for (const viewport of [{ name: 'desktop', width: 1440, height: 1000 }, { name: 'mobile', width: 390, height: 844 }]) {
  test(`${viewport.name} home and login keep their working flows`, async ({ context, page }) => {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ colorScheme: 'light' })
    await mockFeedbackApp(context, { data: {
      quoteItems: [{ id: 1, groupId: 1, value: '少量、持续、可验证，是长期进步的起点。', enabled: true, weight: 1, tags: [], createdAt: '2026-10-28 10:00:00', updatedAt: '2026-10-28 10:00:00' }],
      quoteGroups: [{ id: 1, name: '默认语录库', itemCount: 1, createdAt: '2026-10-28 10:00:00', updatedAt: '2026-10-28 10:00:00' }],
    } })
    await context.addInitScript(() => {
      localStorage.setItem('random-token-studio-workspace-module', 'generator')
      localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify('light'))
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => { (window as Window & { copied?: string }).copied = value },
      } })
    })
    let verified = 0
    await context.route('**/api/access_status', (route) => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ required: true, authenticated: false }),
    }))
    await context.route('**/api/verify_access', async (route) => {
      verified += 1
      const valid = route.request().postDataJSON().password === 'entry-password'
      await route.fulfill({ status: valid ? 200 : 401, contentType: 'application/json',
        body: JSON.stringify(valid ? { token: 'entry-fixture-token' } : { error: '访问密码不正确' }) })
    })
    const loaded = page.waitForResponse('**/api/load_app_data')
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const password = page.getByLabel('配对码或访问密码', { exact: true })
    const enter = page.getByRole('button', { name: '进入工作台', exact: true })
    await expect(password).toBeVisible()
    await expect(enter).toBeDisabled()
    if (process.env.ENTRY_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.ENTRY_SCREENSHOT_DIR, `${viewport.name}-login.png`) })
    await password.fill('wrong-password')
    await enter.click()
    await expect(page.getByRole('alert')).toContainText('访问密码不正确')
    await expect(password).toHaveValue('wrong-password')
    await password.fill('entry-password')
    await enter.click()
    const data = await (await loaded).json()
    await expect(page.locator('.app-shell.app-ready')).toBeVisible()
    await expect(page.locator('.app-initial-loading')).toHaveCount(0)
    await expect(page.locator('.generator-home-empty')).toBeVisible()
    expect(verified).toBe(2)
    await expect(page.getByTestId('generation-submit')).toBeEnabled()
    await page.waitForLoadState('networkidle')
    if (process.env.ENTRY_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.ENTRY_SCREENSHOT_DIR, `${viewport.name}-home.png`) })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    const item = data.items[0]
    const diagnostics = { inputCount: 1, effectiveCandidateCount: 1, uniqueCandidateCount: 1 }
    const poolSnapshot = { sampleSize: 1, truncatedCount: 0, totalEffectiveWeight: 1, items: [] }
    await context.route('**/api/generate_random_selection', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      selections: [{ id: item.id, groupId: item.groupId, uniqueKey: item.contentHash, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }],
      values: [item.value], itemIds: [item.id], diagnostics,
      meta: { algorithm: 'fixture', generatedAt: '2026-10-28 10:00:00', engine: 'server', rng: 'seeded', allowRepeat: true, weightMode: 'item', fairnessMode: 'off', excludeScope: 'material', mixedMode: false, candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1, poolHash: 'entry-fixture', poolSnapshot, selectionPoolSnapshot: poolSnapshot, diagnostics },
    }) }))
    data.history = [{ id: 1, revision: 1, groupId: item.groupId, groupName: data.groups[0].name, sourceLabel: data.groups[0].name, countRequested: 1, allowRepeat: true, outputFormat: 'lines', includeIndex: true, hasMedia: false, resultPreview: item.value, resultLength: item.value.length, createdAt: '2026-10-28 10:00:00' }]
    await context.route('**/api/save_generation_history', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }))
    await context.route('**/api/load_history_page', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: data.history, total: 1, limit: 100, offset: 0, hasMore: false }) }))
    await context.route('**/api/load_history_detail', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: item.value, payload: null, assets: [] }) }))
    await page.getByRole('button', { name: '更多规则', exact: true }).filter({ visible: true }).click()
    await expect(page.locator('#workspace-inspector')).toBeVisible()
    await expect(page.locator('#workspace-inspector')).toContainText('生成设置')
    await page.keyboard.press('Escape')
    await page.getByTestId('generation-submit').click()
    const results = page.getByTestId('generation-results')
    await expect(results).toContainText(item.value)
    await expect(page.locator('.generator-home-empty')).toHaveCount(0)
    await results.getByRole('button', { name: '复制', exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as Window & { copied?: string }).copied)).toContain(item.value)

    // 复制完成采用可关闭反馈弹层，先完成确认再继续原页面操作。
    const copied = page.getByRole('dialog', { name: '已复制', exact: true })
    await copied.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(copied).toBeHidden()

    if (viewport.name === 'desktop') {
      await expect(page.locator('.generator-home-recent')).toContainText(data.groups[0].name)
      await page.getByRole('button', { name: '查看历史', exact: true }).click()
      await expect(page.locator('.history-workspace-page')).toBeVisible()
    } else {
      const more = page.getByRole('button', { name: '更多操作', exact: true })
      await more.click()
      await expect(page.locator('.topbar-entry-tools')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('.topbar-more-sheet')).toBeHidden()
      await expect(page.locator('.topbar-entry-tools .timer-widget')).toHaveCount(1)
      await expect(more).toBeFocused()
      await more.click()
      await expect(page.locator('.topbar-entry-tools')).toBeVisible()
      await expect(page.locator('.topbar-more-sheet').getByRole('button', { name: '全局搜索', exact: true })).toBeVisible()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
}

// 窄屏底栏把图标与名称垂直排列，不能依靠文字基线把两者挤在同一行。
test('phone navigation keeps every symbol above its complete label', async ({ context, page }) => {
  await mockFeedbackApp(context)
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    const navigation = page.locator('.mobile-nav')
    await expect(navigation).toBeVisible({ timeout: 15000 })
    const issues = await navigation.locator('button').evaluateAll((buttons) => buttons.flatMap((button) => {
      const icon = button.firstElementChild!.getBoundingClientRect()
      const label = button.lastElementChild as HTMLElement
      const text = label.getBoundingClientRect()
      const bounds = button.getBoundingClientRect()
      const failures: string[] = []
      if (icon.bottom > text.top + 1) failures.push(`${label.textContent}: symbol overlaps label`)
      if (label.scrollWidth > label.clientWidth + 1) failures.push(`${label.textContent}: clipped label`)
      if (bounds.width < 44 || bounds.height < 44 || bounds.left < 0 || bounds.right > innerWidth) failures.push(`${label.textContent}: unreachable target`)
      return failures
    }))
    expect(issues).toEqual([])
  }
})

// 同一表单列由容器决定宽度，主题和视口变化都不能恢复旧的 88px 紧凑菜单。
for (const theme of ['light', 'dark'] as const) {
  test(`home controls fill their columns in ${theme} appearance`, async ({ context, page }, testInfo) => {
    await mockFeedbackApp(context, { data: { settings: {
      defaultGroupId: 1, defaultAllowRepeat: true, defaultOutputFormat: 'lines',
      autoDeduplicate: true, includeIndex: true, theme, language: 'zh-CN',
      resultDensity: 'standard', resultDisplayMode: 'auto', memoryEnabled: true,
      memoryAutoAddHistory: false, memoryNotifyTime: '19:00', memoryDesiredRetention: 0.9, memoryMaxDailyReviews: 50,
    } } })
    await context.addInitScript((mode) => {
      localStorage.setItem('random-token-studio-workspace-module', 'generator')
      localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify(mode))
    }, theme)
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.goto('/')
    const form = page.locator('.generator-home-page .generator-quick-controls .form-grid')
    await expect(form).toBeVisible({ timeout: 15000 })
    await page.evaluate(() => document.fonts.ready)
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 })
      // 等响应式壳与按需移动样式完成切换，再测量同一帧的表单几何。
      if (width <= 780) await expect(page.locator('.mobile-nav')).toBeVisible()
      else await expect(page.locator('.mobile-nav')).toBeHidden()
      const fields = await form.locator(':scope > label').evaluateAll((labels) => labels.map((label) => {
        const control = label.querySelector('input, select')!
        return { label: label.getBoundingClientRect().toJSON(), control: control.getBoundingClientRect().toJSON() }
      }))
      expect(fields).toHaveLength(2)
      // 桌面密度跟随公共配置，手机仍保留至少 44px 的触控目标。
      const controlHeight = width <= 780 ? 44 : await form.evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue('--generator-control-height')))
      for (const field of fields) {
        expect(Math.abs(field.label.width - field.control.width), JSON.stringify({ width, fields })).toBeLessThanOrEqual(1)
        expect(field.control.left).toBeGreaterThanOrEqual(0)
        expect(field.control.right).toBeLessThanOrEqual(width)
        expect(field.control.height).toBeGreaterThanOrEqual(controlHeight)
      }
      expect(Math.abs(fields[0].control.width - fields[1].control.width)).toBeLessThanOrEqual(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(`home-${theme}-${width}.png`) })
    }
  })
}

// 首次以手机打开和从桌面缩窄必须得到相同几何，不能依赖懒加载样式的先后顺序。
test('phone home geometry is identical after cold load and desktop resize', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const snapshots = []
  // 每次导航重新挂载页面，逐次取证也避免 WebKit 后台页面的合成截图差异。
  for (const name of ['cold', 'resized'] as const) {
    await page.setViewportSize({ width: name === 'cold' ? 390 : 1440, height: 1000 })
    await page.goto('/')
    await expect(page.locator('.generator-home-page')).toHaveCSS('display', 'grid', { timeout: 15000 })
    await page.evaluate(() => document.fonts.ready)
    if (name === 'resized') await page.setViewportSize({ width: 390, height: 1000 })
    await expect(page.locator('.mobile-nav')).toHaveCSS('position', 'fixed')
    snapshots.push(await page.locator('.workspace, .content-pane, .generator-home-page').evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return { className: element.className, left: rect.left, width: rect.width, padding: style.padding, shadow: style.boxShadow }
    })))
    await page.screenshot({ path: testInfo.outputPath(`home-phone-${name}.png`) })
  }
  expect(snapshots[1]).toEqual(snapshots[0])
  expect(snapshots[0][1].shadow).toBe('none')
  expect(snapshots[0][2].padding).toBe('20px')
})