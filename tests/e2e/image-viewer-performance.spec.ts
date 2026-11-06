import { expect, test, type Page } from '@playwright/test'
import type { ViewerPerformanceStats } from './fixtures/image-viewer-performance'

const steps = 24
const harnessHtml = `<!doctype html><html><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
window.__vite_plugin_react_preamble_installed__ = true;
await import('/tests/e2e/fixtures/image-viewer-performance.tsx');
</script></body></html>`

async function openHarness(page: Page, tracked: boolean) {
  await page.goto(`/viewer-performance-harness?tracked=${tracked ? 1 : 0}`)
  const image = page.locator('.image-viewer-stage img')
  await expect(image).toBeVisible()
  await expect(page.locator('.image-viewer-image-wrap')).toHaveAttribute('aria-busy', 'false')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

async function samplePan(page: Page): Promise<ViewerPerformanceStats> {
  const stage = page.getByRole('region', { name: '图片预览内容' })
  await stage.press('0')
  await page.locator('.image-viewer-stage img').dblclick()
  await expect(page.getByRole('dialog', { name: '图片预览', exact: true })).toHaveClass(/zoomed/)
  await stage.focus()
  const result = await page.evaluate(async (count) => {
    const stage = document.querySelector<HTMLElement>('.image-viewer-stage')!
    const image = stage.querySelector('img')!
    const before = new DOMMatrixReadOnly(getComputedStyle(image).transform).m42
    const distance = Number.parseFloat(getComputedStyle(stage).fontSize) * 3
    window.imageViewerPerformance.reset()
    // 每帧一次实际方向键处理，避免把同一JS任务内的React批处理误当成性能收益。
    for (let index = 0; index < count; index += 1) {
      stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    return { stats: window.imageViewerPerformance.snapshot(), moved: new DOMMatrixReadOnly(getComputedStyle(image).transform).m42 - before, expected: distance * count }
  }, steps)
  expect(result.moved).toBeCloseTo(result.expected, 4)
  expect(result.stats.commits).toBeGreaterThan(0)
  return result.stats
}

test('image viewer does not rescan a large gallery while panning', async ({ page, browserName }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1' || browserName !== 'chromium', '组件性能用例使用Vite开发服务与Chromium，避免完整生产构建。')
  await page.route('**/viewer-performance-harness?*', (route) => route.fulfill({ contentType: 'text/html', body: harnessHtml }))
  await openHarness(page, true)
  const tracked = await samplePan(page)
  // 索引变化和图片集合替换都必须更新素材跳转，不能靠缓存保留旧导航。
  const stage = page.getByRole('region', { name: '图片预览内容' })
  await stage.press('0')
  await stage.press('ArrowRight')
  await expect(page.locator('.image-viewer-stage img')).toHaveAttribute('alt', 'image-10001.svg')
  await page.getByRole('button', { name: '显示工具栏', exact: true }).click()
  await page.locator('.image-viewer-more > summary').click()
  const nextMaterial = page.getByRole('button', { name: '下一条素材', exact: true })
  await expect(nextMaterial).toBeDisabled()
  await page.evaluate(() => window.imageViewerPerformance.replace())
  await expect(nextMaterial).toBeEnabled()
  await nextMaterial.click()
  await expect(page.locator('.image-viewer-stage img')).toHaveAttribute('alt', 'replacement-0.svg')
  await expect(page.getByRole('button', { name: '上一条素材', exact: true })).toBeDisabled()
  await nextMaterial.click()
  await expect(page.locator('.image-viewer-stage img')).toHaveAttribute('alt', 'replacement-1.svg')
  await page.evaluate(() => window.imageViewerPerformance.move(10_001))
  await page.getByRole('button', { name: '上一条素材', exact: true }).click()
  await expect(page.locator('.image-viewer-stage img')).toHaveAttribute('alt', 'replacement-1.svg')
  // 单次浏览器调用比较40个确定性起始索引、两个方向的真实按钮行为与旧算法。
  expect(await page.evaluate(() => window.imageViewerPerformance.verifyNavigation())).toEqual([])

  await openHarness(page, false)
  const ordinary = []
  for (let round = 0; round < 3; round += 1) ordinary.push(await samplePan(page))
  console.log(`image-viewer-performance ${JSON.stringify({ images: 20_000, steps, tracked, ordinary })}`)
  // 允许有界缩略图的常数读取，禁止每次平移重扫全量集合；旧实现会超过48万次。
  expect(tracked.indexReads).toBeLessThan(steps * 200)
  expect(tracked.thumbnailReads).toBe(0)
})