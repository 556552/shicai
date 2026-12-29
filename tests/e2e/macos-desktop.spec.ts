import { expect, test, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import { THEME_MODE_KEY } from '../../src/modules/userExperience'

async function openDesktop(page: Page, theme: 'light' | 'dark' = 'light') {
  await mockFeedbackApp(page.context(), { data: {
    dbConfig: { driver: 'sqlite', path: '/tmp/macos-e2e.sqlite3', configLocked: false, host: '', port: 0, user: '', password: '', database: 'fixture' },
    settings: { autoDeduplicate: true, defaultAllowRepeat: true, defaultGroupId: 1, defaultOutputFormat: 'lines', includeIndex: true, language: 'zh-CN', memoryAutoAddHistory: false, memoryDesiredRetention: 0.9, memoryEnabled: true, memoryMaxDailyReviews: 50, memoryNotifyTime: '19:00', resultDensity: 'standard', resultDisplayMode: 'auto', theme },
  } })
  // 高级设置读取集合；夹具使用后端真实结构，避免把空对象传给列表面板。
  await page.route(/\/api\/(load_config_templates|load_recycle_bin|load_operation_journal|list_auto_tag_rules)$/, (route) => route.fulfill({ json: [] }))
  await page.route('**/api/load_tag_center', (route) => route.fulfill({ json: { tags: [], total: 0 } }))
  await page.route('**/api/load_open_capabilities', (route) => route.fulfill({ json: { settings: { webhook: { enabled: false, url: '', secret: '', events: [] } } } }))
  await page.route('**/api/load_analytics_report', (route) => route.fulfill({ json: {
    generatedAt: '2026-10-30', rangeDays: 90, materialGrowth: [], randomHits: [], tagUsage: [], quoteClicks: [], libraryPerformance: [],
    importSuccess: { totals: { status: null, sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 }, byStatus: [], trend: [] },
    memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } }, historyFrequency: { trend: [], byHour: [], byGroup: [] },
  } }))
  await page.addInitScript(({ key, theme }) => {
    localStorage.setItem(key, JSON.stringify(theme))
    localStorage.setItem('random-token-studio-workspace-module', 'generator')
  }, { key: THEME_MODE_KEY, theme })
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.timer-trigger')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}

for (const theme of ['light', 'dark'] as const) {
  test(`macOS shell keeps compact geometry and contained controls in ${theme} mode`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openDesktop(page, theme)
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 900 })
      const geometry = await page.evaluate(() => {
        const toolbar = document.querySelector<HTMLElement>('.topbar')!
        const bounds = toolbar.getBoundingClientRect()
        const controls = [...toolbar.querySelectorAll<HTMLElement>('.timer-trigger, .action-counter-widget, .topbar-actions')]
        return {
          toolbar: bounds.height,
          sidebar: document.querySelector('.library-sidebar')!.getBoundingClientRect().width,
          row: document.querySelector('.module-nav-row')!.getBoundingClientRect().height,
          font: getComputedStyle(document.body).fontFamily,
          contained: controls.every((control) => {
            const rect = control.getBoundingClientRect()
            return rect.top >= bounds.top && rect.bottom <= bounds.bottom && rect.right <= bounds.right
          }),
          overflow: document.documentElement.scrollWidth > innerWidth,
        }
      })
      expect(geometry.toolbar).toBe(56)
      expect(geometry.sidebar).toBe(240)
      expect(geometry.row).toBeGreaterThanOrEqual(44)
      expect(geometry.font.indexOf('-apple-system')).toBeLessThan(geometry.font.indexOf('Noto Sans SC'))
      expect(geometry.contained).toBe(true)
      expect(geometry.overflow).toBe(false)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByRole('button', { name: '开始生成', exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`generator-${theme}.png`) })
    await page.getByRole('button', { name: '打开设置', exact: true }).click()
    await expect(page.getByRole('region', { name: '界面配色', exact: true })).toBeVisible()
    await page.locator('.system-settings-drawer').screenshot({ path: testInfo.outputPath(`settings-${theme}.png`) })
  })
}

test('desktop settings expose every section and preserve keyboard focus across levels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesktop(page)
  const trigger = page.getByRole('button', { name: '打开设置', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
  const drawer = dialog.locator('.system-settings-drawer')
  const navigation = dialog.getByRole('navigation', { name: '基础设置分区' })
  await expect(navigation).toBeVisible()
  const labels = dialog.getByRole('radiogroup', { name: '设置层级', exact: true }).locator('.native-segmented-option > span')
  expect(await labels.evaluateAll((elements) => elements.every((element) => element.scrollWidth <= element.clientWidth))).toBe(true)
  await expect(dialog.getByRole('combobox', { name: '基础设置分区' })).toBeHidden()
  // 短分区随内容收高，切换层级时保持相同的桌面宽度。
  await expect(drawer).toHaveCSS('width', '1120px')
  expect(await drawer.evaluate((element) => element.clientHeight)).toBeLessThanOrEqual(660)
  const sections = [
    ['theme', '主题模式'], ['appearance', '自定义配色'], ['icons', '图标偏好'],
    ['database', '数据库配置档案'], ['access', '界面与访问'],
  ]
  for (const [id, name] of sections) {
    const button = navigation.getByRole('button', { name, exact: true })
    await button.focus()
    await page.keyboard.press('Enter')
    await expect(drawer).toHaveAttribute('data-basic-section', id)
    await expect(button).toHaveAttribute('aria-current', 'page')
    await expect(button).toBeFocused()
    expect(await drawer.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  }
  const connection = navigation.getByRole('button', { name: '数据连接', exact: true })
  await connection.focus()
  await page.keyboard.press('Enter')
  const connectionDialog = page.getByRole('dialog', { name: '数据连接', exact: true })
  await expect(connectionDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(connectionDialog).toBeHidden()
  await expect(connection).toBeFocused()

  const level = dialog.getByRole('radiogroup', { name: '设置层级', exact: true })
  await level.getByRole('radio', { name: '基础', exact: true }).focus()
  for (const [key, name] of [['ArrowRight', '个性化'], ['End', '高级'], ['Home', '基础']]) {
    await page.keyboard.press(key)
    const selected = level.getByRole('radio', { name, exact: true })
    await expect(selected).toBeChecked()
    await expect(selected).toBeFocused()
    await expect(drawer).toHaveCSS('width', '1120px')
    await expect(dialog.getByRole('radiogroup', { name: '设置层级', exact: true })).toHaveCount(1)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('narrow settings retain the native section menu and touch-sized level control', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openDesktop(page)
  await page.getByRole('button', { name: '打开设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    await expect(dialog.getByRole('navigation', { name: '基础设置分区' })).toBeHidden()
    const menu = dialog.getByRole('combobox', { name: '基础设置分区' })
    await expect(menu).toBeVisible()
    await menu.selectOption('icons')
    await expect(dialog.locator('.system-settings-drawer')).toHaveAttribute('data-basic-section', 'icons')
    const selected = dialog.getByRole('radiogroup', { name: '设置层级', exact: true }).getByRole('radio', { name: '基础', exact: true })
    expect(await selected.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await dialog.locator('.system-settings-drawer').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  }
})

test('wide touch settings retain 44px fields without input zoom', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1024, height: 900 } })
  const page = await context.newPage()
  try {
    await openDesktop(page)
    expect(await page.locator('.timer-trigger').evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    await page.getByRole('button', { name: '打开设置', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
    await dialog.getByRole('navigation', { name: '基础设置分区' }).getByRole('button', { name: '图标偏好' }).click()
    const fields = dialog.locator('.system-settings-primary .native-text-field, .system-settings-primary .native-select')
    await expect(fields.first()).toBeVisible()
    const report = await fields.evaluateAll((elements) => elements.filter((element) => element.getClientRects().length).map((element) => ({
      height: element.getBoundingClientRect().height,
      font: parseFloat(getComputedStyle(element).fontSize),
    })))
    expect(report.length).toBeGreaterThan(0)
    expect(report.every((field) => field.height >= 44 && field.font >= 16)).toBe(true)
  } finally {
    await context.close()
  }
})