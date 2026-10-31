import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  const bundled = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { BufferedTextField } from './src/ui/BufferedTextField'
      import { BufferedTextArea } from './src/ui/BufferedTextArea'
      import { BufferedSearchField } from './src/ui/BufferedSearchField'
      function Field({ Control, name }) {
        const [value, setValue] = useState('')
        return <section><Control aria-label={name} value={value} onValueChange={setValue} commitDelayMs={60000} /><output data-testid={name}>{value}</output></section>
      }
      createRoot(document.getElementById('root')).render(<>
        <Field Control={BufferedTextField} name="文本" />
        <Field Control={BufferedTextArea} name="多行" />
        <Field Control={BufferedSearchField} name="搜索" />
      </>)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
  })
  fixture = bundled.outputFiles[0].text
})

for (const name of ['文本', '多行', '搜索']) {
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    test(`${name} waits for IME confirmation before committing ${JSON.stringify(composing)}`, async ({ page }) => {
      await page.setContent('<main id="root"></main>')
      await page.addScriptTag({ content: fixture })
      const field = page.getByRole(name === '搜索' ? 'searchbox' : 'textbox', { name })
      const committed = page.getByTestId(name)
      await field.dispatchEvent('compositionstart')
      await field.fill('zhong')
      await field.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: name === '多行', ...composing })
      // 候选词确认只属于输入法，不能触发查询或把尚未确认的拼音写回业务状态。
      await expect(committed).toHaveText('')
      await field.fill('中文')
      await field.dispatchEvent('compositionend', { data: '中文' })
      await field.press(name === '多行' ? 'Control+Enter' : 'Enter')
      await expect(committed).toHaveText('中文')
      await field.fill('失焦提交')
      await field.evaluate((element: HTMLElement) => element.blur())
      await expect(committed).toHaveText('失焦提交')
    })
  }
}