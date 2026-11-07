import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const historyModulePattern = /\/historyPanel(?:\.tsx(?:\?.*)?|-[^/]+\.js)$/

async function observeLoadingFrames(page: Page) {
  return page.evaluateHandle(() => {
    let frames = 0
    let visibleLoadingFrames = 0
    let active = true
    function sample() {
      if (!active) return
      frames += 1
      if ([...document.querySelectorAll('.content-pane .workspace-module-loading')].some((element) =>
        element.getBoundingClientRect().height > 0 && getComputedStyle(element).visibility !== 'hidden')) visibleLoadingFrames += 1
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    return { finish() { active = false; return { frames, visibleLoadingFrames } } }
  })
}

async function nextFrames(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

for (const cancel of [false, true]) {
  test(`cold workspace navigation preserves the current page${cancel ? ' and ignores a cancelled load' : ''}`, async ({ page }) => {
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    await page.route(historyModulePattern, async (route) => {
      await pending
      await route.continue()
    })
    await page.setViewportSize({ width: 1280, height: 800 })
    await openCategories(page)
    const currentPage = page.locator('.material-library-page')
    const before = await currentPage.boundingBox()
    const frames = await observeLoadingFrames(page)
    try {
      await page.getByRole('button', { name: '打开工作区：历史', exact: true }).click()
      await expect(currentPage).toBeVisible()
      await expect(page.getByRole('status').filter({ hasText: '正在打开历史' })).toBeVisible()
      expect(await currentPage.boundingBox()).toEqual(before)
      await expect(page.locator('.content-pane > .workspace-module-loading')).toHaveCount(0)
      if (cancel) await page.getByRole('button', { name: '取消页面切换', exact: true }).click()
    } finally { release() }
    if (cancel) {
      await expect(page.locator('[data-active-workspace="materials"]')).toBeVisible()
      await expect(page.getByRole('button', { name: '取消页面切换', exact: true })).toHaveCount(0)
      // 再次打开仍能使用已经下载的模块，不让取消导致缓存失效。
      await page.getByRole('button', { name: '打开工作区：历史', exact: true }).click()
    }
    await expect(page.locator('[data-active-workspace="history"]')).toBeVisible()
    await expect(page.getByRole('heading', { name: '生成历史', exact: true })).toBeVisible()
    await nextFrames(page)
    const observed = await frames.evaluate((observer) => observer.finish())
    expect(observed.frames).toBeGreaterThan(0)
    expect(observed.visibleLoadingFrames).toBe(0)
  })
}

test('the latest workspace request wins when an older module resolves last', async ({ page }) => {
  let releaseHistory!: () => void
  const historyPending = new Promise<void>((resolve) => { releaseHistory = resolve })
  let historyResponse!: () => void
  const historyLoaded = new Promise<void>((resolve) => { historyResponse = resolve })
  await page.route(historyModulePattern, async (route) => {
    await historyPending
    await route.continue()
  })
  page.on('response', (response) => {
    if (historyModulePattern.test(response.url())) void response.finished().then(historyResponse)
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openCategories(page)
  try {
    await page.getByRole('button', { name: '打开工作区：历史', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '正在打开历史' })).toBeVisible()
    await page.getByRole('button', { name: '打开工作区：生成', exact: true }).click()
    await expect(page.locator('[data-active-workspace="generator"]')).toBeVisible()
    await expect(page.getByRole('dialog', { name: '选择生成范围', exact: true })).toBeVisible()
  } finally { releaseHistory() }
  await historyLoaded
  await nextFrames(page)
  await expect(page.locator('[data-active-workspace="generator"]')).toBeVisible()
  await expect(page.getByRole('button', { name: '取消页面切换', exact: true })).toHaveCount(0)
})

test('clicking the current workspace cancels a pending destination', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route(historyModulePattern, async (route) => {
    await pending
    await route.continue()
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await openCategories(page)
  const historyResponse = page.waitForResponse((response) => historyModulePattern.test(response.url()))
  try {
    await page.getByRole('button', { name: '打开工作区：历史', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '正在打开历史' })).toBeVisible()
    await page.getByRole('button', { name: '打开工作区：素材库', exact: true }).click()
    await expect(page.getByRole('button', { name: '取消页面切换', exact: true })).toHaveCount(0)
  } finally { release() }
  await (await historyResponse).finished()
  await nextFrames(page)
  await expect(page.locator('[data-active-workspace="materials"]')).toBeVisible()
})

test('external navigation invalidates a load before destination layout effects resolve it', async ({ page }) => {
  // 在外部页面提交的同一帧完成旧请求，覆盖 passive effect 清理尚未来得及运行的窗口。
  const result = await build({
    stdin: { contents: `
      import { useLayoutEffect, useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { useDeferredNavigation } from './src/ui/useDeferredNavigation'
      let release
      const pending = new Promise(resolve => { release = resolve })
      function Fixture() {
        const [key, setKey] = useState('materials')
        const navigation = useDeferredNavigation(key, () => pending)
        useLayoutEffect(() => { if (key === 'generator') release() }, [key])
        window.changeWorkspaceExternally = () => setKey('generator')
        return <>
          <button onClick={() => navigation.navigate('history', () => setKey('history'))}>打开历史</button>
          <output data-testid="workspace-key">{key}</output>
          <output data-testid="pending-key">{navigation.pendingKey}</output>
        </>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: result.outputFiles[0].text })
  await page.getByRole('button', { name: '打开历史', exact: true }).click()
  await expect(page.getByTestId('pending-key')).toHaveText('history')
  await page.evaluate(() => (window as typeof window & { changeWorkspaceExternally: () => void }).changeWorkspaceExternally())
  await nextFrames(page)
  await expect(page.getByTestId('workspace-key')).toHaveText('generator')
  await expect(page.getByTestId('pending-key')).toHaveText('')
})