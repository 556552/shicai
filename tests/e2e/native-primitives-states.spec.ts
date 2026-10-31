import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixtureScript = ''
let fixtureStyles = ''

test.beforeAll(async () => {
  // 直接挂载公共控件，保留真实 React 事件与样式层叠，不依赖业务接口或完整构建。
  const bundled = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { NativeSwitch } from './src/ui/NativeSwitch'
      import { NativeSearchField } from './src/ui/NativeSearchField'
      function Controls() {
        const [disabled, setDisabled] = useState(true)
        const [checked, setChecked] = useState(true)
        const [query, setQuery] = useState('尚未编辑')
        const [lockedQuery, setLockedQuery] = useState('保留查询')
        return <main>
          <NativeSwitch checked={checked} disabled={disabled} label="功能开关" onChange={event => setChecked(event.target.checked)} />
          <button onClick={() => setDisabled(value => !value)}>切换禁用状态</button>
          <NativeSearchField aria-label="默认搜索" defaultValue="默认查询" onValueChange={setQuery} />
          <output data-testid="query-value">{query}</output>
          <NativeSearchField aria-label="禁用搜索" value={lockedQuery} disabled onValueChange={setLockedQuery} />
          <NativeSearchField aria-label="只读搜索" value={lockedQuery} readOnly onValueChange={setLockedQuery} />
          <output data-testid="locked-query-value">{lockedQuery}</output>
        </main>
      }
      createRoot(document.getElementById('fixture')).render(<Controls />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic',
  })
  fixtureScript = bundled.outputFiles[0].text
  fixtureStyles = (await Promise.all(['src/index.css', ...['tokens', 'controls', 'primitives', 'typography', 'accessibility'].map(name => `src/styles/apple-${name}.css`)]
    .map(path => readFile(path, 'utf8')))).join('\n')
})

test.beforeEach(async ({ page }) => {
  await page.route('**/__native_controls__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><body><div id="fixture"></div></body></html>' }))
  await page.goto('/__native_controls__')
  await page.addStyleTag({ content: fixtureStyles + '\nbody { padding: 32px; } main { display: grid; gap: 24px; max-width: 360px; }' })
  await page.addScriptTag({ type: 'module', content: fixtureScript })
})

for (const theme of ['light', 'dark'] as const) {
  test(`disabled switch keeps its native input hidden and dims visible parts in ${theme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme)
    const toggle = page.getByRole('switch', { name: '功能开关' })
    const track = page.locator('.native-switch-track')
    const label = page.locator('.native-switch-label')
    await expect(toggle).toBeDisabled()
    await expect(toggle).toBeChecked()
    await expect(toggle).toHaveCSS('opacity', '0')
    const disabledOpacity = await track.evaluate(element => getComputedStyle(element).getPropertyValue('--apple-disabled-opacity').trim())
    await expect(track).toHaveCSS('opacity', disabledOpacity)
    await expect(label).toHaveCSS('opacity', disabledOpacity)
    await testInfo.attach(`${theme}-disabled-switch.png`, { body: await page.screenshot(), contentType: 'image/png' })
    await page.getByRole('button', { name: '切换禁用状态' }).click()
    await expect(toggle).toBeEnabled()
    await expect(toggle).toHaveCSS('opacity', '0')
    await expect(track).toHaveCSS('opacity', '1')
    await expect(label).toHaveCSS('opacity', '1')
    await toggle.uncheck()
    await expect(toggle).not.toBeChecked()
    await toggle.focus()
    await page.keyboard.press('Space')
    await expect(toggle).toBeChecked()
  })
}

test('search clear follows default value, disabled and read-only states', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: '默认搜索' })
  const clear = search.locator('..').getByRole('button', { name: '清除搜索' })
  await expect(search).toHaveValue('默认查询')
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(search).toHaveValue('')
  await expect(page.getByTestId('query-value')).toHaveText('')
  await expect(search).toBeFocused()
  await search.fill('再次查询')
  await expect(clear).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(page.getByTestId('query-value')).toHaveText('')
  const disabled = page.getByRole('searchbox', { name: '禁用搜索' })
  await expect(disabled.locator('..').getByRole('button', { name: '清除搜索' })).toBeDisabled()
  const readOnly = page.getByRole('searchbox', { name: '只读搜索' })
  await expect(readOnly.locator('..').getByRole('button', { name: '清除搜索' })).toBeDisabled()
  await readOnly.press('Escape')
  await expect(readOnly).toHaveValue('保留查询')
  await expect(page.getByTestId('locked-query-value')).toHaveText('保留查询')
})