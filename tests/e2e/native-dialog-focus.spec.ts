import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  // 直接挂载真实弹窗，验证禁用分组、局部保存锁和固定操作的共同焦点规则。
  const result = await build({
    stdin: { contents: `
      import { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { NativeDialog } from './src/ui/NativeDialog'
      import { NativeButton } from './src/ui/NativeButton'
      function Fixture() {
        const [open, setOpen] = useState(false)
        return <>
          <NativeButton onClick={() => setOpen(true)}>打开编辑器</NativeButton>
          {open ? <NativeDialog label="编辑器" title="编辑器" onClose={() => setOpen(false)}>
            <button data-dialog-autofocus>首项</button>
            <fieldset disabled>
              <legend><button>图例操作</button></legend>
              <input aria-label="禁用分组字段" />
            </fieldset>
            <div inert><button>正在保存的操作</button></div>
            <div aria-hidden="true"><button>隐藏分组操作</button></div>
            <button style={{ visibility: 'hidden' }}>不可见操作</button>
            <button tabIndex={-2}>跳过顺序焦点</button>
            <button style={{ position: 'fixed', right: 16, top: 16 }}>固定操作</button>
            <button>末项</button>
            <details><summary>高级设置</summary><input aria-label="高级字段" /></details>
          </NativeDialog> : null}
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

test('dialog tab order skips unavailable subtrees and includes visible fixed controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  const trigger = page.getByRole('button', { name: '打开编辑器', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '编辑器', exact: true })
  await expect(dialog.getByRole('button', { name: '首项', exact: true })).toBeFocused()
  for (const name of ['图例操作', '固定操作', '末项']) {
    await page.keyboard.press('Tab')
    await expect(dialog.getByRole('button', { name, exact: true })).toBeFocused()
  }
  for (const name of ['固定操作', '图例操作', '首项']) {
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name, exact: true })).toBeFocused()
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('dialog keyboard navigation can open and close native disclosures', async ({ page }) => {
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  await page.getByRole('button', { name: '打开编辑器', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '编辑器', exact: true })
  const summary = dialog.locator('summary')
  await dialog.getByRole('button', { name: '末项', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(summary).toBeFocused()
  await summary.press('Space')
  await expect(dialog.locator('details')).toHaveAttribute('open', '')
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('textbox', { name: '高级字段' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await summary.press('Space')
  await expect(dialog.locator('details')).not.toHaveAttribute('open', '')
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeFocused()
})