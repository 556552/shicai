import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

// 使用真实首页和生成流程，在窗口收窄后检查标题、数量和操作区，而不是锁死某个 CSS 配方。
for (const theme of ['light', 'dark'] as const) {
  test(`generated result header stays readable across window sizes in ${theme} mode`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await mockFeedbackApp(context)
    await context.addInitScript((mode) => {
      localStorage.setItem('random-token-studio-workspace-module', 'generator')
      localStorage.setItem('random-token-studio:theme-mode:v1', JSON.stringify(mode))
    }, theme)
    const loaded = page.waitForResponse('**/api/load_app_data')
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    const data = await (await loaded).json()
    const item = data.items[0]
    const diagnostics = { inputCount: 1, effectiveCandidateCount: 1, uniqueCandidateCount: 1 }
    const poolSnapshot = { sampleSize: 1, truncatedCount: 0, totalEffectiveWeight: 1, items: [] }
    await context.route('**/api/generate_random_selection', (route) => route.fulfill({ json: {
      selections: [{ id: item.id, groupId: item.groupId, uniqueKey: item.contentHash, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }],
      values: [item.value], itemIds: [item.id], diagnostics,
      meta: { algorithm: 'fixture', generatedAt: item.createdAt, engine: 'server', rng: 'seeded', allowRepeat: true, weightMode: 'item', fairnessMode: 'off', excludeScope: 'material', mixedMode: false, candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1, poolHash: 'header-fixture', poolSnapshot, selectionPoolSnapshot: poolSnapshot, diagnostics },
    } }))
    data.history = [{ id: 1, revision: 1, groupId: item.groupId, groupName: data.groups[0].name, sourceLabel: data.groups[0].name, countRequested: 1, allowRepeat: true, outputFormat: 'lines', includeIndex: true, hasMedia: false, resultPreview: item.value, resultLength: item.value.length, createdAt: item.createdAt }]
    await context.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 1, data } }))
    await context.route('**/api/load_history_detail', (route) => route.fulfill({ json: { text: item.value, payload: null, assets: [] } }))
    await expect(page.getByTestId('generation-submit')).toBeEnabled()
    await page.getByTestId('generation-submit').click()
    const results = page.getByTestId('generation-results')
    await expect(results).toContainText(item.value)

    for (const width of [1280, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      const header = results.locator('.result-header')
      await header.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
      const title = header.locator('.eyebrow')
      const count = header.locator(':scope > div:first-child > strong')
      for (const label of [title, count]) {
        await expect(label).toBeVisible()
        // Range 返回实际文本行框，可捕捉“生成/结果”和“1/条”被挤成两行的回归。
        expect(await label.evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size
        })).toBe(1)
      }
      const geometry = await header.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        return [...element.querySelectorAll<HTMLElement>('.eyebrow, strong, .result-actions > button')].every((child) => {
          const rect = child.getBoundingClientRect()
          return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
        })
      })
      expect(geometry).toBe(true)
      expect((await header.boundingBox())!.height).toBeLessThan(160)
      if (width <= 390) {
        expect(await page.locator('.mobile-nav-item').evaluateAll((items) => items.every((item) => {
          const icon = item.firstElementChild!.getBoundingClientRect()
          const label = item.lastElementChild!.getBoundingClientRect()
          return label.top >= icon.bottom - 1
        }))).toBe(true)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(`results-${theme}-${width}.png`) })
    }
  })
}