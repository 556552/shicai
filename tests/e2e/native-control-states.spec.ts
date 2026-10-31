import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildSync } from 'esbuild'
import { expect, test } from '@playwright/test'

// 直接挂载实际公共组件，隔离业务数据，并保留 React 事件与浏览器 CSS 层叠。
const fixtureScript = buildSync({
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { NativeSearchField } from './src/ui/NativeSearchField'
      import { NativeSwitch } from './src/ui/NativeSwitch'
      import { NativeCheckbox } from './src/ui/NativeCheckbox'
      import { NativeSegmentedControl } from './src/ui/NativeSegmentedControl'
      function Fixture() {
        const [search, setSearch] = useState('保留内容')
        const [events, setEvents] = useState(0)
        return <main>
          <NativeSearchField aria-label="默认搜索" defaultValue="初始内容" onValueChange={() => setEvents((value) => value + 1)} />
          <NativeSearchField aria-label="禁用搜索" value={search} disabled onValueChange={setSearch} />
          <NativeSearchField aria-label="只读搜索" value={search} readOnly onValueChange={setSearch} />
          <output data-testid="search-events">{events}</output>
          <NativeSwitch label="禁用开关" checked disabled />
          <NativeSwitch label="默认开关" defaultChecked />
          <NativeCheckbox label="默认复选框" defaultChecked />
          <NativeSegmentedControl label="禁用选项" value="two" onChange={() => {}} options={[
            { value: 'one', label: '第一项' }, { value: 'two', label: '第二项', disabled: true },
          ]} />
          <NativeSegmentedControl label="未选择" value="missing" onChange={() => {}} options={[
            { value: 'one', label: '第一项' }, { value: 'two', label: '第二项' },
          ]} />
        </main>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `,
  },
}).outputFiles[0].text

const fixtureStyles = ['tokens', 'controls', 'primitives', 'typography', 'accessibility']
  .map((name) => readFileSync(resolve(`src/styles/apple-${name}.css`), 'utf8')).join('\n')

test.beforeEach(async ({ page }) => {
  await page.setContent('<html lang="zh-CN"><body><div id="root"></div></body></html>')
  await page.addStyleTag({ content: fixtureStyles })
  await page.addScriptTag({ content: fixtureScript })
})

test('search clear respects the initial value and disabled or read-only fields', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: '默认搜索', exact: true })
  const clear = search.locator('..').getByRole('button', { name: '清除搜索' })
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await expect(page.getByTestId('search-events')).toHaveText('1')
  await search.fill('再次搜索')
  await search.press('Escape')
  await expect(search).toHaveValue('')
  for (const label of ['禁用搜索', '只读搜索']) {
    const field = page.getByRole('searchbox', { name: label, exact: true })
    await expect(field.locator('..').getByRole('button', { name: '清除搜索' })).toBeDisabled()
    await expect(field).toHaveValue('保留内容')
  }
  const readonly = page.getByRole('searchbox', { name: '只读搜索', exact: true })
  await readonly.press('Escape')
  await expect(readonly).toHaveValue('保留内容')
})

test('disabled switch hides its input and dims its track in light and dark appearances', async ({ page }) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const input = page.getByRole('switch', { name: '禁用开关', exact: true })
    await expect(input).toHaveCSS('opacity', '0')
    await expect(input.locator('..').locator('.native-switch-track')).toHaveCSS('opacity', '0.55')
    await expect(page.getByRole('switch', { name: '默认开关', checked: true })).toHaveCount(1)
    await expect(page.getByRole('checkbox', { name: '默认复选框', checked: true })).toHaveCount(1)
  }
})

test('segmented highlight follows selection without inventing a fallback selection', async ({ page }) => {
  const disabledGroup = page.getByRole('radiogroup', { name: '禁用选项', exact: true })
  const selected = disabledGroup.getByRole('radio', { name: '第二项', checked: true })
  await expect(selected).toBeDisabled()
  await expect.poll(() => disabledGroup.evaluate((group) => {
    const thumb = group.querySelector('.native-segmented-thumb')!.getBoundingClientRect()
    const selected = group.querySelector('[aria-checked="true"]')!.getBoundingClientRect()
    return Math.abs(thumb.x - selected.x) + Math.abs(thumb.width - selected.width)
  })).toBeLessThan(1)
  const emptyGroup = page.getByRole('radiogroup', { name: '未选择', exact: true })
  await expect(emptyGroup.locator('.native-segmented-thumb')).toHaveCSS('opacity', '0')
  await expect(emptyGroup.getByRole('radio').first()).toHaveAttribute('tabindex', '0')
})