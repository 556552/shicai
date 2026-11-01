import { expect, test } from '@playwright/test'
import type { ActionCounterState } from '../../src/modules/actionCounterTypes'
import { mockFeedbackApp } from './feedback-fixture'

test('action counter keeps failed writes visible after refreshing its snapshot', async ({ context, page, isMobile }) => {
  await mockFeedbackApp(context)
  let readFails = true
  let saveFails = true
  let resetFails = true
  let counter: ActionCounterState = {
    actionWords: ['继续', '完成'], animationEnabled: false, clickCount: 12,
    configRevision: 1, counterEpoch: 1, createdAtMs: 1, effectPreset: 'float',
    hapticEnabled: false, lastClickedAtMs: null, name: '原名称', note: '原备注',
    scopeKey: 'topbar', scopeType: 'global', updatedAtMs: 1,
  }
  await page.route('**/api/load_action_counter', (route) => route.fulfill({
    status: readFails ? 400 : 200,
    json: readFails ? { error: '读取失败验证' } : counter,
  }))
  await page.route('**/api/save_action_counter_config', (route) => {
    if (saveFails) return route.fulfill({ status: 400, json: { error: '保存失败验证' } })
    const payload = route.request().postDataJSON() as Pick<ActionCounterState, 'name' | 'note' | 'actionWords' | 'animationEnabled' | 'hapticEnabled'>
    counter = { ...counter, ...payload, configRevision: counter.configRevision + 1 }
    return route.fulfill({ json: counter })
  })
  await page.route('**/api/reset_action_counter', (route) => {
    if (resetFails) return route.fulfill({ status: 400, json: { error: '清零失败验证' } })
    counter = { ...counter, clickCount: 0, counterEpoch: counter.counterEpoch + 1 }
    return route.fulfill({ json: counter })
  })
  // 清零暂沿用原有原生确认；用例只响应这条确认，不更改产品交互。
  page.on('dialog', (dialog) => dialog.accept())
  const panel = page.locator('.action-counter-panel')
  const openPanel = async () => {
    if (isMobile) await page.locator('.action-counter-trigger').click()
    else await page.getByRole('button', { name: '动作计数器设置', exact: true }).click()
    await expect(panel).toBeVisible()
  }
  const refreshSnapshot = async (trigger: () => Promise<unknown>) => {
    const refreshed = page.waitForResponse('**/api/load_action_counter')
    await trigger()
    await refreshed
    await expect(panel).toHaveAttribute('aria-busy', 'false')
    // 等待成功读取提交到界面后再查错误，避免仅匹配到被旧实现瞬间清掉的提示。
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }

  await page.goto('/')
  await expect(page.locator('.action-counter-trigger')).toContainText('读取失败')
  await openPanel()
  await expect(panel.getByRole('alert')).toContainText('读取失败验证')
  readFails = false
  await refreshSnapshot(() => panel.getByRole('button', { name: '重试', exact: true }).click())
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await panel.getByLabel('计数名称', { exact: true }).fill('待保存名称')
  const note = panel.getByRole('textbox', { name: '备注', exact: true })
  await note.fill('第一行草稿\n第二行草稿')
  await refreshSnapshot(() => panel.getByRole('button', { name: '保存', exact: true }).click())
  await expect(panel.getByRole('alert')).toContainText('保存失败验证')
  await expect(panel.getByLabel('计数名称', { exact: true })).toHaveValue('待保存名称')
  await expect(note).toHaveValue('第一行草稿\n第二行草稿')
  await refreshSnapshot(() => panel.getByRole('button', { name: '重新加载', exact: true }).click())
  await expect(panel.getByRole('alert')).toContainText('保存失败验证')
  saveFails = false
  await panel.getByRole('button', { name: '保存', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await openPanel()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  expect(counter.name).toBe('待保存名称')
  expect(counter.note).toBe('第一行草稿\n第二行草稿')

  await refreshSnapshot(() => panel.getByRole('button', { name: '清零', exact: true }).click())
  await expect(panel.getByRole('alert')).toContainText('清零失败验证')
  await refreshSnapshot(() => panel.getByRole('button', { name: '重新加载', exact: true }).click())
  await expect(panel.getByRole('alert')).toContainText('清零失败验证')
  resetFails = false
  await panel.getByRole('button', { name: '清零', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await openPanel()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  expect(counter.clickCount).toBe(0)
})

test('action counter note stays editable with large text', async ({ context, page, isMobile }, info) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 1000 })
  await mockFeedbackApp(context, { data: { settings: { theme: isMobile ? 'dark' : 'light' } } })
  let counter: ActionCounterState = { actionWords: ['继续'], animationEnabled: false, clickCount: 12, configRevision: 1, counterEpoch: 1, createdAtMs: 1, effectPreset: 'float', hapticEnabled: false, lastClickedAtMs: null, name: '练习次数', note: '备注', scopeKey: 'topbar', scopeType: 'global', updatedAtMs: 1 }
  await context.route('**/api/load_action_counter', route => route.fulfill({ json: counter }))
  await context.route('**/api/save_action_counter_config', route => {
    counter = { ...counter, ...route.request().postDataJSON(), configRevision: counter.configRevision + 1 }
    return route.fulfill({ json: counter })
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  if (isMobile) await page.locator('.action-counter-trigger').click()
  else await page.getByRole('button', { name: '动作计数器设置', exact: true }).click()
  const panel = page.locator('.action-counter-panel')
  const note = panel.getByRole('textbox', { name: '备注', exact: true })
  for (const size of [16, 32]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, size)
    await note.fill('完整备注')
    expect(await note.evaluate(element => {
      const style = getComputedStyle(element)
      return element.clientHeight >= Number.parseFloat(style.lineHeight) + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)
    })).toBe(true)
  }
  const content = '第一行备注\n第二行备注\n第三行备注\n最后一行备注'
  await note.fill(content)
  expect(await note.evaluate(element => { element.scrollTop = element.scrollHeight; return element.scrollTop > 0 })).toBe(true)
  await note.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('counter-large-text.png'), scale: 'css' })
  await panel.getByRole('button', { name: '保存', exact: true }).click()
  await expect(panel).toHaveCount(0)
  expect(counter.note).toBe(content)
})