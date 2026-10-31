import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixture = ''

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { PreviewTargetGroupMenu } from './src/DocumentPreviewTargetGroupMenu'
      import { PREVIEW_TARGET_GROUP_PAGE_SIZE } from './src/modules/documentImportPreviewSupport'
      const groups = Array.from({ length: PREVIEW_TARGET_GROUP_PAGE_SIZE + 1 }, (_, index) => ({ id: index + 1, name: '素材库 ' + (index + 1) }))
      groups.push({ id: 9999, name: '搜索目标库' })
      function Fixture() {
        const [value, setValue] = useState<number | ''>('')
        return <><PreviewTargetGroupMenu value={value} defaultLabel="默认库" groups={groups} onChange={setValue} /><input aria-label="下一项" /><output>{value}</output></>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
    define: { 'import.meta.env': '{}' },
    loader: { '.css': 'empty', '.svg': 'dataurl', '.tsv': 'text' },
    logLevel: 'error',
  })
  fixture = result.outputFiles[0].text
})

test('target library search retains focus within the field and closes after leaving it', async ({ page }) => {
  await page.setContent('<main id="root"></main>')
  await page.addScriptTag({ content: fixture })
  const menu = page.getByRole('combobox', { name: '目标素材库' })
  const search = page.getByRole('textbox', { name: '搜索目标素材库' })
  await menu.focus()
  // 从原生选择框移到搜索框不能卸载输入；键盘和指针走同一个容器焦点边界。
  await menu.press('Shift+Tab')
  await expect(search).toBeFocused()
  await search.fill('搜索目标库')
  await search.press('Tab')
  await expect(menu).toBeFocused()
  await expect(menu.locator('option')).toHaveCount(2)
  await menu.selectOption('9999')
  await expect(page.locator('output')).toHaveText('9999')
  await search.click()
  await expect(search).toBeFocused()
  await search.press('Tab')
  await menu.press('Tab')
  await expect(page.getByRole('textbox', { name: '下一项' })).toBeFocused()
  await expect(search).toHaveCount(0)
  await expect(menu).toHaveValue('9999')
})