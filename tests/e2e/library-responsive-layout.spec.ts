import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

// 使用真实样式与目录组件，独立验证内容容器宽度、字号和触控安全区。
const styles = ['apple-tokens', 'apple-shell', 'apple-controls', 'apple-primitives', 'apple-panels', 'apple-dialogs', 'apple-identity', 'apple-typography', 'apple-accessibility', 'apple-mobile', 'apple-category-outline', 'apple-reorderable-list', 'apple-material-library-view', 'apple-library-files']
  .map((name) => readFileSync(new URL(`../../src/styles/${name}.css`, import.meta.url), 'utf8')).join('\n')
const base = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles}*{box-sizing:border-box}body{margin:0}</style>`
let outlineFixture = ''

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { CategoryOutline } from './src/ui/CategoryOutline'
      function Fixture() {
        const [expanded, setExpanded] = useState(true)
        const [selected, setSelected] = useState('chapter')
        const nodes = [
          { key: 'chapter', parentKey: null, depth: 0, label: '第一章', hasChildren: true, expanded },
          { key: 'section', parentKey: 'chapter', depth: 1, label: '第一节', hasChildren: false, expanded: true },
        ]
        return <aside className="library-file-sidebar"><CategoryOutline treeOnly wrapLabels={false} ariaLabel="完整文档层级目录" nodes={nodes} selectedKey={selected} onSelect={setSelected} onToggle={() => setExpanded((value) => !value)} /></aside>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, loader: 'tsx', resolveDir: process.cwd() },
    bundle: true, jsx: 'automatic', write: false, minify: true, logLevel: 'silent', loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  outlineFixture = result.outputFiles[0].text
})

test('library list keeps names and actions reachable at 200 percent text size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.setContent(`${base}<div class="material-library-catalog" style="width:900px"><div class="material-library-grid" data-view="list"><article class="material-library-card"><button class="material-library-card-main"><span class="material-library-card-copy"><strong>年度学习资料素材库</strong><small>当前分类名称</small></span></button><div class="material-library-row-metadata"><span data-label="创建时间">2026/11/15</span><span data-label="最近更新">2026/11/15</span><span data-label="大小">18 KB</span></div><div class="material-library-card-actions"><button class="native-icon-action compact quiet" aria-label="置顶素材库"><svg width="14" height="14" aria-hidden="true"><path d="M7 1v12" stroke="currentColor" /></svg></button><button class="native-icon-action compact quiet" aria-label="管理素材库"><svg width="14" height="14" aria-hidden="true"><path d="M1 7h12" stroke="currentColor" /></svg></button></div></article></div></div>`)
  for (const fontSize of [16, 32]) {
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    const metrics = await page.locator('.material-library-card').evaluate((row) => {
      const bounds = row.getBoundingClientRect()
      // 图标按钮伪元素扩展命中区域；检查真实内容边界，避免把热区算成文字溢出。
      return { contentRight: Math.max(...Array.from(row.children, (element) => element.getBoundingClientRect().right)),
        nameWidth: row.querySelector('.material-library-card-main')!.getBoundingClientRect().width,
        rowRight: bounds.right, actionsRight: row.querySelector('.material-library-card-actions')!.getBoundingClientRect().right }
    })
    expect(metrics.nameWidth).toBeGreaterThan(150)
    expect(metrics.contentRight).toBeLessThanOrEqual(metrics.rowRight)
    expect(metrics.actionsRight).toBeLessThanOrEqual(metrics.rowRight)
  }
})

test('file viewer keeps controls and content inside portrait and landscape safe areas', async ({ page }) => {
  for (const size of [
    { width: 390, height: 844, top: 47, right: 0, bottom: 34, left: 0 },
    { width: 844, height: 390, top: 0, right: 47, bottom: 21, left: 47 },
  ]) {
    await page.setViewportSize(size)
    // 测试项目的安全区令牌；真实 env() 的设备映射仍由真机验收覆盖。
    await page.setContent(`${base}<style>:root{--apple-safe-area-top:${size.top}px;--apple-safe-area-right:${size.right}px;--apple-safe-area-bottom:${size.bottom}px;--apple-safe-area-left:${size.left}px}</style><section class="library-file-viewer-overlay"><div class="library-file-viewer"><header class="library-file-viewer-header"><div><span class="library-file-header-caption">文件素材</span><strong>测试文档.md</strong></div><button class="native-button native-icon-button" aria-label="关闭文件查看器">×</button></header><div class="library-file-viewer-actions"><button class="native-button">下载原文件</button></div><div class="library-file-viewer-layout"><aside class="library-file-sidebar">完整目录</aside><div class="library-file-content">正文内容</div></div></div></section>`)
    const metrics = await page.evaluate(() => {
      const close = document.querySelector('[aria-label="关闭文件查看器"]')!.getBoundingClientRect()
      const sidebar = document.querySelector('.library-file-sidebar')!.getBoundingClientRect()
      const content = document.querySelector('.library-file-content')!.getBoundingClientRect()
      return { closeTop: close.top, closeRight: close.right, sidebarLeft: sidebar.left, contentRight: content.right, contentBottom: content.bottom }
    })
    expect(metrics.closeTop).toBeGreaterThanOrEqual(size.top)
    expect(metrics.closeRight).toBeLessThanOrEqual(size.width - size.right)
    expect(metrics.sidebarLeft).toBeGreaterThanOrEqual(size.left)
    expect(metrics.contentRight).toBeLessThanOrEqual(size.width - size.right)
    expect(metrics.contentBottom).toBeLessThanOrEqual(size.height - size.bottom)
  }
})

test('file outline exposes individual branch toggles to mouse and touch', async ({ page }, testInfo) => {
  await page.setContent(`${base}<div id="root"></div>`)
  await page.addScriptTag({ content: outlineFixture })
  const collapse = page.getByRole('button', { name: '折叠 第一章', exact: true })
  await expect(collapse).toBeVisible()
  if (testInfo.project.use.hasTouch) {
    const box = (await collapse.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
    await collapse.tap()
  } else await collapse.click()
  await expect(page.getByRole('treeitem')).toHaveCount(1)
  const expand = page.getByRole('button', { name: '展开 第一章', exact: true })
  if (testInfo.project.use.hasTouch) await expand.tap()
  else await expand.click()
  await expect(page.getByRole('treeitem')).toHaveCount(2)
  await page.getByRole('treeitem').last().click()
  await expect(page.getByRole('treeitem').last()).toHaveAttribute('aria-selected', 'true')
})