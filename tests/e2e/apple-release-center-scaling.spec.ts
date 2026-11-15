import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const [width, height] of [[1440, 1000], [320, 1000], [667, 375], [844, 390]]) {
  test(`release settings keep complete diagnostics and usable policies at ${width}px`, async ({ context, page }, info) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockFeedbackApp(context)
    // 高级设置同时读取其他列表，隔离桩返回各自协议中的空数组。
    for (const command of ['load_operation_journal', 'load_recycle_bin', 'list_managed_backups', 'load_object_versions']) {
      await context.route(`**/api/${command}`, route => route.fulfill({ json: [] }))
    }
    await context.route('**/api/load_analytics_report', route => route.fulfill({ status: 503, json: { error: '测试报表暂不可用' } }))
    await context.route('**/api/load_config_templates', route => route.fulfill({ json: [] }))
    await context.route('**/api/load_tag_center', route => route.fulfill({ json: { tags: [], total: 0 } }))
    await context.route('**/api/list_auto_tag_rules', route => route.fulfill({ json: [] }))
    const version = '2.0.0-preview.' + 'release'.repeat(12)
    const diagnostic = '升级预检需要核对完整诊断：' + 'release-diagnostic-'.repeat(18)
    const center = {
      policy: { automaticCheck: false, checkIntervalMinutes: 1440, channel: 'stable', autoBackup: true, autoRollback: true, deferDays: 0, backupRetentionCount: 10, backupIncludeMedia: true },
      currentVersion: '0.1.0', currentChannel: 'stable', clientPlatform: 'web',
      release: { version, channel: 'stable', publishedAt: '2026-11-03T08:00:00Z', notes: [diagnostic], notesUrl: null, downloadUrl: null, sizeBytes: 100, sha256: null, minimumClientVersion: null, maximumClientVersion: null, minimumCloudVersion: null, maximumCloudVersion: null, minimumSchemaVersion: 1, targetSchemaVersion: 1, rollbackCompatible: true },
      update: { detected: true, available: true, deferred: false, deferredUntil: null, message: '发现可用版本' },
      compatibility: { status: 'compatible', clientVersion: '0.1.0', cloudVersion: '0.1.0', message: '版本兼容' },
      check: { configured: true, source: 'manifest', manifestUrlConfigured: true, checkedAt: '2026-11-03T08:00:00Z', error: null },
    }
    const preflight = { ok: false, targetVersion: version, checkedAt: '2026-11-03T08:00:00Z', checks: [{ code: 'fixture-check', status: 'blocked', label: '数据一致性', message: diagnostic }] }
    let saved: unknown
    let failCheck = true
    await context.route('**/api/{load_release_center,save_release_policy,check_for_updates,run_release_preflight}', async route => {
      const command = new URL(route.request().url()).pathname.split('/').pop()
      if (command === 'save_release_policy') { saved = route.request().postDataJSON().policy; await route.fulfill({ json: center }); return }
      if (command === 'check_for_updates' && failCheck) { await route.fulfill({ status: 503, json: { error: diagnostic } }); return }
      await route.fulfill({ json: command === 'run_release_preflight' ? { center, preflight } : center })
    })
    await page.goto('/')
    await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20000 })
    if (width <= 1024) {
      await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
      await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^设置/ }).click()
    } else await page.getByLabel('打开设置', { exact: true }).click()
    const settings = page.getByRole('dialog', { name: '系统设置', exact: true })
    await settings.getByRole('radio', { name: '高级', exact: true }).click()
    const card = settings.locator('.release-center-card')
    await expect(card.locator('.release-center-summary')).toContainText(version)
    await card.getByRole('button', { name: '迁移预检', exact: true }).click()
    await expect(card.locator('.release-preflight-list')).toContainText(diagnostic)
    await card.getByRole('button', { name: '立即检查', exact: true }).click()
    await expect(card.locator('.release-center-message')).toContainText(diagnostic)
    for (const fontSize of [16, 32]) for (const theme of ['light', 'dark']) {
      await page.evaluate(({ fontSize, theme }) => { document.documentElement.style.fontSize = `${fontSize}px`; document.documentElement.dataset.theme = theme }, { fontSize, theme })
      await expect.poll(() => card.evaluate(element => {
        const overflow = [...element.querySelectorAll('.release-center-summary > div, .release-center-summary strong, .release-notes, .release-preflight, .release-preflight-list > div, .release-center-message')].filter(node => node.scrollWidth > node.clientWidth + 1)
        // 同时检查父卡片，避免内部列整体撑宽时各子项仍误报为未溢出。
        if (element.scrollWidth > element.clientWidth + 1) overflow.push(element)
        return overflow.map(node => node.className || node.tagName)
      })).toEqual([])
      await card.scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(`release-${fontSize}-${theme}.png`) })
    }
    await card.getByRole('switch', { name: '自动检查更新', exact: true }).check()
    await card.getByRole('combobox', { name: '自动检查频率', exact: true }).selectOption('60')
    await card.getByRole('combobox', { name: '管理员延迟升级', exact: true }).selectOption('3')
    await card.getByRole('button', { name: '保存策略', exact: true }).click()
    await expect.poll(() => saved).toMatchObject({ automaticCheck: true, checkIntervalMinutes: 60, deferDays: 3 })
    failCheck = false
    await card.getByRole('button', { name: '立即检查', exact: true }).click()
    await expect(card.locator('.release-center-message')).toHaveText('发现可用版本')
  })
}