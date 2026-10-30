import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

// 在真实浏览器中加载共用图标与样式，隔离无关业务请求；mask 的背景必须保留系统前景色。
test('native mask icons keep their system foreground in forced colors', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit 不模拟 forced-colors 系统调色板。')
  const result = await build({
    bundle: true, write: false, format: 'iife', jsx: 'automatic', loader: { '.svg': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"test"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import { createRoot } from 'react-dom/client'
      import { NativeAssetIcon } from './src/ui/NativeAssetIcon'
      const asset = 'data:image/svg+xml;base64,${readFileSync('src/assets/common/close.svg').toString('base64')}'
      createRoot(document.getElementById('root')!).render(<>
        <button className="menu-trigger" style={{ color: 'red' }}><NativeAssetIcon asset={asset} size={24} />菜单图标</button>
        <div className="topbar"><button className="timer-trigger"><NativeAssetIcon asset={asset} size={24} />计时器图标</button></div>
        <span className="workspace-identity-icon" data-icon-tone="neutral"><svg aria-hidden="true" className="workspace-design-glyph" style={{ '--workspace-glyph': 'url("' + asset + '")', width: 24, height: 24 }} /></span>
      </>)
    ` },
  })
  await page.emulateMedia({ forcedColors: 'active' })
  await page.setContent('<!doctype html><html><body><main id="root"></main></body></html>')
  await page.addStyleTag({ content: ['apple-tokens.css', 'apple-shell.css', 'apple-identity.css'].map((file) => readFileSync(`src/styles/${file}`, 'utf8')).join('\n') })
  await page.addScriptTag({ content: result.outputFiles[0].text })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme })
    for (const selector of ['.menu-trigger .native-asset-icon', '.timer-trigger .native-asset-icon', '.workspace-design-glyph']) {
      const icon = page.locator(selector)
      await expect(icon).toBeVisible()
      const style = await icon.evaluate((element) => {
        const own = getComputedStyle(element)
        const parent = getComputedStyle(element.parentElement!)
        return { color: own.color, background: own.backgroundColor, foreground: parent.color, mask: own.maskImage }
      })
      expect(style.mask).not.toBe('none')
      expect(style.color).toBe(style.foreground)
      expect(style.background).toBe(style.foreground)
    }
  }
})