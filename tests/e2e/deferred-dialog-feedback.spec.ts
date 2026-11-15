import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''
test.beforeAll(async () => {
  // 挂载真实通用弹层；手动控制模块完成时机，不启动业务服务或下载大模块。
  const result = await build({
    stdin: { contents: `
      import { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { DeferredDialog } from './src/modules/deferredDialogLoading'
      import { NativeDialog } from './src/ui/NativeDialog'
      import { NativeButton } from './src/ui/NativeButton'
      import { DialogPortal } from './src/ui/DialogPortal'
      const pending = []
      function Loaded({ onClose }) {
        return <DialogPortal><NativeDialog label="测试工具" title="测试工具" onClose={onClose}>
          <button data-dialog-autofocus>工具操作</button>
        </NativeDialog></DialogPortal>
      }
      const load = (retry) => new Promise((resolve, reject) => pending.push({ resolve, reject, retry }))
      window.finishDialogLoad = (index, failed = false) => failed ? pending[index].reject(new Error('offline')) : pending[index].resolve(Loaded)
      window.dialogLoadRetries = () => pending.map((entry) => entry.retry)
      function Fixture() {
        const [open, setOpen] = useState(false)
        const [detail, setDetail] = useState(false)
        return <><NativeButton onClick={() => setOpen(true)}>打开工具</NativeButton>
          <NativeButton onClick={() => setDetail(true)}>打开父详情</NativeButton>
          {detail ? <DialogPortal><NativeDialog label="父详情" title="父详情" onClose={() => setDetail(false)}>
            <NativeButton onClick={() => setOpen(true)}>详情打开工具</NativeButton>
          </NativeDialog></DialogPortal> : null}
          {open ? <DeferredDialog load={load} componentProps={{ onClose: () => setOpen(false) }} label="测试工具" onClose={() => setOpen(false)} /> : null}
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

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  await page.getByRole('button', { name: '打开工具', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '正在打开测试工具', exact: true })).toBeVisible()
})

test('loading can be dismissed and late completion does not reopen the tool', async ({ page }) => {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开工具', exact: true })).toBeFocused()
  await page.evaluate(() => (window as unknown as { finishDialogLoad: (index: number) => void }).finishDialogLoad(0))
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('failed loading retries locally and the completed tool restores the original opener', async ({ page }) => {
  await page.evaluate(() => (window as unknown as { finishDialogLoad: (index: number, failed: boolean) => void }).finishDialogLoad(0, true))
  const failure = page.getByRole('dialog', { name: '测试工具', exact: true })
  await expect(failure.getByRole('alert')).toContainText('测试工具暂时无法打开')
  await failure.getByRole('button', { name: '重试打开测试工具', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '正在打开测试工具', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { dialogLoadRetries: () => boolean[] }).dialogLoadRetries())).toEqual([false, true])
  await page.evaluate(() => (window as unknown as { finishDialogLoad: (index: number) => void }).finishDialogLoad(1))
  const tool = page.getByRole('dialog', { name: '测试工具', exact: true })
  await expect(tool.getByRole('button', { name: '工具操作', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(tool).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开工具', exact: true })).toBeFocused()
})

test('a second load failure retains a cancel action without retry loops', async ({ page }) => {
  await page.evaluate(() => (window as unknown as { finishDialogLoad: (index: number, failed: boolean) => void }).finishDialogLoad(0, true))
  await page.getByRole('button', { name: '重试打开测试工具', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { dialogLoadRetries: () => boolean[] }).dialogLoadRetries())).toHaveLength(2)
  await page.evaluate(() => (window as unknown as { finishDialogLoad: (index: number, failed: boolean) => void }).finishDialogLoad(1, true))
  await expect(page.getByRole('alert')).toContainText('重试仍未成功')
  await expect(page.getByRole('button', { name: '重试打开测试工具', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '打开工具', exact: true })).toBeFocused()
})

test('mobile nested loading remains modal and returns focus to the detail opener', async ({ page }) => {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.setViewportSize({ width: 393, height: 852 })
  await page.getByRole('button', { name: '打开父详情', exact: true }).click()
  const parent = page.getByRole('dialog', { name: '父详情', exact: true })
  const trigger = parent.getByRole('button', { name: '详情打开工具', exact: true })
  await trigger.click()
  const loading = page.getByRole('dialog', { name: '正在打开测试工具', exact: true })
  await expect(loading).toHaveAttribute('aria-modal', 'true')
  await expect(page.locator('#root')).toHaveAttribute('inert', '')
  await expect(page.locator('.native-dialog-overlay').filter({ has: page.locator('.native-dialog-title').filter({ hasText: '父详情' }) })).toHaveAttribute('inert', '')
  await page.keyboard.press('Escape')
  await expect(loading).toHaveCount(0)
  await expect(trigger).toBeFocused()
})