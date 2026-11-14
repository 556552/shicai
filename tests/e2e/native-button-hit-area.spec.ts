import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'

// 紧凑密度用例明确使用鼠标；下方独立触摸上下文继续验证完整触控目标。
test.use({ hasTouch: false, isMobile: false })

let fixture = ''
const styles = ['apple-tokens.css', 'apple-controls.css', 'apple-primitives.css', 'apple-mobile.css']
  .map((file) => readFileSync(`src/styles/${file}`, 'utf8')).join('\n')

test.beforeAll(async () => {
  // 挂载真实按钮与实际级联，覆盖 Portal 内未继承工作台类名的公共操作。
  const result = await build({
    stdin: {
      contents: `
        import { useState } from 'react'
        import { createRoot } from 'react-dom/client'
        import { NativeButton } from './src/ui/NativeButton'
        function Fixture() {
          const [primary, setPrimary] = useState(0)
          const [secondary, setSecondary] = useState(0)
          return <div>
            <NativeButton className="native-action-button primary" onClick={() => setPrimary((value) => value + 1)}>主操作</NativeButton>
            <NativeButton className="native-action-button" onClick={() => setSecondary((value) => value + 1)}>副操作</NativeButton>
            <output aria-label="主操作次数">{primary}</output>
            <output aria-label="副操作次数">{secondary}</output>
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

test('primary and secondary buttons keep desktop density and expand on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mount(page)
  expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches)).toBe(true)
  for (const label of ['主操作', '副操作']) {
    const button = page.getByRole('button', { name: label, exact: true })
    await expect(button).toBeVisible()
    expect((await button.boundingBox())!.height).toBe(28)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const label of ['主操作', '副操作']) {
    const button = page.getByRole('button', { name: label, exact: true })
    const box = await button.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
})

test('wide touch screens can activate both buttons at the edge of their 44 pixel targets', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 768 } })
  try {
    const page = await context.newPage()
    await mount(page)
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    for (const label of ['主操作', '副操作']) {
      const button = page.getByRole('button', { name: label, exact: true })
      await expect(button).toBeVisible()
      const box = await button.boundingBox()
      expect(box!.height).toBeGreaterThanOrEqual(44)
      expect(box!.width).toBeGreaterThanOrEqual(44)
      // 在紧凑按钮原有边界之外点击，确认命中区域也随触控尺寸扩大。
      await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height - 2)
      await expect(page.getByLabel(`${label}次数`, { exact: true })).toHaveText('1')
    }
  } finally {
    await context.close()
  }
})