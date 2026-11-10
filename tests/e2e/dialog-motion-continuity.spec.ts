import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const scrollSelectors = ['.material-library-page', '.material-library-grid', '.material-category-list', '.content-pane', '.workspace', '.material-library-dialog-body', '.material-list']

async function scrollPositions(page: Page) {
  return page.evaluate((selectors) => ({
    document: [scrollX, scrollY],
    containers: selectors.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)].map((element, index) => ({ selector, index, x: element.scrollLeft, y: element.scrollTop }))),
  }), scrollSelectors)
}

async function samplePanel(dialog: Locator, close = false) {
  return dialog.evaluate(async (element, dismiss) => {
    if (dismiss) {
      element.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click()
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    const overlay = element.parentElement!
    const animations = [...element.getAnimations(), ...overlay.getAnimations()]
    // CSS 动画暂停到确定进度，避免依赖机器速度或截图恰好落在哪一帧。
    for (const animation of animations) animation.pause()
    const samples = [0, 0.25, 0.5, 1].map((progress) => {
      for (const animation of animations) animation.currentTime = Number(animation.effect!.getComputedTiming().duration) * progress
      const box = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return { progress, x: box.x, y: box.y, width: box.width, height: box.height, transform: style.transform, opacity: Number(style.opacity) }
    })
    const animationNames = animations.map((animation) => (animation as CSSAnimation).animationName)
    const durations = animations.map((animation) => Number(animation.effect!.getComputedTiming().duration))
    for (const animation of animations) animation.finish()
    return { animationNames, durations, samples }
  }, close)
}

for (const [width, height] of [[1440, 844], [390, 844], [844, 390]]) {
  test(`creation dialogs keep geometry and background scroll while opening and closing at ${width}×${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height })
    await openCategories(page, { groups: Array.from({ length: 50 }, (_, index) => ({ id: index + 1, name: `滚动素材库 ${index + 1}`, categoryId: 1 })) })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
    const rootTrigger = page.getByRole('button', { name: '新建素材库', exact: true })
    // 用户已浏览到目录深处；键盘激活入口不应让 autoFocus 或关闭后的还焦点重置阅读位置。
    await page.locator('.material-library-page').evaluate((element) => { element.scrollTop = 240 })
    await page.locator('.material-library-grid').evaluate((element) => { element.scrollTop = 240 })
    await rootTrigger.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }))
    const before = await scrollPositions(page)
    await page.keyboard.press('Enter')
    await expect(dialog.getByRole('textbox', { name: '新素材库名称', exact: true })).toBeFocused()
    const opening = await samplePanel(dialog)
    const openScroll = await scrollPositions(page)
    const closing = await samplePanel(dialog, true)
    await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
    await expect(rootTrigger).toBeFocused()
    const after = await scrollPositions(page)

    // 再覆盖已打开素材内容之上的嵌套创建层，避免返回时移动底层弹窗。
    await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
    const library = page.locator('.material-library-dialog')
    await library.getByRole('checkbox', { name: '选择素材', exact: true }).check()
    const nestedTrigger = library.getByRole('combobox', { name: '更多批量操作', exact: true })
    await nestedTrigger.scrollIntoViewIfNeeded()
    await nestedTrigger.focus()
    const parentBefore = await scrollPositions(page)
    await nestedTrigger.selectOption('new')
    await expect(dialog.getByRole('textbox', { name: '新素材库名称', exact: true })).toBeFocused()
    const nestedOpening = await samplePanel(dialog)
    const parentOpen = await scrollPositions(page)
    const nestedClosing = await samplePanel(dialog, true)
    await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
    await expect(nestedTrigger).toBeFocused()
    const parentAfter = await scrollPositions(page)
    const samples = { opening, closing, nestedOpening, nestedClosing, before, openScroll, after, parentBefore, parentOpen, parentAfter }
    await testInfo.attach('dialog-motion-samples', { body: JSON.stringify(samples, null, 2), contentType: 'application/json' })
    for (const phase of [opening, closing, nestedOpening, nestedClosing]) {
      expect(phase.animationNames.length).toBeGreaterThan(0)
      const settled = phase.samples.at(-1)!
      for (const sample of phase.samples) for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(sample[key] - settled[key]), `${key} shifts while ${JSON.stringify(phase.animationNames)} animates`).toBeLessThanOrEqual(1)
      }
    }
    for (const phase of [closing, nestedClosing]) {
      expect(new Set(phase.durations).size, '遮罩和内容应同时结束退场').toBe(1)
    }
    expect(openScroll).toEqual(before)
    expect(after).toEqual(before)
    expect(parentOpen).toEqual(parentBefore)
    expect(parentAfter).toEqual(parentBefore)
  })
}