import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function openReviewQueue(context: BrowserContext, page: Page, count: number, longContent = false, sourceLabel = '') {
  const reviews = Array.from({ length: count }, (_, index) => ({
    id: index + 1, planId: index + 1, historyId: index + 1, sourceLabel, front: `复习卡片 ${index + 1}`,
    intervalLabel: '一天', effectiveDueAt: '2026-11-04 10:00:00', reviewCount: 0, status: 'pending',
    memoryState: 'learning', retrievability: 80, difficulty: 2, stabilityDays: 1, lapseCount: 0,
    note: longContent && index % 2 ? '不同长度的复习备注，验证卡片自然换行。'.repeat(4) : '',
    resultPreview: longContent ? '先回忆卡片内容，再检查完整的复习预览。'.repeat(index % 3 * 8 + 1) : '先回忆卡片内容', resultLength: 7, countRequested: 1,
  }))
  await mockFeedbackApp(context, { data: { memory: {
    dayCounts: [], dueReviews: reviews, upcomingReviews: [],
    summary: { completionRate: 0, dueCount: count, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: count, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: count, totalPlans: count, totalReviews: count },
  } } })
  await context.route('**/api/load_learning_overview', (route) => route.fulfill({ json: {
    activeSession: null, recentSessions: [], dueReviews: [],
    stats: { todayMinutes: 0, completedSessions: 0, attemptCount: 0, averageScore: 0, confidenceGap: 0, hintRate: 0, weakErrors: [] },
  } }))
  await context.route('**/api/load_memory_card_detail', (route) => route.fulfill({ json: {
    cardId: route.request().postDataJSON().id, front: '复习卡片 2', answer: '答案', hint: '', explanation: '', assets: [], payload: null,
  } }))
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'memory'))
  const loaded = page.waitForResponse('**/api/load_app_data')
  await context.route('**/api/load_app_resources', async (route) => {
    const data = await (await loaded).json()
    const slices: Record<string, unknown> = {
      memory: { memory: data.memory }, settings: { settings: data.settings, presets: data.presets },
      materials: { activeGroupId: data.activeGroupId, groups: data.groups, items: data.items, materialPage: data.materialPage },
    }
    const names = route.request().postDataJSON().resources as string[]
    await route.fulfill({ json: { resources: Object.fromEntries(names.map((name) => [name, slices[name] ?? {}])), versions: Object.fromEntries(names.map((name) => [name, 1])) } })
  })
  await page.goto('/')
  const queue = page.getByRole('group', { name: '当前复习顺序', exact: true })
  await expect(queue.locator('.memory-review-row').first()).toBeVisible()
  return queue
}

test('dragging changes the current review order and the card started first', async ({ browserName, context, isMobile, page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const queue = await openReviewQueue(context, page, 3)
  const titles = queue.locator('.memory-review-main > strong')
  const handle = queue.getByRole('button', { name: '拖动排序 复习卡片 2', exact: true })
  const target = queue.locator('.memory-review-row').first()
  await expect(handle).toBeVisible()
  // 居中目标行，避免只居中手柄时，上方行虽部分可见但拖动落点被固定顶栏遮住。
  await target.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }))
  await expect(handle).toBeInViewport()
  await expect(target).toBeInViewport()
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 4 }
  expect(await handle.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), start)).toBe(true)
  expect(await target.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), end)).toBe(true)
  if (isMobile && browserName === 'chromium') {
    const session = await context.newCDPSession(page)
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
      await expect(target).toHaveAttribute('data-reorder-edge', 'top')
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally { await session.detach() }
  } else {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 8 })
    await expect(target).toHaveAttribute('data-reorder-edge', 'top')
    await page.mouse.up()
  }
  await expect(titles).toHaveText(['复习卡片 2', '复习卡片 1', '复习卡片 3'])
  expect(await queue.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.MEMORY_ORDER_VISUAL_CHECK) await queue.screenshot({ path: `/tmp/shicai-memory-order-${testInfo.project.name}.png` })
  await target.getByRole('button', { name: '下移复习卡片', exact: true }).click()
  await expect(titles).toHaveText(['复习卡片 1', '复习卡片 2', '复习卡片 3'])
  await handle.press('Alt+ArrowUp')
  await expect(titles).toHaveText(['复习卡片 2', '复习卡片 1', '复习卡片 3'])
  await page.getByRole('radio', { name: '进展', exact: true }).click()
  await page.getByRole('radio', { name: '今天', exact: true }).click()
  await expect(titles).toHaveText(['复习卡片 2', '复习卡片 1', '复习卡片 3'])

  const detail = page.waitForRequest('**/api/load_memory_card_detail')
  await page.getByRole('button', { name: '开始复习 3 项', exact: true }).click()
  expect((await detail).postDataJSON()).toEqual({ id: 2 })
  await expect(page.getByRole('dialog', { name: '主动回忆', exact: true })).toBeVisible()
})

test('lifting a second finger leaves the active review drag intact', async ({ browserName, context, isMobile, page }) => {
  test.skip(browserName !== 'chromium' || !isMobile, '双指触控使用 Chromium 原生输入')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const queue = await openReviewQueue(context, page, 3)
  const source = queue.getByRole('button', { name: '拖动排序 复习卡片 2', exact: true })
  const other = queue.getByRole('button', { name: '拖动排序 复习卡片 1', exact: true })
  const target = queue.locator('.memory-review-row').first()
  await source.scrollIntoViewIfNeeded()
  await expect(other).toBeInViewport()
  const from = (await source.boundingBox())!
  const to = (await target.boundingBox())!
  const second = (await other.boundingBox())!
  const start = { id: 1, x: from.x + from.width / 2, y: from.y + from.height / 2 }
  const end = { id: 1, x: to.x + to.width / 2, y: to.y + to.height / 4 }
  const secondary = { id: 2, x: second.x + second.width / 2, y: second.y + second.height / 2 }
  const session = await context.newCDPSession(page)
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
    await expect(target).toHaveAttribute('data-reorder-edge', 'top')
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [secondary] })
    // CDP 的 touchEnd 指定要抬起的手指，主指仍保持按下。
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [secondary] })
    await expect(target).toHaveAttribute('data-reorder-edge', 'top')
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [end] })
  } finally { await session.detach() }
  await expect(queue.locator('.memory-review-main > strong')).toHaveText(['复习卡片 2', '复习卡片 1', '复习卡片 3'])
  await expect(queue.locator('[data-dragging]')).toHaveCount(0)
})

test('a long review queue retains its existing up and down controls', async ({ context, isMobile, page }) => {
  test.skip(isMobile, '长队列上下移动只需一条桌面回归')
  const queue = await openReviewQueue(context, page, 50)
  await expect(queue.locator('.memory-review-row')).toHaveCount(40)
  await expect(queue.getByRole('button', { name: /^拖动排序/ })).toHaveCount(0)
  const first = queue.locator('.memory-review-row').first()
  await first.getByRole('button', { name: '下移复习卡片', exact: true }).click()
  await expect(first.locator('.memory-review-main > strong')).toHaveText('复习卡片 2')
  const boundary = queue.locator('.memory-review-row').filter({ has: page.getByText('复习卡片 40', { exact: true }) })
  const down = boundary.getByRole('button', { name: '下移复习卡片', exact: true })
  await down.click()
  await expect(queue.locator('.memory-review-row')).toHaveCount(50)
  await expect(queue.locator('.memory-review-row').nth(40).locator('.memory-review-main > strong')).toHaveText('复习卡片 40')
  await expect(down).toBeFocused()
})

for (const fontSize of [16, 32]) test(`long review queues append variable-height cards without moving existing rows at ${fontSize}px`, async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const queue = await openReviewQueue(context, page, 120, true)
  await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
  const rows = queue.locator('.memory-review-row')
  // 首屏仍有挂载上限，长标题、备注和大字号不再进入固定行高估算。
  await expect(rows).toHaveCount(40)
  const next = queue.getByRole('button', { name: '显示更多复习（40/120）', exact: true })
  // content-visibility 会在滚入视口时补算行高；等控件可点击后再采样锚点。
  await next.click({ trial: true })
  const last = rows.nth(39)
  const top = await last.evaluate(element => element.getBoundingClientRect().top)
  await next.click()
  await expect(rows).toHaveCount(80)
  await expect(rows.nth(40)).toBeFocused()
  expect(Math.abs(await last.evaluate(element => element.getBoundingClientRect().top) - top)).toBeLessThanOrEqual(2)
  await queue.getByRole('button', { name: '显示更多复习（80/120）', exact: true }).click()
  await expect(rows).toHaveCount(120)
  await expect(queue.getByRole('button', { name: /^显示更多复习/ })).toHaveCount(0)
  await rows.last().scrollIntoViewIfNeeded()
  await expect(rows.last().locator('.memory-review-main > strong')).toHaveText('复习卡片 120')
  expect(await queue.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await rows.first().getByRole('button', { name: '下移复习卡片', exact: true }).click()
  await expect(rows.first().locator('.memory-review-main > strong')).toHaveText('复习卡片 2')
})

test('review dialog headers and final actions remain readable with large text in narrow and short viewports', async ({ browser, baseURL }, info) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    await page.route('**/api/load_config_templates', route => route.fulfill({ json: [] }))
    const sourceLabel = '项目产品规范与客户反馈整理：移动端交互、无障碍阅读与多语言内容处理的实施说明（团队知识资料第六版，包含导入规范、历史版本与验收记录）'
    const answer = '长答案需完整阅读后再评级。'.repeat(80) + '【答案结束】'
    await openReviewQueue(context, page, 1, false, sourceLabel)
    await context.route('**/api/load_memory_card_detail', route => route.fulfill({ json: { cardId: 1, front: sourceLabel, answer, hint: '', explanation: answer, assets: [], payload: null } }))
    await context.route('**/api/load_memory_timeline', route => route.fulfill({ json: [{ id: 1, planId: 1, stage: 1, status: 'pending', intervalLabel: '一天', effectiveDueAt: '2026-11-16 19:00', rating: null, sourceLabel }] }))
    for (const timeline of [true, false]) {
      await page.getByRole('button', { name: timeline ? '查看完整复习时间轴' : '开始主动回忆', exact: true }).first().click()
      const dialog = page.getByRole('dialog', { name: timeline ? '完整复习时间轴' : '主动回忆', exact: true })
      const panel = dialog.locator('.memory-dialog-panel')
      for (const [width, height] of [[320, 844], [768, 1024], [667, 375]]) {
        await page.setViewportSize({ width, height })
        await page.evaluate(async () => { document.documentElement.style.fontSize = '32px'; await document.fonts.ready })
        await panel.evaluate(element => { element.scrollTop = 0; element.querySelector('.memory-dialog-body')!.scrollTop = 0 })
        const clipped = await dialog.locator('.memory-dialog-header').evaluate(header => {
          const bounds = header.getBoundingClientRect()
          return [...header.querySelectorAll('strong,p,.eyebrow,button')].filter(element => {
            const box = element.getBoundingClientRect()
            return box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1
          }).map(element => element.textContent || element.getAttribute('aria-label'))
        })
        await page.screenshot({ path: info.outputPath(`${timeline ? 'timeline' : 'study'}-${width}-header.png`) })
        expect.soft(clipped, 'header text and close target stay inside their own row').toEqual([])
        const finalAction = dialog.getByRole('button', { name: timeline ? '关闭' : '显示内容', exact: true })
        const readableContent = timeline ? dialog.locator('.memory-timeline-node').last() : finalAction
        await readableContent.scrollIntoViewIfNeeded()
        await expect(readableContent).toBeInViewport({ ratio: 1 })
        await finalAction.scrollIntoViewIfNeeded()
        await expect(finalAction).toBeInViewport({ ratio: 1 })
        await finalAction.click({ trial: true })
      }
      if (!timeline) {
        // 合法长来源名不挤掉正文；答案末尾和最终评级都能滚动到达。
        await page.setViewportSize({ width: 320, height: 844 })
        await dialog.getByRole('button', { name: '显示内容', exact: true }).click()
        await expect(dialog.locator('.memory-card-answer p')).toHaveText(answer)
        const lastRating = dialog.getByRole('button', { name: '已掌握 移出计划', exact: true })
        await lastRating.scrollIntoViewIfNeeded()
        await expect(lastRating).toBeInViewport({ ratio: 1 })
        await lastRating.click({ trial: true })
        await page.screenshot({ path: info.outputPath('study-long-answer-320.png') })
      }
      await dialog.getByRole('button', { name: timeline ? '关闭时间轴' : '关闭复习', exact: true }).click()
      await expect(dialog).toBeHidden()
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.evaluate(() => { document.documentElement.style.fontSize = '16px' })
    }
  } finally { await context.close() }
})