import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'

// 紧凑密度用例明确使用鼠标；下方独立触摸上下文继续验证完整触控目标。
test.use({ hasTouch: false, isMobile: false })

let fixture = ''
const styles = ['apple-tokens.css', 'apple-controls.css', 'apple-primitives.css']
  .map((file) => readFileSync(`src/styles/${file}`, 'utf8')).join('\n')

test.beforeAll(async () => {
  // 挂载真实组件及实际级联，防止仅检查单个样式声明而漏掉全局 disabled 覆盖。
  const result = await build({
    stdin: {
      contents: `
        import { useState } from 'react'
        import { createRoot } from 'react-dom/client'
        import { NativeSwitch } from './src/ui/NativeSwitch'
        function Fixture() {
          const [checked, setChecked] = useState(false)
          return <div>
            <NativeSwitch aria-label="快速切换" checked={checked} onChange={(event) => setChecked(event.currentTarget.checked)} />
            <NativeSwitch label="不可修改" checked disabled />
          </div>
        }
        createRoot(document.getElementById('root')).render(<Fixture />)
      `,
      loader: 'tsx', resolveDir: process.cwd(),
    },
    bundle: true, jsx: 'automatic', write: false, minify: true, logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  fixture = result.outputFiles[0].text
})

async function mount(page: Page) {
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>')
  await page.addStyleTag({ content: styles })
  await page.addScriptTag({ content: fixture })
}

test('disabled switches hide their native input and preserve compact keyboard controls', async ({ page }) => {
  await mount(page)
  const disabled = page.getByRole('switch', { name: '不可修改' })
  await expect(disabled).toBeDisabled()
  await expect(disabled).toHaveCSS('opacity', '0')
  const visibleParts = disabled.locator('xpath=..').locator('span')
  const disabledOpacity = await disabled.evaluate((element) => getComputedStyle(element).getPropertyValue('--apple-disabled-opacity').trim())
  for (const part of await visibleParts.all()) await expect(part).toHaveCSS('opacity', disabledOpacity)
  const toggle = page.getByRole('switch', { name: '快速切换' })
  expect(await toggle.evaluate((element) => element.parentElement!.getBoundingClientRect().height)).toBe(24)
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(toggle).toBeChecked()
  await expect(disabled).toBeChecked()
})

test('touch switches retain a 44 pixel target beyond the compact visible track', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await mount(page)
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const toggle = page.getByRole('switch', { name: '快速切换' })
    const box = await toggle.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeGreaterThanOrEqual(43.99)
    expect(box!.height).toBeGreaterThanOrEqual(43.99)
    const track = toggle.locator('xpath=..').locator('.native-switch-track')
    await expect(track).toHaveCSS('height', '24px')
    // 点轨道之外的触控留白，验证扩大的是实际命中区域而非只增加视觉间距。
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height - 2)
    await expect(toggle).toBeChecked()
  } finally {
    await context.close()
  }
})