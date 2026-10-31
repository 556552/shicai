import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test, type Page, type Route } from '@playwright/test'

let fixture = ''
let styles = ''
type Payload = Record<string, unknown>
type Reply = (payload: Payload, route: Route) => Promise<void>
const node = (id: number, title: string) => ({ id, title, groupId: 1, groupName: '资料库', itemType: 'text', valuePreview: `${title}正文` })
const suggestion = (id = 2, title = '推荐资料') => ({ item: node(id, title), score: 12, reasons: ['标题与正文共同包含：知识图谱', '共享标签：学习'] })
const response = (itemId = 1, suggestions = [suggestion(), suggestion(3, '另一个候选')]) => ({ itemId, suggestions, candidateCount: 6, limited: false, sourceIsolated: true, terms: ['知识图谱'] })

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { MaterialRelationSuggestions } from './src/modules/materialRelationSuggestions'
      import { MaterialRelationHealth } from './src/modules/materialRelationHealth'
      const types = [
        { key: 'references', forwardName: '引用', reverseName: '被引用', symmetric: false, enabled: true, color: null, sortOrder: 1, learningRole: 'path' },
        { key: 'related', forwardName: '相关', reverseName: '相关', symmetric: true, enabled: true, color: null, sortOrder: 2, learningRole: 'none' },
        { key: 'disabled', forwardName: '停用关系', reverseName: '停用关系', symmetric: false, enabled: false, color: null, sortOrder: 3, learningRole: 'none' },
      ]
      function Fixture() {
        const [itemId, setItemId] = useState(1)
        const [groupId, setGroupId] = useState(1)
        const [saved, setSaved] = useState(0)
        const [opened, setOpened] = useState('')
        return <main><button onClick={() => setItemId(9)}>切换当前素材</button>
          <button onClick={() => setGroupId(2)}>切换素材库</button>
          <output aria-label="成功保存次数">{saved}</output><output aria-label="已打开素材">{opened}</output>
          <MaterialRelationSuggestions key={itemId} itemId={itemId} groups={[{ id: 1, name: '资料库' }, { id: 2, name: '另一资料库' }]} types={types}
            onOpen={item => setOpened(item.title)} onSaved={() => setSaved(value => value + 1)} />
          <MaterialRelationHealth groupId={groupId} types={types} onOpen={item => setOpened(item.title)} />
        </main>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, jsx: 'automatic', format: 'esm', outfile: 'relation-fixture.js',
    loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' },
    define: { 'import.meta.env': '{}' },
  })
  fixture = result.outputFiles.find(file => file.path.endsWith('.js'))!.text
  styles = (await Promise.all(['src/index.css', ...['tokens', 'controls', 'primitives', 'dialogs', 'accessibility', 'mobile', 'material-relations'].map(name => `src/styles/apple-${name}.css`), 'src/styles/apple-material-relation-suggestions.css'].map(filename => readFile(filename, 'utf8')))).join('\n')
})

async function mount(page: Page, handlers: Record<string, Reply> = {}) {
  await page.route('http://relation-fixture.test/**', async route => {
    const command = new URL(route.request().url()).pathname.split('/').at(-1)!
    if (command.startsWith('api')) throw new Error(`未知请求 ${command}`)
    if (!route.request().url().includes('/api/')) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="root"></div></body></html>' })
    const payload = route.request().postDataJSON() as Payload
    if (handlers[command]) return handlers[command](payload, route)
    if (command === 'load_material_relation_suggestions') return route.fulfill({ json: response(Number(payload.itemId)) })
    if (command === 'load_material_relation_health') return route.fulfill({ json: { ...payload, items: [], nextCursor: null } })
    throw new Error(`未模拟请求 ${command}`)
  })
  await page.goto('http://relation-fixture.test/')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addStyleTag({ content: styles + '\nbody { margin: 0; padding: 16px; } main { max-width: 880px; margin: auto; min-width: 0; }' })
  await page.addScriptTag({ type: 'module', content: fixture })
}

test('recommendations require confirmation, preserve failed drafts and reuse the request id on retry', async ({ page }) => {
  const writes: Payload[] = []
  let saved = false
  await mount(page, {
    load_material_relation_suggestions: async (payload, route) => route.fulfill({ json: response(Number(payload.itemId), saved ? [suggestion(3, '另一个候选')] : undefined) }),
    save_material_relation: async (payload, route) => {
      writes.push(payload)
      if (writes.length === 1) return route.fulfill({ status: 400, json: { error: '临时无法保存，请重试' } })
      saved = true
      return route.fulfill({ json: { id: 10, revision: 1, message: '关系已保存' } })
    },
  })
  await expect(page.getByText('标题与正文共同包含：知识图谱').first()).toBeVisible()
  expect(writes).toHaveLength(0)
  await page.getByRole('button', { name: '打开素材', exact: true }).first().click()
  await expect(page.getByLabel('已打开素材')).toHaveText('推荐资料')
  await page.getByRole('button', { name: '选择关系', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '确认素材关系' })
  await expect(dialog.getByRole('button', { name: '确认建立关系', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(writes).toHaveLength(0)
  await page.getByRole('button', { name: '选择关系', exact: true }).first().click()
  await dialog.getByRole('combobox', { name: '关系类型', exact: true }).selectOption('references')
  await expect(dialog.getByRole('combobox', { name: '关系类型', exact: true }).locator('option[value="disabled"]')).toHaveCount(0)
  await dialog.getByRole('combobox', { name: '关系方向', exact: true }).selectOption('incoming')
  await dialog.getByRole('textbox', { name: '关系说明', exact: true }).fill('同一主题的前置资料')
  await dialog.getByRole('button', { name: '确认建立关系', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('临时无法保存')
  await expect(dialog.getByRole('textbox', { name: '关系说明', exact: true })).toHaveValue('同一主题的前置资料')
  await dialog.getByRole('button', { name: '确认建立关系', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByLabel('成功保存次数')).toHaveText('1')
  expect(writes).toHaveLength(2)
  expect(writes[0]).toMatchObject({ sourceItemId: 2, targetItemId: 1, typeKey: 'references', context: '同一主题的前置资料' })
  expect(writes[0].requestId).toBeTruthy()
  expect(writes[1].requestId).toBe(writes[0].requestId)
  await expect(page.getByRole('button', { name: '选择关系', exact: true })).toHaveCount(1)
})

test('late responses never replace a newly selected material', async ({ page }) => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let started = false
  await mount(page, {
    load_material_relation_suggestions: async (payload, route) => {
      if (payload.itemId === 1) { started = true; await gate }
      return route.fulfill({ json: response(Number(payload.itemId), [suggestion(Number(payload.itemId) === 1 ? 2 : 10, payload.itemId === 1 ? '迟到的旧候选' : '新素材关联')]) })
    },
  })
  await expect.poll(() => started).toBe(true)
  await page.getByRole('button', { name: '切换当前素材', exact: true }).click()
  await expect(page.getByText('新素材关联', { exact: true })).toBeVisible()
  release()
  await page.waitForTimeout(100)
  await expect(page.getByText('迟到的旧候选', { exact: true })).toHaveCount(0)
  await expect(page.getByText('新素材关联', { exact: true })).toBeVisible()
})

test('graph maintenance waits for a prerequisite rule and paginates the selected scope', async ({ page }) => {
  const queries: Payload[] = []
  await mount(page, {
    load_material_relation_health: async (payload, route) => {
      queries.push(payload)
      const after = Number(payload.afterId || 0)
      return route.fulfill({ json: { ...payload, items: [node(after ? 8 : 7, after ? '下一页资料' : '待维护资料')], nextCursor: after ? null : 7 } })
    },
  })
  await expect(page.getByRole('button', { name: '选择关系', exact: true })).toHaveCount(2)
  expect(queries).toHaveLength(0)
  await page.getByText('图谱维护', { exact: true }).click()
  await expect(page.getByText('待维护资料', { exact: true })).toBeVisible()
  expect(queries[0]).toMatchObject({ groupId: 1, kind: 'isolated', afterId: 0 })
  await page.getByRole('combobox', { name: '检查内容', exact: true }).selectOption('missing_prerequisite')
  await expect(page.getByRole('combobox', { name: '前置关系类型', exact: true })).toBeVisible()
  expect(queries).toHaveLength(1)
  await expect(page.getByRole('combobox', { name: '前置关系类型', exact: true }).locator('option[value="related"]')).toHaveCount(0)
  await page.getByRole('combobox', { name: '前置关系类型', exact: true }).selectOption('references')
  await expect.poll(() => queries.length).toBe(2)
  expect(queries[1]).toMatchObject({ kind: 'missing_prerequisite', typeKey: 'references', direction: 'outgoing', afterId: 0 })
  await page.getByRole('combobox', { name: '前置关系方向', exact: true }).selectOption('incoming')
  await expect.poll(() => queries.length).toBe(3)
  expect(queries[2]).toMatchObject({ direction: 'incoming', afterId: 0 })
  await page.getByRole('button', { name: '加载更多', exact: true }).click()
  await expect(page.getByText('下一页资料', { exact: true })).toBeVisible()
  expect(queries.at(-1)).toMatchObject({ afterId: 7, typeKey: 'references' })
  await expect(page.getByRole('button', { name: '加载更多', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '切换素材库', exact: true }).click()
  await expect.poll(() => queries.at(-1)?.groupId).toBe(2)
  expect(queries.at(-1)).toMatchObject({ afterId: 0 })
  await expect(page.getByText('下一页资料', { exact: true })).toHaveCount(0)
})

test('recommendations and confirmation fit a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mount(page)
  await expect(page.getByRole('button', { name: '选择关系', exact: true })).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: '选择关系', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '确认素材关系' })
  await dialog.getByRole('combobox', { name: '关系类型', exact: true }).selectOption('related')
  await expect(dialog.getByRole('combobox', { name: '关系方向', exact: true })).toHaveCount(0)
  expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await expect(dialog.getByRole('button', { name: '确认建立关系', exact: true })).toBeEnabled()
})

test('confirmation serializes double clicks and locks dismissal until the server replies', async ({ page }) => {
  let writes = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await mount(page, { save_material_relation: async (_payload, route) => {
    writes += 1
    await gate
    return route.fulfill({ json: { id: 10, revision: 1, message: '关系已保存' } })
  } })
  await page.getByRole('button', { name: '选择关系', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '确认素材关系' })
  await dialog.getByRole('combobox', { name: '关系类型', exact: true }).selectOption('references')
  // 同一事件循环触发两次，验证写锁在 React 下一次渲染之前已生效。
  await dialog.getByRole('button', { name: '确认建立关系', exact: true }).evaluate((element: HTMLButtonElement) => { element.click(); element.click() })
  await expect.poll(() => writes).toBe(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeDisabled()
  release()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByLabel('成功保存次数')).toHaveText('1')
  expect(writes).toBe(1)
})

test('failed suggestions can retry and a late library scope cannot replace the current scope', async ({ page }) => {
  let failed = false
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let started = false
  await mount(page, { load_material_relation_suggestions: async (payload, route) => {
    if (!failed) { failed = true; return route.fulfill({ status: 400, json: { error: '分析暂时失败，请重试' } }) }
    if (payload.groupId === 1) { started = true; await gate }
    return route.fulfill({ json: response(1, [suggestion(2, payload.groupId === 1 ? '旧范围候选' : payload.groupId === 2 ? '新范围候选' : '恢复后的候选')]) })
  } })
  await expect(page.getByRole('alert')).toContainText('分析暂时失败')
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText('恢复后的候选', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '推荐范围', exact: true }).selectOption('1')
  await expect.poll(() => started).toBe(true)
  await page.getByRole('combobox', { name: '推荐范围', exact: true }).selectOption('2')
  await expect(page.getByText('新范围候选', { exact: true })).toBeVisible()
  release()
  await page.waitForTimeout(100)
  await expect(page.getByText('旧范围候选', { exact: true })).toHaveCount(0)
  await expect(page.getByText('新范围候选', { exact: true })).toBeVisible()
})