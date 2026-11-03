import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { ActionCounterState } from '../../src/modules/actionCounterTypes'
import { mockFeedbackApp } from './feedback-fixture'

const preferenceKey = 'random-token-studio:action-counter-effect:v1:global:topbar'

async function mockCounter(context: BrowserContext) {
  await mockFeedbackApp(context)
  let counter: ActionCounterState = {
    actionWords: ['继续'], animationEnabled: true, clickCount: 0,
    configRevision: 1, counterEpoch: 1, createdAtMs: 1, effectPreset: 'float',
    hapticEnabled: false, lastClickedAtMs: null, name: '动画测试', note: '',
    scopeKey: 'topbar', scopeType: 'global', updatedAtMs: 1,
  }
  await context.route('**/api/load_action_counter', route => route.fulfill({ json: counter }))
  await context.route('**/api/save_action_counter_config', route => {
    counter = { ...counter, ...route.request().postDataJSON(), configRevision: counter.configRevision + 1 }
    return route.fulfill({ json: counter })
  })
  await context.route('**/api/increment_action_counter', route => {
    const { delta } = route.request().postDataJSON() as { delta: number }
    counter = { ...counter, clickCount: counter.clickCount + delta, lastClickedAtMs: Date.now() }
    return route.fulfill({ json: counter })
  })
}

async function openCounterSettings(page: Page) {
  if (await page.locator('.action-counter-panel').isVisible()) return
  if ((page.viewportSize()?.width ?? 1280) < 1024) await page.locator('.action-counter-trigger').click()
  else await page.getByRole('button', { name: '动作计数器设置', exact: true }).click()
  await expect(page.locator('.action-counter-panel')).toBeVisible()
}

async function closeCounterSettings(page: Page) {
  if (!await page.locator('.action-counter-panel').isVisible()) return
  await page.keyboard.press('Escape')
  await expect(page.locator('.action-counter-panel')).toHaveCount(0)
}

async function openShowcase(page: Page) {
  await closeCounterSettings(page)
  await openCounterSettings(page)
  await page.locator('.action-counter-panel').getByRole('button', { name: /^(预览并设置点击动画|打开 Spider-Verse 展台)$/ }).click()
  const showcase = page.locator('.spider-verse-showcase-overlay')
  await expect(showcase).toBeVisible()
  await expect(showcase.getByRole('button', { name: '应用到点击动画', exact: true })).toBeVisible()
  return showcase
}

async function expectClickEffect(page: Page, pack: string, durationMs: number, showQuotes: boolean) {
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await openCounterSettings(page)
    await page.locator('.action-counter-sheet-click').click()
  } else await page.locator('.action-counter-trigger').click()
  const effect = page.locator('.spider-verse-viewport')
  await expect(effect).toHaveAttribute('data-pack', pack)
  await expect(effect).toHaveAttribute('data-quote', `${showQuotes}`)
  expect(await effect.evaluate(element => (element as HTMLElement).style.getPropertyValue('--spider-media-duration'))).toBe(`${durationMs}ms`)
  if (pack === 'noir') await expect(effect).toHaveCSS('animation-duration', `${durationMs / 1000}s`)
  if (showQuotes) await expect(effect.locator('.spider-verse-quote strong')).toBeVisible()
  else await expect(effect.locator('.spider-verse-quote')).toHaveCount(0)
  await closeCounterSettings(page)
}

test.beforeEach(async ({ context, page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1280, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await mockCounter(context)
  await page.goto('/')
  await expect(page.locator('.action-counter-trigger')).toBeEnabled({ timeout: 20_000 })
})

test('applied animation theme, duration and captions survive a reload and affect real clicks', async ({ page }) => {
  let showcase = await openShowcase(page)
  await showcase.getByRole('navigation', { name: '镜头包' }).getByRole('button', { name: 'Noir', exact: true }).click()
  await showcase.getByRole('combobox', { name: '点击动画时长', exact: true }).selectOption('2400')
  await showcase.getByLabel('显示台词字幕', { exact: true }).uncheck()
  await showcase.getByRole('button', { name: '应用到点击动画', exact: true }).click()
  await expect(showcase).toHaveCount(0)
  await expectClickEffect(page, 'noir', 2400, false)

  await page.reload()
  await expect(page.locator('.action-counter-trigger')).toBeEnabled()
  showcase = await openShowcase(page)
  await expect(showcase.getByRole('button', { name: 'Noir', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(showcase.getByRole('combobox', { name: '点击动画时长', exact: true })).toHaveValue('2400')
  await expect(showcase.getByLabel('显示台词字幕', { exact: true })).not.toBeChecked()
  await showcase.getByRole('button', { name: '关闭展台', exact: true }).click()
  await expectClickEffect(page, 'noir', 2400, false)

  showcase = await openShowcase(page)
  await showcase.getByRole('button', { name: '经典台词', exact: true }).click()
  await showcase.getByLabel('显示台词字幕', { exact: true }).check()
  await showcase.getByRole('button', { name: '应用到点击动画', exact: true }).click()
  await expect(showcase).toHaveCount(0)
  await expectClickEffect(page, 'spider-quotes', 2400, true)
})

test('closing discards preview changes and defaults remain a draft until applied', async ({ page }) => {
  let showcase = await openShowcase(page)
  await showcase.getByRole('button', { name: 'Noir', exact: true }).click()
  await showcase.getByRole('combobox', { name: '点击动画时长', exact: true }).selectOption('2400')
  await showcase.getByLabel('显示台词字幕', { exact: true }).uncheck()
  await showcase.getByRole('button', { name: '应用到点击动画', exact: true }).click()
  const saved = await page.evaluate(key => localStorage.getItem(key), preferenceKey)

  showcase = await openShowcase(page)
  await showcase.getByRole('button', { name: '经典台词', exact: true }).click()
  await showcase.getByRole('combobox', { name: '点击动画时长', exact: true }).selectOption('6000')
  await showcase.getByLabel('显示台词字幕', { exact: true }).check()
  await showcase.getByRole('button', { name: '关闭展台', exact: true }).click()
  expect(await page.evaluate(key => localStorage.getItem(key), preferenceKey)).toBe(saved)
  await expectClickEffect(page, 'noir', 2400, false)

  showcase = await openShowcase(page)
  await showcase.getByRole('button', { name: '恢复默认设置', exact: true }).click()
  await expect(showcase.getByRole('button', { name: '经典台词', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(showcase.getByRole('combobox', { name: '点击动画时长', exact: true })).toHaveValue('4800')
  await expect(showcase.getByLabel('显示台词字幕', { exact: true })).toBeChecked()
  expect(await page.evaluate(key => localStorage.getItem(key), preferenceKey)).toBe(saved)
  await showcase.getByRole('button', { name: '关闭展台', exact: true }).click()
  await expectClickEffect(page, 'noir', 2400, false)

  showcase = await openShowcase(page)
  await showcase.getByRole('button', { name: '恢复默认设置', exact: true }).click()
  await showcase.getByRole('button', { name: '应用到点击动画', exact: true }).click()
  await expectClickEffect(page, 'spider-quotes', 4800, true)
})

test('mobile settings reach the showcase, hidden captions stay hidden and video pause controls work', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openCounterSettings(page)
  await page.getByRole('button', { name: '预览并设置点击动画', exact: true }).click()
  const showcase = page.locator('.spider-verse-showcase-overlay')
  const stage = showcase.locator('.spider-verse-showcase-stage')
  const video = stage.locator('video')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate(element => element.paused)).toBe(false)
  await showcase.getByRole('button', { name: '暂停自动播放', exact: true }).click()
  await expect.poll(() => video.evaluate(element => element.paused)).toBe(true)
  await expect(stage.locator('.spider-verse-quote strong')).toHaveText('能力越大，责任越大。')
  await showcase.getByLabel('显示台词字幕', { exact: true }).uncheck()
  await expect(stage.locator('.spider-verse-quote')).toHaveCount(0)
  await expect(stage).not.toContainText('能力越大，责任越大。')
  await showcase.getByLabel('显示台词字幕', { exact: true }).check()
  await expect(stage.locator('.spider-verse-quote strong')).toHaveText('能力越大，责任越大。')
  await showcase.getByRole('button', { name: '开始自动播放', exact: true }).click()
  await expect.poll(() => video.evaluate(element => element.paused)).toBe(false)

  // 页面真实滚动容器中操作底部选项，防止移动端新增控件被固定高度裁掉。
  for (const control of [showcase.getByRole('combobox', { name: '点击动画时长', exact: true }), showcase.getByRole('button', { name: '应用到点击动画', exact: true }), showcase.getByRole('button', { name: '恢复默认设置', exact: true })]) {
    await control.scrollIntoViewIfNeeded()
    await expect(control).toBeInViewport()
    expect(await control.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return rect.left >= 0 && rect.right <= innerWidth && element.contains(hit)
    })).toBe(true)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('effect-preferences-mobile.png'), scale: 'css' })
  await showcase.getByRole('button', { name: '应用到点击动画', exact: true }).click()
  await expect(showcase).toHaveCount(0)
  await expect(page.locator('.action-counter-panel')).toHaveCount(0)
})