import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('temporary fullscreen actions keep display observations and feedback in the current session', async ({ page, context, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'This audit reads the actual clipboard using Chromium permissions')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const requests: Array<{ stage: string; path: string; payload: unknown }> = []
  let stage = 'initialization'
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/\/api\/(?:record_display_observation|append_feedback_events|save_generation_history|record_product_event)$/.test(path)) {
      requests.push({ stage, path, payload: request.postDataJSON() as unknown })
    }
  })
  await openCategories(page, { settings: { resultDisplayMode: 'card' } })
  await page.route('**/api/pick_background_asset', (route) => route.fulfill({ json: null }))
  await page.route('**/api/get_background_asset', (route) => route.fulfill({ json: null }))
  const mobileNavigation = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobileNavigation.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await source.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = source.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  await panel.getByRole('textbox', { name: '临时素材标题', exact: true }).fill('临时全屏检验标题')
  await panel.getByRole('textbox', { name: '临时复杂素材内容', exact: true }).fill('问题：如何处理临时全屏结果？\n答案：仅在当前界面使用，不保存记录。\n' + '这里是用于查看原文与完整展开的临时正文。'.repeat(80))
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
  await source.getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(source).toHaveCount(0)
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).check()
  stage = 'main-generation'
  await page.getByTestId('generation-submit').focus()
  await page.keyboard.press('Control+Enter')
  const results = page.getByTestId('generation-results')
  await expect(results).toContainText('临时全屏检验标题')
  await page.waitForTimeout(250)
  stage = 'shortcut-copy'
  // 全局快捷键复用临时复制边界，序号原样保留，也不触发通知同步或产品记录。
  await page.keyboard.press('Control+Shift+C')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^1\. 问题：如何处理临时全屏结果？/)
  await page.waitForTimeout(250)
  stage = 'fullscreen-open'
  await results.getByTestId('generation-fullscreen').click()
  const fullscreen = page.getByRole('dialog', { name: '结果预览', exact: true })
  await expect(fullscreen).toBeVisible()
  const menu = fullscreen.getByRole('button', { name: '第 1 条结果更多操作', exact: true })
  stage = 'card-copy'
  await expect(menu).toBeVisible()
  await menu.click()
  await expect(page.getByRole('button', { name: '展示反馈', exact: true }).filter({ visible: true })).toHaveCount(0)
  await page.getByRole('button', { name: '复制', exact: true }).filter({ visible: true }).last().click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('临时')
  await page.waitForTimeout(250)
  stage = 'expand'
  // 主全屏直接展示完整原文，不再提供展开按钮；保护这一真实交互边界。
  await expect(fullscreen.getByRole('button', { name: '查看原文', exact: true })).toHaveCount(0)
  await expect(fullscreen).toContainText('这里是用于查看原文与完整展开的临时正文。')
  stage = 'whole-copy'
  await fullscreen.getByRole('button', { name: '复制结果', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('问题：如何处理临时全屏结果？')
  await page.waitForTimeout(250)
  stage = 'fullscreen-export'
  await fullscreen.getByRole('button', { name: '更多结果操作', exact: true }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出', exact: true }).filter({ visible: true }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.txt$/)
  await page.waitForTimeout(250)
  stage = 'share-copy-fallback'
  await fullscreen.getByRole('button', { name: '关闭全屏预览', exact: true }).click()
  await expect(fullscreen).toHaveCount(0)
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }))
  await results.getByRole('button', { name: '更多结果操作', exact: true }).click()
  await page.getByRole('dialog', { name: '结果操作', exact: true }).getByRole('button', { name: /查看原文与诊断/ }).click()
  await page.getByRole('dialog', { name: '查看原文与诊断', exact: true }).getByRole('button', { name: '分享', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('问题：如何处理临时全屏结果？')
  await page.waitForTimeout(250)
  await testInfo.attach('temporary-fullscreen-records', { body: JSON.stringify(requests, null, 2), contentType: 'application/json' })
  expect(requests.filter((request) => request.stage !== 'initialization')).toEqual([])
})