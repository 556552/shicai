import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'

let controlsScript: string

// 直接打包真实控件，隔离业务数据与网络；同时覆盖 Chromium 和 Safari 的点击焦点差异。
test.beforeAll(async () => {
  const result = await build({
    bundle: true,
    format: 'iife',
    write: false,
    define: { 'process.env.NODE_ENV': '"test"' },
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import { Fragment, useState } from 'react'
        import { createRoot } from 'react-dom/client'
        import { NativeButton } from './src/ui/NativeButton'
        import { NativeTooltip } from './src/ui/NativeTooltip'
        import { NativeSegmentedControl } from './src/ui/NativeSegmentedControl'
        function Controls() {
          const [value, setValue] = useState('first')
          return <>
            <NativeSegmentedControl label="显示方式" value={value} onChange={setValue} options={[
              { label: '第一项', value: 'first' },
              { label: '不可用项', value: 'disabled', disabled: true },
              { label: '第二项', value: 'second' },
              { label: '最后一项', value: 'last' },
            ]} />
            <p id="existing-help">原有说明</p><p id="later-help">更新说明</p>
            <NativeTooltip label="复制当前内容"><NativeButton aria-describedby="existing-help">直接复制</NativeButton></NativeTooltip>
            <NativeTooltip label="复制嵌套内容"><Fragment><span><NativeButton aria-describedby="existing-help"><span>嵌套复制</span></NativeButton></span></Fragment></NativeTooltip>
            <NativeButton>外部按钮</NativeButton>
          </>
        }
        createRoot(document.getElementById('root')!).render(<Controls />)
      `,
    },
    jsx: 'automatic',
  })
  controlsScript = result.outputFiles[0].text
})

async function mountControls(page: Page) {
  await page.setContent('<!doctype html><html><body><main id="root"></main></body></html>')
  await page.addScriptTag({ content: controlsScript })
  await expect(page.getByRole('radiogroup', { name: '显示方式' })).toBeVisible()
}

test('segmented pointer selection hands off keyboard focus and skips disabled options', async ({ page }) => {
  await mountControls(page)
  const group = page.getByRole('radiogroup', { name: '显示方式' })
  const second = group.getByRole('radio', { name: '第二项' })
  // 禁止浏览器默认鼠标落焦点，确认控件自身也能完成 Safari 所需的焦点交接。
  await group.getByRole('radio', { name: '第一项' }).focus()
  await second.evaluate((element) => element.addEventListener('mousedown', (event) => event.preventDefault(), { once: true }))
  await second.click()
  await expect(second).toBeFocused()
  await expect(second).toBeChecked()
  await page.keyboard.press('ArrowRight')
  await expect(group.getByRole('radio', { name: '最后一项' })).toBeFocused()
  await page.keyboard.press('Home')
  await expect(group.getByRole('radio', { name: '第一项' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(second).toBeFocused()
  await page.keyboard.press('End')
  await expect(group.getByRole('radio', { name: '最后一项' })).toBeChecked()
})

for (const [name, label] of [['直接复制', '复制当前内容'], ['嵌套复制', '复制嵌套内容']]) {
  test(`tooltip describes ${name} and preserves independent help through dismissal`, async ({ page }) => {
    await mountControls(page)
    const button = page.getByRole('button', { name, exact: true })
    await button.focus()
    await expect(button).toHaveAccessibleDescription(`原有说明 ${label}`)
    await button.hover()
    await page.mouse.move(900, 600)
    await expect(page.getByRole('tooltip')).toBeVisible()
    // 其他功能在提示开启时追加帮助文本，清理时不能把它回滚为旧值。
    await button.evaluate((element) => element.setAttribute('aria-describedby', `${element.getAttribute('aria-describedby')} later-help`))
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await expect(button).toBeFocused()
    await expect(button).toHaveAccessibleDescription('原有说明 更新说明')
    await page.getByRole('button', { name: '外部按钮' }).focus()
    await button.focus()
    await expect(button).toHaveAccessibleDescription(`原有说明 更新说明 ${label}`)
    await page.getByRole('button', { name: '外部按钮' }).focus()
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await expect(button).toHaveAccessibleDescription('原有说明 更新说明')
  })
}

test('segmented controls leave composition and modified shortcuts to the caller', async ({ page }) => {
  await mountControls(page)
  const first = page.getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: '第一项' })
  await first.focus()
  for (const modifiers of [{ isComposing: true }, { keyCode: 229 }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
    await first.dispatchEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', ...modifiers })
    await expect(first).toBeChecked()
    await expect(first).toBeFocused()
  }
  await first.press('ArrowRight')
  await expect(page.getByRole('radio', { name: '第二项' })).toBeChecked()
})