import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const library = { id: 10, name: '课程库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0,
  moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 }
const moduleLibrary = { id: 11, name: '复习模块', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 }

async function openModuleResults(page: Page, reducedMotion: 'no-preference' | 'reduce') {
  const { data } = await openCategories(page, { groups: [{ id: 1, name: '普通库', categoryId: 1 }, library, moduleLibrary] })
  const drawTargets: string[] = []
  let releaseUnexpectedDraw!: () => void
  const unexpectedDraw = new Promise<void>((resolve) => { releaseUnexpectedDraw = resolve })
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const { target, count } = route.request().postDataJSON() as { target: 'library' | 'module'; count: number }
    drawTargets.push(target)
    if (drawTargets.length > 2) await unexpectedDraw
    const group = data.groups.find((entry) => entry.id === (target === 'library' ? library.id : moduleLibrary.id))!
    return route.fulfill({ json: { nodes: Array.from({ length: count }, () => group), meta: { target, candidateCount: 1, rng: 'crypto' } } })
  })
  await page.locator('.module-nav-generator').click()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
  await picker.locator('.generator-source-group').filter({ has: page.getByText('课程库', { exact: true }) }).click()
  await picker.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(picker).toBeHidden()
  await page.emulateMedia({ reducedMotion })

  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await workspace.getByTestId('generation-submit').click()
  const libraryCard = workspace.getByRole('button', { name: '打开 课程库 的生成设置', exact: true })
  await libraryCard.click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('80')
  await stage.getByTestId('generation-submit').click()
  await stage.getByRole('button', { name: '展开生成结果', exact: true }).click()
  return { libraryCard, stage, modules: page.getByRole('dialog', { name: '模块素材库抽取结果', exact: true }), drawTargets, releaseUnexpectedDraw }
}

function cardScrollOffsets(card: Locator) {
  return card.evaluate((element) => ['.generation-hierarchy-grid', '.ambient-content', '.native-dialog-body']
    .map((selector) => Math.round(element.closest(selector)?.scrollTop ?? 0)))
}

function observeClosing(dialog: Locator, tryGenerate = false) {
  return dialog.evaluateHandle((panel, tryGenerate) => {
    const overlay = panel.closest('.native-dialog-overlay')!
    let closing = false
    // 退场类可能在断言开始前就消失，在浏览器里记录整段切换。
    const observer = new MutationObserver((records) => {
      if (closing || !records.some(({ target, oldValue }) => (target === overlay || target === panel)
        && (target instanceof Element && target.classList.contains('closing') || oldValue?.split(/\s+/).includes('closing')))) return
      closing = true
      if (tryGenerate) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
    })
    observer.observe(overlay, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true })
    return { finish: () => { observer.disconnect(); return closing } }
  }, tryGenerate)
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`closing content returns to the same scrolled module result and exact repeated card (${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 720 })
    const { libraryCard, stage, modules, drawTargets, releaseUnexpectedDraw } = await openModuleResults(page, reducedMotion)
    const occurrence = modules.getByRole('button', { name: '打开 复习模块 的生成设置（结果 63）', exact: true })
    await occurrence.scrollIntoViewIfNeeded()
    const offsets = await cardScrollOffsets(occurrence)
    expect(Math.max(...offsets)).toBeGreaterThan(0)
    const originalOverlay = await modules.evaluateHandle((element) => element.closest('.native-dialog-overlay')!)

    await occurrence.click()
    await expect(stage.getByLabel('当前生成路径', { exact: true })).toContainText('复习模块')
    const contentOverlay = await stage.evaluateHandle((element) => element.closest('.native-dialog-overlay')!)
    const transition = await observeClosing(stage)
    await stage.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(modules).toBeVisible()
    expect(await transition.evaluate((observer) => observer.finish())).toBe(false)
    expect(await modules.evaluate((element, original) => element.closest('.native-dialog-overlay') === original, originalOverlay)).toBe(true)
    expect(await modules.evaluate((element, content) => element.closest('.native-dialog-overlay') === content, contentOverlay)).toBe(true)
    await expect(occurrence).toBeFocused()
    await expect.poll(() => cardScrollOffsets(occurrence)).toEqual(offsets)

    await modules.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(stage.getByLabel('当前生成路径', { exact: true })).toHaveText(/课程库$/)
    const animatedExit = reducedMotion === 'no-preference'
    const exit = await observeClosing(stage, animatedExit)
    try {
      await stage.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(page.locator('.native-dialog-overlay.material-library-layer')).toHaveCount(0)
      expect(await exit.evaluate((observer) => observer.finish())).toBe(animatedExit)
      expect(drawTargets).toEqual(['library', 'module'])
      await expect(libraryCard).toBeFocused()
    } finally {
      releaseUnexpectedDraw()
    }
  })
}