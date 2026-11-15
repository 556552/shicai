import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''
let mobileStyles = ''

test.beforeAll(async () => {
  // 直接挂载真实弹窗，验证禁用分组、局部保存锁和固定操作的共同焦点规则。
  const result = await build({
    stdin: { contents: `
      import { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { NativeDialog } from './src/ui/NativeDialog'
      import { NativeButton } from './src/ui/NativeButton'
      import { DialogPortal } from './src/ui/DialogPortal'
      function Fixture() {
        const [open, setOpen] = useState(false)
        const [preview, setPreview] = useState(false)
        const [confirm, setConfirm] = useState(false)
        return <>
          <header className="topbar"><NativeButton>顶栏操作</NativeButton></header>
          <NativeButton onClick={() => setOpen(true)}>打开编辑器</NativeButton>
          <NativeButton onClick={() => setPreview(true)}>打开非模态预览</NativeButton>
          <nav className="mobile-nav"><NativeButton onClick={() => setPreview(false)}>切换到素材</NativeButton><NativeButton>切换到学习</NativeButton></nav>
          {preview ? <DialogPortal><NativeDialog label="非模态预览" title="非模态预览" leaveWorkspaceChrome onClose={() => setPreview(false)}>
            <NativeButton data-dialog-autofocus>预览首项</NativeButton>
            <NativeButton onClick={() => setConfirm(true)}>打开嵌套确认</NativeButton>
            <NativeButton>预览末项</NativeButton>
          </NativeDialog></DialogPortal> : null}
          {confirm ? <DialogPortal><NativeDialog label="嵌套确认" title="嵌套确认" onClose={() => setConfirm(false)}>
            <NativeButton data-dialog-autofocus>确认首项</NativeButton><NativeButton>确认末项</NativeButton>
          </NativeDialog></DialogPortal> : null}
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
  mobileStyles = (await Promise.all(['tokens', 'controls', 'primitives', 'shell', 'mobile'].map(name => readFile(`src/styles/apple-${name}.css`, 'utf8')))).join('\n')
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

test('nonmodal preview shares keyboard access with exposed workspace navigation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  await page.getByRole('button', { name: '打开非模态预览', exact: true }).click()
  const preview = page.getByRole('dialog', { name: '非模态预览', exact: true })
  await expect(preview).toHaveAttribute('aria-modal', 'false')
  await preview.getByRole('button', { name: '预览末项', exact: true }).focus()
  await page.keyboard.press('Tab')
  const materials = page.getByRole('button', { name: '切换到素材', exact: true })
  await expect(materials).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '切换到学习', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(preview).toHaveCount(0)
  await expect(materials).toBeFocused()
})

test('nested modal traps focus and restores its nonmodal parent', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  await page.getByRole('button', { name: '打开非模态预览', exact: true }).click()
  const preview = page.getByRole('dialog', { name: '非模态预览', exact: true })
  const trigger = preview.getByRole('button', { name: '打开嵌套确认', exact: true })
  await trigger.click()
  const confirmation = page.getByRole('dialog', { name: '嵌套确认', exact: true })
  await expect(confirmation.getByRole('button', { name: '确认首项', exact: true })).toBeFocused()
  await confirmation.getByRole('button', { name: '确认末项', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(confirmation.getByRole('button', { name: '关闭', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirmation).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await preview.getByRole('button', { name: '预览末项', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '切换到素材', exact: true })).toBeFocused()
})

test('touch navigation stays available while the nonmodal preview is open', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 393, height: 852 }, reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.setContent('<main id="root"></main>')
    await page.addScriptTag({ content: fixture })
    await page.getByRole('button', { name: '打开非模态预览', exact: true }).tap()
    const preview = page.getByRole('dialog', { name: '非模态预览', exact: true })
    await expect(preview).toBeVisible()
    const materials = page.getByRole('button', { name: '切换到素材', exact: true })
    await materials.tap()
    await expect(preview).toHaveCount(0)
    await expect(materials).toBeFocused()
  } finally { await context.close() }
})

test('mobile keyboard order skips the covered topbar but reaches the exposed bottom navigation', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent('<main id="root"></main>')
  await page.addStyleTag({ content: mobileStyles })
  await page.addScriptTag({ content: fixture })
  await page.getByRole('button', { name: '打开非模态预览', exact: true }).click()
  const preview = page.getByRole('dialog', { name: '非模态预览', exact: true })
  const topbar = page.getByRole('button', { name: '顶栏操作', exact: true })
  // 使用产品真实层叠样式确认顶栏确实被覆盖，而非凭 CSS 可见属性推断。
  expect(await topbar.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })).toBe(false)
  await preview.getByRole('button', { name: '预览末项', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '切换到素材', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '切换到学习', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(preview.getByRole('button', { name: '关闭', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: '切换到学习', exact: true })).toBeFocused()
})