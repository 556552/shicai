import { build } from 'esbuild'
import { expect, test, type Route } from '@playwright/test'

let fixture = ''
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import { createRoot } from 'react-dom/client'
      import { MaterialGraphWorkbench } from './src/modules/materialGraphWorkbench'
      createRoot(document.getElementById('root')).render(<MaterialGraphWorkbench groups={[{ id: 1, name: '一库' }, { id: 2, name: '二库' }]} onClose={() => {}} />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'iife',
    loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' },
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  })
  fixture = result.outputFiles[0].text
})

function graph(groupId: number) {
  return { rootItemId: groupId, engine: 'sql', configuredEngine: 'sql', fallbackReason: null, edges: [], nodes: [
    { id: groupId, groupId, groupName: groupId === 1 ? '一库' : '二库', itemType: 'text', title: groupId === 1 ? '旧筛选资料' : '新筛选资料', valuePreview: '' },
  ] }
}

test('late initial graph response cannot replace the latest refreshed filter', async ({ page }) => {
  const requests: Route[] = []
  await page.route('http://graph-fixture.test/**', async route => {
    const command = new URL(route.request().url()).pathname.split('/').at(-1)
    if (command === 'list_material_relation_types') return route.fulfill({ json: [] })
    if (command === 'load_material_group_graph') { requests.push(route); return }
    if (route.request().url().includes('/api/')) throw new Error(`未模拟请求 ${command}`)
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><body><main id="root"></main></body></html>' })
  })
  await page.goto('http://graph-fixture.test/')
  await page.addScriptTag({ content: fixture })
  await expect.poll(() => requests.length).toBe(1)
  await page.getByRole('combobox', { name: '素材库', exact: true }).selectOption('2')
  await page.getByRole('button', { name: '刷新图谱', exact: true }).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests.map(route => route.request().postDataJSON().groupId)).toEqual([1, 2])
  await requests[1].fulfill({ json: graph(2) })
  const nodes = page.locator('.material-graph-node-list')
  await expect(nodes).toContainText('新筛选资料')
  const staleResponse = page.waitForResponse(response => response.request() === requests[0].request())
  await requests[0].fulfill({ json: graph(1) })
  await (await staleResponse).finished()
  // 网络响应已完整交付，再等一次渲染提交，避免断言抢在旧状态写入之前。
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(nodes).toContainText('新筛选资料')
  await expect(nodes).not.toContainText('旧筛选资料')
  await expect(page.getByRole('combobox', { name: '素材库', exact: true })).toHaveValue('2')
})