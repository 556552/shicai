import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  // 挂载真实视口与工作区控制器，隔离网络，直接观察切页提交时的滚动位置。
  const result = await build({
    stdin: { contents: `
      import { useLayoutEffect, useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { useViewportWidth } from './src/modules/useAppEnvironment'
      import { useWorkspaceInspectorController } from './src/modules/useWorkspaceInspectorController'
      function Fixture() {
        const [mobileView, setMobileView] = useState('materials')
        const [mode, setMode] = useState('open')
        const viewportWidthBucket = useViewportWidth()
        const controller = useWorkspaceInspectorController({
          layout: { activeModule: mobileView, mobileView, viewportWidthBucket },
          preferences: { modeFor: () => mode, updateMode: (_, next) => setMode(next) },
        })
        useLayoutEffect(() => {
          const root = controller.refs.workspaceScrollRef.current
          root.dataset.committedScroll = String(root.scrollTop)
        }, [mobileView])
        return <>
          <button onClick={() => setMobileView(view => view === 'materials' ? 'history' : 'materials')}>切换页面</button>
          <button onClick={controller.actions.close}>关闭检查器</button>
          <output data-testid="viewport-bucket">{viewportWidthBucket}</output>
          <main ref={controller.refs.workspaceScrollRef} data-testid="workspace" data-view={mobileView}
            style={{ height: 300, overflow: 'auto', scrollBehavior: 'smooth' }}>
            <button ref={controller.refs.inspectorTriggerRef}>检查器入口</button>
            <div style={{ height: 1500 }}>{mobileView}</div>
          </main>
        </>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
    loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' },
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  fixture = result.outputFiles[0].text
})

async function mountWorkspace(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  // 与真实页面一致的布局视口，移动浏览器不能沿用默认 980px 宽度。
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  await expect(page.getByTestId('viewport-bucket')).toHaveText('0')
  // 等待初始化 effect 与浏览器帧结束，再建立用户已阅读的位置。
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const workspace = page.getByTestId('workspace')
  await workspace.evaluate((element) => element.scrollTo({ top: 360, behavior: 'instant' }))
  return workspace
}

test('viewport bucket changes preserve the current reading position', async ({ page }) => {
  const workspace = await mountWorkspace(page)
  await page.setViewportSize({ width: 900, height: 844 })
  await expect(page.getByTestId('viewport-bucket')).toHaveText('781')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByTestId('viewport-bucket')).toHaveText('0')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  expect(await workspace.evaluate((element) => element.scrollTop)).toBe(360)
})

test('mobile navigation resets the scroll before the destination paints', async ({ page }) => {
  const workspace = await mountWorkspace(page)
  await page.getByRole('button', { name: '切换页面', exact: true }).click()
  await expect(workspace).toHaveAttribute('data-view', 'history')
  await expect(workspace).toHaveAttribute('data-committed-scroll', '0')
  expect(await workspace.evaluate((element) => element.scrollTop)).toBe(0)
})

test('closing the inspector restores focus without moving the reading position', async ({ page }) => {
  const workspace = await mountWorkspace(page)
  await page.getByRole('button', { name: '关闭检查器', exact: true }).click()
  await expect(page.getByRole('button', { name: '检查器入口', exact: true })).toBeFocused()
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  expect(await workspace.evaluate((element) => element.scrollTop)).toBe(360)
})