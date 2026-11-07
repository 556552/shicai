import { build } from 'esbuild'
import { expect, test, type Locator, type Page } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  // 挂载真实工作区快捷键 hook，事件经过浏览器冒泡，不依赖业务接口或整页初始化。
  const result = await build({
    stdin: { contents: `
      import { useEffect, useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { useInspectorKeyboardControls } from './src/modules/useAppEnvironment'
      function Fixture() {
        const [visible, setVisible] = useState(false)
        const [ready, setReady] = useState(false)
        useInspectorKeyboardControls({ inspectorUsesSheet: true, inspectorVisible: visible,
          closeInspector: () => setVisible(false), toggleInspector: () => setVisible(current => !current) })
        useEffect(() => setReady(true), [])
        return <>
          <output aria-label="检查器状态" data-ready={ready}>{visible ? '已打开' : '已关闭'}</output>
          <button>工作区操作</button>
          <div role="dialog" aria-label="编辑弹窗"><input aria-label="弹窗输入" /></div>
          <div role="menu" aria-label="局部菜单"><button role="menuitem">菜单操作</button></div>
          <div data-dialog-escape="local"><input aria-label="局部输入" /></div>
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

async function mount(page: Page) {
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  const status = page.getByLabel('检查器状态', { exact: true })
  await expect(status).toHaveAttribute('data-ready', 'true')
  return { status, workspace: page.getByRole('button', { name: '工作区操作', exact: true }) }
}

async function key(target: Locator, init: KeyboardEventInit, prevented = false) {
  await target.evaluate((element, { init, prevented }) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    if (prevented) event.preventDefault()
    element.dispatchEvent(event)
  }, { init, prevented })
}

test('workspace shortcuts toggle the inspector and ordinary Escape closes its sheet', async ({ page }) => {
  const { status, workspace } = await mount(page)
  for (const shortcut of ['Control+Alt+i', 'Meta+Alt+i']) {
    await workspace.press(shortcut)
    await expect(status).toHaveText('已打开')
    await workspace.press(shortcut)
    await expect(status).toHaveText('已关闭')
    await workspace.press(shortcut)
    await expect(status).toHaveText('已打开')
    await workspace.press('Escape')
    await expect(status).toHaveText('已关闭')
  }
})

test('composition, consumed and repeating keys leave inspector visibility unchanged', async ({ page }) => {
  const { status, workspace } = await mount(page)
  const ignored: Array<{ init: KeyboardEventInit; prevented?: boolean }> = [
    { init: { isComposing: true } }, { init: { keyCode: 229 } },
    { init: {}, prevented: true }, { init: { repeat: true } },
  ]
  for (const { init, prevented } of ignored) {
    await key(workspace, { key: 'i', ctrlKey: true, altKey: true, ...init }, prevented)
    await expect(status).toHaveText('已关闭')
  }
  await workspace.press('Control+Alt+i')
  await expect(status).toHaveText('已打开')
  for (const { init, prevented } of ignored) {
    for (const event of [{ key: 'i', metaKey: true, altKey: true }, { key: 'Escape' }]) {
      await key(workspace, { ...event, ...init }, prevented)
      await expect(status).toHaveText('已打开')
    }
  }
})

test('dialog, menu and local Escape owners keep shortcuts from reaching the background inspector', async ({ page }) => {
  const { status, workspace } = await mount(page)
  const targets = [page.getByLabel('弹窗输入'), page.getByRole('menuitem', { name: '菜单操作' }), page.getByLabel('局部输入')]
  for (const target of targets) {
    await target.press('Control+Alt+i')
    await expect(status).toHaveText('已关闭')
  }
  await workspace.press('Control+Alt+i')
  await expect(status).toHaveText('已打开')
  for (const target of targets) {
    await target.press('Meta+Alt+i')
    await expect(status).toHaveText('已打开')
    await target.press('Escape')
    await expect(status).toHaveText('已打开')
  }
})