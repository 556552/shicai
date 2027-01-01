import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { TimerSession, TimerState } from '../../src/modules/timerTypes'
import { mockFeedbackApp } from './feedback-fixture'

// 短内容必须完整显示，正文末尾只留设计内边距，同时保留原弹层高度上限。
async function expectFittedTimer(page: Page, maxHeight: number) {
  const surface = page.locator('.timer-widget .native-popover')
  const body = surface.locator('.timer-panel-body')
  await expect(body.locator(':scope > :last-child')).toBeInViewport({ ratio: 1 })
  await expect.poll(() => body.evaluate(element => {
    const bottom = element.lastElementChild!.getBoundingClientRect().bottom
    return Math.abs(element.getBoundingClientRect().bottom - bottom - parseFloat(getComputedStyle(element).paddingBottom))
  })).toBeLessThanOrEqual(1)
  expect((await surface.boundingBox())!.height).toBeLessThanOrEqual(maxHeight)
}

function timerState(activeSession: TimerSession | null = null): TimerState {
  return {
    activeSession,
    preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false },
    recentRecords: [],
    serverNowMs: Date.now(),
  }
}

async function mockTimer(context: BrowserContext, page: Page, options: { delayed?: boolean; failedLoads?: number; active?: TimerSession } = {}) {
  await mockFeedbackApp(context)
  const state = timerState(options.active)
  let loads = 0
  let lists = 0
  let notificationWrites = 0
  let release = () => {}
  const ready = options.delayed ? new Promise<void>((resolve) => { release = resolve }) : Promise.resolve()
  await page.route('**/api/load_timer_state', async (route) => {
    loads += 1
    await ready
    await route.fulfill(loads <= (options.failedLoads ?? 0)
      ? { status: 400, json: { error: '计时服务离线验证' } }
      : { json: state })
  })
  await page.route('**/api/list_timer_records', (route) => {
    lists += 1
    return route.fulfill(lists === 1 ? { status: 400, json: { error: '记录读取失败验证' } } : {
      json: { hasMore: false, items: [], limit: 50, offset: 0, summary: { cancelledCount: 0, completedCount: 0, countdownCount: 0, countupCount: 0, openEndedCount: 0, totalDurationMs: 0 }, total: 0 },
    })
  })
  await page.route('**/api/save_timer_preferences', (route) => {
    notificationWrites += Number(Boolean(route.request().postDataJSON().notificationsEnabled))
    return route.fulfill({ json: state })
  })
  return { state, release: () => release(), stats: () => ({ loads, lists, notificationWrites }) }
}

test('timer view switch keeps both labels and click targets intact with a long history', async ({ context, page, isMobile }, info) => {
  await page.setViewportSize(isMobile ? { width: 393, height: 852 } : { width: 1440, height: 900 })
  await mockFeedbackApp(context)
  const now = Date.now()
  const items = Array.from({ length: 11 }, (_, index) => ({
    id: index + 1, name: `专注 ${index + 1}`, note: '阅读记录', status: 'completed', mode: 'countup',
    clientSessionId: `timer-history-${index}`, revision: 1, completionPolicy: 'manual',
    startedAtMs: now - 60_000, endedAtMs: now, accumulatedMs: 60_000, targetDurationMs: 60_000,
    runningSinceMs: null, pausedSinceMs: null,
  }))
  await page.route('**/api/list_timer_records', route => route.fulfill({ json: {
    items, hasMore: false, limit: 50, offset: 0, total: items.length,
    summary: { completedCount: items.length, countupCount: items.length, cancelledCount: 0, countdownCount: 0, openEndedCount: 0, totalDurationMs: items.length * 60_000 },
  } }))
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  const panel = page.locator('.timer-panel')
  const tabs = panel.getByRole('radiogroup', { name: '计时器视图' })
  await tabs.getByRole('radio', { name: '记录', exact: true }).click()
  const records = panel.locator('.timer-record')
  await expect(records).toHaveCount(items.length)
  // 子按钮本身可能仍有正常高度，但超出分段轨道的部分会被裁掉。
  const track = await tabs.boundingBox()
  for (const button of await tabs.getByRole('radio').all()) {
    const box = await button.boundingBox()
    expect(box!.y).toBeGreaterThanOrEqual(track!.y)
    expect(box!.y + box!.height).toBeLessThanOrEqual(track!.y + track!.height)
  }
  await page.screenshot({ path: info.outputPath('timer-history.png'), scale: 'css' })
  await records.last().scrollIntoViewIfNeeded()
  await expect(records.last()).toBeInViewport()
  await tabs.getByRole('radio', { name: '计时', exact: true }).click()
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
})

test('timer record retry reloads the failed list independently of the timer snapshot', async ({ context, page }) => {
  const backend = await mockTimer(context, page)
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  const panel = page.locator('.timer-panel')
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  await panel.getByRole('radio', { name: '记录', exact: true }).click()
  await expect(panel.getByRole('alert')).toContainText('记录读取失败验证')
  // 主快照读取成功不能把尚未恢复的记录列表误报为已载入。
  const refreshed = page.waitForResponse('**/api/load_timer_state')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await refreshed
  await expect(panel.getByRole('alert')).toContainText('记录读取失败验证')
  const loads = backend.stats().loads
  await panel.getByRole('button', { name: '重试读取记录', exact: true }).click()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await expect(panel.getByText('暂无匹配的计时记录', { exact: true })).toBeVisible()
  expect(backend.stats()).toMatchObject({ loads, lists: 2 })
})

test('timer calibration and denied notifications use recoverable compact status panels', async ({ context, page, isMobile }) => {
  const backend = await mockTimer(context, page, { delayed: true })
  await context.addInitScript(() => {
    class DeniedNotification {
      static permission = 'denied'
      static async requestPermission() { return 'denied' }
    }
    Object.defineProperty(window, 'Notification', { configurable: true, value: DeniedNotification })
  })
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  const panel = page.locator('.timer-panel')
  const surface = page.locator(isMobile ? '.timer-sheet' : '.timer-widget .native-popover')
  const compactStatus = async (message: string) => {
    await expect(panel.getByRole('status')).toContainText(message)
    await expect(panel.locator('input, textarea, select')).toHaveCount(0)
    if (!isMobile) {
      await expect(surface).toHaveCSS('width', '520px')
      await expectFittedTimer(page, 480)
    } else {
      for (const button of await panel.locator('.timer-status-actions button').all()) {
        await expect.poll(async () => (await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  await compactStatus('正在校准')
  backend.release()
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  await panel.getByRole('spinbutton').fill('525601')
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeDisabled()
  await expect(panel.getByRole('status')).toHaveText('请填写 1–525600 之间的分钟数')
  await panel.getByRole('spinbutton').fill('25')
  // 授权被拒绝会卸下 checkbox，使用普通点击并检查结果，避免 check 等待不存在的勾选态。
  await panel.getByRole('checkbox', { name: '系统通知', exact: true }).click()
  await compactStatus('系统通知未授权')
  expect(backend.stats().notificationWrites).toBe(0)
  await panel.getByRole('button', { name: '重新连接', exact: true }).click()
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  await expect(panel.getByRole('checkbox', { name: '系统通知', exact: true })).not.toBeChecked()
  if (!isMobile) await expectFittedTimer(page, 720)
})

test('timer keeps a cached active session visible while reconnecting and after failed retries', async ({ context, page, isMobile }) => {
  const now = Date.now()
  const active: TimerSession = {
    accumulatedMs: 10_000, clientSessionId: 'cached-timer-recovery', completionPolicy: 'manual', contextLabel: '验证', contextModule: 'generator',
    createdAtMs: now - 10_000, endedAtMs: null, id: 10, mode: 'countdown', name: '缓存中的专注', note: '', pausedSinceMs: null,
    revision: 1, runningSinceMs: now - 10_000, startedAtMs: now - 10_000, status: 'running', targetDurationMs: 1_500_000, updatedAtMs: now,
  }
  const backend = await mockTimer(context, page, { active, delayed: true, failedLoads: 5 })
  await context.addInitScript((cached) => localStorage.setItem('shicai.timer.state.v1', JSON.stringify(cached)), backend.state)
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  const panel = page.locator('.timer-panel')
  await expect(panel.getByText('缓存中的专注', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: '暂停', exact: true })).toBeDisabled()
  await expect(panel.locator('.timer-status-actions')).toHaveCount(0)
  if (!isMobile) await expectFittedTimer(page, 720)
  backend.release()
  await expect(panel.getByRole('alert')).toContainText('计时服务暂不可用', { timeout: 20_000 })
  expect(backend.stats().loads).toBe(5)
  await expect(panel.getByText('缓存中的专注', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: '暂停', exact: true })).toBeDisabled()
  await panel.getByRole('button', { name: '重新连接', exact: true }).click()
  await expect(panel.getByRole('button', { name: '暂停', exact: true })).toBeEnabled()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  expect(backend.stats().loads).toBe(6)
})

test('timer preserves failed writes and drafts until the command succeeds', async ({ context, page }) => {
  await mockFeedbackApp(context)
  let state = timerState()
  const failing = new Set(['start_timer', 'pause_timer', 'finish_timer'])
  await page.route('**/api/load_timer_state', (route) => route.fulfill({ json: state }))
  for (const command of ['start_timer', 'pause_timer', 'finish_timer']) {
    await page.route(`**/api/${command}`, (route) => {
      if (failing.has(command)) return route.fulfill({ status: 400, json: { error: `${command}失败验证` } })
      const now = Date.now()
      const payload = route.request().postDataJSON()
      if (command === 'start_timer') {
        state = { ...state, activeSession: {
          ...payload, accumulatedMs: 0, createdAtMs: now, endedAtMs: null, id: 20, note: '', pausedSinceMs: null,
          revision: 1, runningSinceMs: now, startedAtMs: now, status: 'running', updatedAtMs: now,
        } }
      } else if (command === 'pause_timer' && state.activeSession) {
        state = { ...state, activeSession: { ...state.activeSession, pausedSinceMs: now, revision: 2, runningSinceMs: null, status: 'paused' } }
      } else if (command === 'finish_timer') {
        state = { ...state, activeSession: null }
      }
      return route.fulfill({ json: state })
    })
  }
  const panel = page.locator('.timer-panel')
  const failAndRefresh = async (command: string, label: string) => {
    const refreshed = page.waitForResponse('**/api/load_timer_state')
    await panel.getByRole('button', { name: label, exact: true }).click()
    await refreshed
    // 读取成功提交后再检查，防止只捕捉到随后被旧实现清掉的短暂错误。
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(panel.getByRole('alert')).toContainText(`${command}失败验证`, { timeout: 1_000 })
  }
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  await panel.getByLabel('计时名称', { exact: true }).fill('待开始的计时')
  await failAndRefresh('start_timer', '开始计时')
  await expect(panel.getByLabel('计时名称', { exact: true })).toHaveValue('待开始的计时')
  failing.delete('start_timer')
  await panel.getByRole('button', { name: '开始计时', exact: true }).click()
  await expect(panel.getByRole('button', { name: '暂停', exact: true })).toBeEnabled()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await panel.getByLabel('计时名称', { exact: true }).fill('尚未完成的草稿')
  const note = panel.getByRole('textbox', { name: '备注', exact: true })
  await note.fill('第一行草稿\n第二行草稿')
  await failAndRefresh('pause_timer', '暂停')
  await expect(panel.getByLabel('计时名称', { exact: true })).toHaveValue('尚未完成的草稿')
  await expect(note).toHaveValue('第一行草稿\n第二行草稿')
  failing.delete('pause_timer')
  await panel.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(panel.getByRole('button', { name: '继续', exact: true })).toBeEnabled()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await failAndRefresh('finish_timer', '完成')
  await expect(panel.getByLabel('计时名称', { exact: true })).toHaveValue('尚未完成的草稿')
  await expect(note).toHaveValue('第一行草稿\n第二行草稿')
  failing.delete('finish_timer')
  await panel.getByRole('button', { name: '完成', exact: true }).click()
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  await expect(panel.getByRole('alert')).toHaveCount(0)
})

test('timer ignores handled or composing Escape before closing on an ordinary Escape', async ({ context, page }) => {
  await mockTimer(context, page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')
  await page.locator('.timer-trigger').click()
  const panel = page.locator('.timer-panel')
  await expect(panel.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  const name = panel.getByLabel('计时名称', { exact: true })
  await name.fill('输入法候选中的计时草稿')
  const expectDraft = async () => {
    await expect(page.locator('.timer-trigger')).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 })
    await expect(panel).toBeVisible({ timeout: 1_000 })
    await expect(name).toHaveValue('输入法候选中的计时草稿')
  }
  await name.evaluate((element) => element.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, cancelable: true, isComposing: true,
  })))
  await expectDraft()
  // 兼容只用 229 表达输入法状态的浏览器，不把取消候选当成关闭浮层。
  await name.evaluate((element) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    Object.defineProperty(event, 'keyCode', { value: 229 })
    element.dispatchEvent(event)
  })
  await expectDraft()
  await name.evaluate((element) => {
    element.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  await expectDraft()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})