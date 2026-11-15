import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import { createRoot } from 'react-dom/client'
      import { SystemStatusNotice } from './src/modules/systemStatusNotice'
      import { useNoticeState } from './src/modules/useNoticeState'
      function Fixture() {
        const { notice, noticeTone, noticeId, setNotice } = useNoticeState()
        return <>
          <button onClick={() => setNotice('设置已保存', 'status')}>保存</button>
          <button onClick={() => setNotice('已取消分类置顶', 'status')}>取消置顶</button>
          <button onClick={() => setNotice('请调整输入后重试', 'alert')}>显示问题</button>
          <SystemStatusNotice notice={notice} noticeTone={noticeTone} noticeId={noticeId} statusOk statusMessage="已连接" onClose={() => setNotice('')} />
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
  await page.clock.install()
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
})

test('repeating the same success starts a fresh feedback duration', async ({ page }) => {
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const notice = page.locator('.system-status-notice')
  await expect(notice).toContainText('设置已保存')
  await page.clock.fastForward(2500)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.clock.fastForward(1000)
  await expect(notice).toContainText('设置已保存')
  await page.clock.fastForward(2100)
  await expect(notice).toHaveCount(0)
})

test('explicit normal cancellation expires while an explicit alert remains available', async ({ page }) => {
  await page.getByRole('button', { name: '取消置顶', exact: true }).click()
  const notice = page.locator('.system-status-notice')
  await expect(notice).toHaveAttribute('role', 'status')
  await expect(notice).toHaveAttribute('aria-live', 'polite')
  await page.clock.fastForward(3100)
  await expect(notice).toHaveCount(0)
  await page.getByRole('button', { name: '显示问题', exact: true }).click()
  await expect(notice).toHaveAttribute('role', 'alert')
  await expect(notice).toHaveAttribute('aria-live', 'assertive')
  await page.clock.fastForward(10000)
  await expect(notice).toContainText('请调整输入后重试')
  await notice.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(notice).toHaveCount(0)
})