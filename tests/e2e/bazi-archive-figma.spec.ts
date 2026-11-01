import { expect, test, type Page } from '@playwright/test'
import { BAZI_ARCHIVE_LIMIT, BAZI_ARCHIVE_STORAGE_KEY, type BaziArchive } from '../../src/calendar/archives'
import { mockFeedbackApp } from './feedback-fixture'

async function calculateAndSave(page: Page, name: string) {
  await page.getByLabel('公历出生日期', { exact: true }).fill('2000-01-01')
  await page.getByRole('button', { name: '生成候选', exact: true }).click()
  const save = page.getByRole('button', { name: '保存当前命盘', exact: true })
  await expect(save).toBeEnabled()
  await page.getByRole('textbox', { name: '档案名称', exact: true }).fill(name)
  await save.click()
  await expect(page.locator('.bazi-archive-main strong')).toHaveText([name])
}

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await page.goto('/?workspace=bazi', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible()
})

test('Figma calendar comparison releases the slot of an archive removed by the retention limit', async ({ page }, testInfo) => {
  await calculateAndSave(page, '初始命盘')
  // 使用真实引擎保存结果扩充到产品上限，随后仍通过界面完成选择与第 51 次保存。
  await page.evaluate(({ key, limit }) => {
    const source = (JSON.parse(localStorage.getItem(key) ?? '[]') as BaziArchive[])[0]
    localStorage.setItem(key, JSON.stringify(Array.from({ length: limit }, (_, index) => ({
      ...source, id: `archive-${index + 1}`, name: `档案 ${index + 1}`,
    }))))
  }, { key: BAZI_ARCHIVE_STORAGE_KEY, limit: BAZI_ARCHIVE_LIMIT })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('.bazi-archive-list article')).toHaveCount(BAZI_ARCHIVE_LIMIT)
  for (let index = BAZI_ARCHIVE_LIMIT - 3; index <= BAZI_ARCHIVE_LIMIT; index += 1) {
    await page.getByRole('button', { name: `加入比较 档案 ${index}`, exact: true }).click()
  }
  await expect(page.locator('.bazi-comparison')).toContainText('已选择 4 份')
  await page.locator('.bazi-archive-main').first().click()
  await page.getByRole('textbox', { name: '档案名称', exact: true }).fill('最新命盘')
  await page.getByRole('button', { name: '保存当前命盘', exact: true }).click()
  await expect(page.locator('.bazi-archive-list article')).toHaveCount(BAZI_ARCHIVE_LIMIT)
  await expect(page.getByRole('button', { name: `取消比较 档案 ${BAZI_ARCHIVE_LIMIT}`, exact: true })).toHaveCount(0)
  await expect(page.locator('.bazi-comparison')).toContainText('已选择 3 份')
  const join = page.getByRole('button', { name: '加入比较 最新命盘', exact: true })
  await expect(join).toBeEnabled()
  await join.click()
  await expect(page.locator('.bazi-comparison')).toContainText('已选择 4 份')
  await expect(page.locator('.bazi-comparison thead')).toContainText('最新命盘')
  await page.locator('.bazi-comparison').scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('calendar-comparison-retention.png') })
})

for (const width of [1440, 390]) {
  test(`Figma calendar archive keeps an 80-character name clear of its actions at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    const name = 'W'.repeat(80)
    await calculateAndSave(page, name)
    const row = page.locator('.bazi-archive-list article').first()
    await row.scrollIntoViewIfNeeded()
    const geometry = await row.evaluate((element) => {
      const main = element.querySelector<HTMLElement>('.bazi-archive-main')!
      const title = main.querySelector<HTMLElement>('strong')!
      const compare = element.querySelector<HTMLElement>('.bazi-archive-compare')!
      const remove = element.querySelector<HTMLElement>('.native-icon-button')!
      const bounds = (target: HTMLElement) => { const box = target.getBoundingClientRect(); return { left: box.left, right: box.right, width: box.width } }
      return { main: bounds(main), title: bounds(title), compare: bounds(compare), remove: bounds(remove),
        titleClientWidth: title.clientWidth, titleScrollWidth: title.scrollWidth, overflow: getComputedStyle(title).overflowX }
    })
    await testInfo.attach('archive-name-geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' })
    expect(geometry.title.right).toBeLessThanOrEqual(geometry.main.right + 1)
    expect(geometry.main.right).toBeLessThanOrEqual(geometry.compare.left)
    expect(geometry.compare.right).toBeLessThanOrEqual(geometry.remove.left)
    expect(geometry.titleScrollWidth).toBeGreaterThan(geometry.titleClientWidth)
    expect(geometry.overflow).toBe('hidden')
    await expect(row.getByRole('button', { name: `加入比较 ${name}`, exact: true })).toBeEnabled()
    await page.screenshot({ path: testInfo.outputPath(`calendar-archive-long-name-${width}.png`) })
  })
}

test('calendar actions and candidate times remain readable with large text', async ({ page }, testInfo) => {
  await calculateAndSave(page, '大字号档案')
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const size of [16, 32]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`
        document.documentElement.dataset.theme = size === 32 ? 'dark' : 'light'
      }, size)
      await expect.poll(() => page.locator('.bazi-page').evaluate((root) => {
        const issues: string[] = []
        for (const control of root.querySelectorAll<HTMLElement>('.bazi-header-actions button, .bazi-archive-save button, .bazi-timeline button, .bazi-input-card summary,  .bazi-results summary, .bazi-pillar strong')) {
          const outer = (control.closest('.bazi-pillar') ?? control).getBoundingClientRect()
          const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT)
          while (walker.nextNode()) {
            const node = walker.currentNode
            if (!node.textContent?.trim() || node.parentElement?.closest('.visually-hidden')) continue
            const range = document.createRange()
            range.selectNodeContents(node)
            for (const box of range.getClientRects()) {
              if (box.width && (box.left < outer.left - 1 || box.right > outer.right + 1 || box.top < outer.top - 1 || box.bottom > outer.bottom + 1)) issues.push(`clipped text: ${node.textContent}`)
            }
          }
        }
        const row = root.querySelector('.bazi-archive-list article')!
        const main = row.querySelector('.bazi-archive-main')!.getBoundingClientRect()
        const compare = row.querySelector('.bazi-archive-compare')!.getBoundingClientRect()
        const remove = row.querySelector('.native-icon-button')!.getBoundingClientRect()
        if (main.right > compare.left || compare.right > remove.left || remove.right > row.getBoundingClientRect().right) issues.push('archive actions overlap')
        return issues
      })).toEqual([])
      const compare = page.getByRole('button', { name: '加入比较 大字号档案', exact: true })
      await expect.poll(() => compare.evaluate((button) => button.getBoundingClientRect().width)).toBeGreaterThanOrEqual((width === 320 ? 44 : 32) * size / 16)
      await page.locator('.bazi-timeline').scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath(`calendar-candidates-${width}-${size}.png`) })
    }
  }
  const finalCandidate = page.locator('.bazi-timeline button').last()
  await finalCandidate.scrollIntoViewIfNeeded()
  await finalCandidate.click()
  await expect(finalCandidate).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '加入比较 大字号档案', exact: true }).click()
  await expect(page.getByRole('button', { name: '取消比较 大字号档案', exact: true })).toHaveAttribute('aria-pressed', 'true')
})