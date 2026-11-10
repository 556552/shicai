import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixtureScript = ''
let fixtureStyles = ''
test.beforeAll(async () => {
  // 内存打包真实组件与样式，开发服务和生产服务都使用同一份浏览器验证内容。
  const result = await build({
    entryPoints: ['tests/e2e/fixtures/markdown-inline-math.tsx'],
    outdir: '/tmp/shicai-inline-math-fixture',
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic',
    loader: { '.tsv': 'text', '.svg': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' },
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  })
  fixtureScript = result.outputFiles.find((file) => file.path.endsWith('.js'))!.text
  fixtureStyles = result.outputFiles.find((file) => file.path.endsWith('.css'))!.text
})

test('inline formulas keep their baseline and scroll completely within narrow prose', async ({ page }) => {
  await page.route('**/__inline_math__', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="source"></main></body></html>' }))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/__inline_math__')
  await page.addStyleTag({ content: fixtureStyles })
  await page.addScriptTag({ type: 'module', content: fixtureScript })
  await expect(page.locator('.katex')).toHaveCount(2)
  await page.evaluate(() => document.fonts.ready)
  const geometry = await page.evaluate(() => {
    const math = document.querySelectorAll<HTMLElement>('.katex')
    const short = math[0].parentElement!
    const long = math[1].parentElement!
    const glyph = math[0].querySelector<HTMLElement>('.katex-html')!
    const before = glyph.getBoundingClientRect().top
    short.style.display = 'inline'
    const ordinary = glyph.getBoundingClientRect().top
    short.style.display = ''
    long.scrollLeft = long.scrollWidth
    return {
      baselineDifference: Math.abs(before - ordinary),
      pageWidth: document.documentElement.clientWidth,
      bodyWidth: document.body.scrollWidth,
      width: long.clientWidth,
      scrollWidth: long.scrollWidth,
      scrollLeft: long.scrollLeft,
      lastRight: math[1].querySelector('.katex-html')!.getBoundingClientRect().right,
      viewportRight: long.getBoundingClientRect().right,
    }
  })
  expect(geometry.bodyWidth).toBeLessThanOrEqual(geometry.pageWidth)
  expect(geometry.width).toBeLessThanOrEqual(343)
  expect(geometry.scrollWidth).toBeGreaterThan(geometry.width)
  expect(geometry.scrollLeft).toBeGreaterThan(0)
  expect(geometry.lastRight).toBeLessThanOrEqual(geometry.viewportRight + 1)
  expect(geometry.baselineDifference).toBeLessThanOrEqual(1)
  await expect(page.locator('#source')).toContainText('完整结尾')
})