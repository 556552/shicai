import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { NativeContextMenu } from './src/ui/NativeContextMenu'
      function Fixture() {
        const [open, setOpen] = useState(false)
        return <><button onClick={() => setOpen(true)}>打开操作</button>
          <NativeContextMenu open={open} onClose={() => setOpen(false)} x={20} y={60} label="素材操作">
            <button role="menuitem" aria-disabled="true">暂不可用</button>
            <button role="menuitem" hidden>隐藏操作</button>
            <div hidden><button role="menuitem">隐藏分组</button></div>
            <button role="menuitem">打开</button>
            <button role="menuitem" disabled>禁用操作</button>
            <button role="menuitem" style={{ visibility: 'hidden' }}>不可见操作</button>
            <button role="menuitemcheckbox" aria-checked="false">收藏</button>
            <div role="menuitem" tabIndex={-1}><input aria-label="菜单内筛选" defaultValue="abcdef" /></div>
            <button role="menuitem">下载</button>
          </NativeContextMenu>
        </>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
  })
  fixture = result.outputFiles[0].text
})

test.beforeEach(async ({ page }) => {
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  const trigger = page.getByRole('button', { name: '打开操作' })
  await trigger.focus()
  await trigger.press('Enter')
})

test('context menu navigation skips unavailable items and includes checkable actions', async ({ page }) => {
  const menu = page.getByRole('menu', { name: '素材操作' })
  await expect(menu.getByRole('menuitem', { name: '打开', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitemcheckbox', { name: '收藏' })).toBeFocused()
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: '下载' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem', { name: '打开', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).not.toBeVisible()
  await expect(page.getByRole('button', { name: '打开操作' })).toBeFocused()
})

test('context menu preserves text editing and input-method confirmation', async ({ page }) => {
  const field = page.getByRole('textbox', { name: '菜单内筛选' })
  await field.focus()
  await field.evaluate((element: HTMLInputElement) => element.setSelectionRange(2, 2))
  await field.press('End')
  await expect(field).toBeFocused()
  // macOS 的 End 保留平台行为（滚动到末尾）；用通用方向键验证光标仍由输入框处理。
  await field.evaluate((element: HTMLInputElement) => element.setSelectionRange(2, 2))
  await field.press('ArrowLeft')
  expect(await field.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(1)
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    await field.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', ...composing })
    await expect(page.getByRole('menu', { name: '素材操作' })).toBeVisible()
  }
  await field.press('Tab')
  await expect(page.getByRole('menu', { name: '素材操作' })).not.toBeVisible()
  await expect(page.getByRole('button', { name: '打开操作' })).toBeFocused()
})