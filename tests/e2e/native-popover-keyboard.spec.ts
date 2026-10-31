import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  // 在真实浏览器挂载公共组件，菜单交互不依赖数据库、业务路由或开发服务器。
  const result = await build({
    stdin: {
      contents: `
        import React, { useState } from 'react'
        import { createRoot } from 'react-dom/client'
        import { NativePopover } from './src/ui/NativePopover'
        function Fixture() {
          const [open, setOpen] = useState(false)
          const [groupOpen, setGroupOpen] = useState(false)
          return <>
            <NativePopover open={open} role="menu" aria-label="文件操作" onKeyDown={(event) => { if (event.shiftKey) event.preventDefault() }} anchor={<button onClick={() => setOpen(!open)}>打开菜单</button>}>
              <button role="menuitem" disabled data-dialog-autofocus>不可用首选</button>
              <button role="menuitem">打开</button>
              <button role="menuitem" disabled>无法使用</button>
              <button role="menuitem" aria-disabled="true">暂不可用</button>
              <button role="menuitem" hidden>隐藏操作</button>
              <div hidden><button role="menuitem">隐藏分组操作</button></div>
              <button role="menuitem" style={{ visibility: 'hidden' }}>不可见操作</button>
              <button role="menuitem">重命名</button>
              <button role="menuitem">下载</button>
            </NativePopover>
            <NativePopover open={groupOpen} aria-label="查找选项" anchor={<button onClick={() => setGroupOpen(!groupOpen)}>查找选项</button>}>
              <input aria-label="查找文字" defaultValue="abcdef" data-dialog-autofocus />
              <button>开始查找</button>
            </NativePopover>
          </>
        }
        createRoot(document.getElementById('root')).render(<Fixture />)
      `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    minify: true,
    logLevel: 'silent',
  })
  fixture = result.outputFiles[0].text
})

async function mount(page: Page) {
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({ content: fixture })
}

test('menu popovers focus their first action and support native keyboard navigation', async ({ page }) => {
  await mount(page)
  await page.getByRole('button', { name: '打开菜单', exact: true }).click()
  const menu = page.getByRole('menu', { name: '文件操作' })
  await expect(menu.getByRole('menuitem', { name: '打开', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem', { name: '重命名' })).toBeFocused()
  await page.keyboard.press('Shift+End')
  await expect(menu.getByRole('menuitem', { name: '重命名' })).toBeFocused()
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: '下载' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem', { name: '打开', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(menu.getByRole('menuitem', { name: '下载' })).toBeFocused()
  await page.keyboard.press('Home')
  await expect(menu.getByRole('menuitem', { name: '打开', exact: true })).toBeFocused()
})

test('form popovers preserve text editing keys and explicit autofocus', async ({ page }) => {
  await mount(page)
  await page.getByRole('button', { name: '查找选项', exact: true }).click()
  const input = page.getByRole('textbox', { name: '查找文字' })
  await expect(input).toBeFocused()
  await input.evaluate((element: HTMLInputElement) => element.setSelectionRange(3, 3))
  await page.keyboard.press('ArrowLeft')
  await expect(input).toBeFocused()
  expect(await input.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(2)
})