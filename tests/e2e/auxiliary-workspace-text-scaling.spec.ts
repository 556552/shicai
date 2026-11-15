import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]
for (const module of ['exam', 'knowledge', 'competition'] as const) {
  test(`${module} controls keep complete labels at 200% text size`, async ({ context, page }, testInfo) => {
    await mockFeedbackApp(context)
    await context.route('**/api/list_competition_runs', route => route.fulfill({ json: { items: [], hasMore: false } }))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/?workspace=${module}`)
    const root = page.locator(module === 'exam' ? '.exam-page' : module === 'knowledge' ? '.knowledge-workspace-page' : '.competition-page')
    await expect(root).toBeVisible()
    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
      if (module === 'competition') {
        const add = root.locator('.competition-section-add')
        await add.scrollIntoViewIfNeeded()
        const size = await add.evaluate(button => ({ client: button.clientWidth, content: button.scrollWidth }))
        expect(size.content).toBeLessThanOrEqual(size.client + 1)
        await add.click()
        await expect(root.locator('.competition-section-editor')).toHaveCount(viewports.indexOf(viewport) + 4)
      } else {
        const tabs = root.locator(module === 'exam' ? '.exam-toolbar .native-segmented' : '.knowledge-toolbar .native-segmented')
        await tabs.scrollIntoViewIfNeeded()
        const sizes = await tabs.locator('.native-segmented-option > span').evaluateAll(labels => labels.map(label => ({ client: label.clientWidth, content: label.scrollWidth })))
        for (const size of sizes) expect(size.content).toBeLessThanOrEqual(size.client + 1)
        const bounds = await tabs.boundingBox()
        // 标签自身不溢出仍可能被轨道裁掉；同时检查每个实际点击区域的边界。
        for (const radio of await tabs.getByRole('radio').all()) {
          const box = await radio.boundingBox()
          expect(box!.x).toBeGreaterThanOrEqual(bounds!.x)
          expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1)
        }
        const parent = await root.boundingBox()
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(parent!.x + parent!.width + 1)
        if (module === 'exam') {
          for (const select of await root.locator('.exam-filter-controls select').all()) {
            await select.scrollIntoViewIfNeeded()
            const size = await select.evaluate(control => ({ client: control.clientWidth, content: control.scrollWidth }))
            expect(size.content).toBeLessThanOrEqual(size.client + 1)
          }
        }
        await tabs.getByRole('radio').first().focus()
        await page.keyboard.press('End')
        await expect(tabs.getByRole('radio').last()).toBeFocused()
        await page.keyboard.press('Home')
        await expect(tabs.getByRole('radio').first()).toBeFocused()
      }
      await page.screenshot({ path: testInfo.outputPath(`${module}-${viewport.width}-large-text.png`) })
    }
  })
}