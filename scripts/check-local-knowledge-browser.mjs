/* global window, indexedDB, IDBObjectStore */
import assert from 'node:assert/strict'
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { validatePersonalKnowledgeEntries } from '../shared/personalKnowledge.mjs'
import { build } from 'esbuild'
import { chromium, webkit } from '@playwright/test'

// 无应用服务和生产数据：临时上下文验证真实 IndexedDB，并用内存 API 夹具验证跨设备读写。
// 用法：node scripts/check-local-knowledge-browser.mjs [chromium|webkit]
const browsers = { chromium, webkit }
const selected = process.argv[2] ? [process.argv[2]] : Object.keys(browsers)
if (selected.some((name) => !browsers[name])) throw new Error('浏览器参数必须是 chromium 或 webkit')
const bundle = (await build({
  stdin: {
    contents: `import { createElement, useEffect, useSyncExternalStore } from 'react'; import { createRoot } from 'react-dom/client';
import * as ai from './src/modules/knowledgeWorkspaceStore.ts'; import * as exam from './src/modules/examKnowledgeStore.ts';
export { ai, exam };
function Observer() { const state = ai.useKnowledgeWorkspaceState(); useSyncExternalStore(ai.aiKnowledgeStorage.subscribeStatus, ai.aiKnowledgeStorage.getStatus); useEffect(() => { window.observed = state.customEntries }, [state]); return null }
export function mount() { createRoot(document.getElementById('root')).render(createElement(Observer)) }`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'browser', format: 'esm',
  define: { 'import.meta.env': '{}' },
  plugins: [{
    name: 'knowledge-client-only',
    setup(build) {
      // 提取真实 API 包装函数，保留统一请求/校验链路，不为存储回归打包整个工作区 UI。
      build.onLoad({ filter: /[/\\]backendHooks\.ts$/ }, async ({ path }) => {
        const source = await readFile(path, 'utf8')
        const wrappers = source.match(/^export function (?:loadPersonalKnowledge|savePersonalKnowledge)\([\s\S]*?^}/gm)
        assert.equal(wrappers?.length, 2, '个人知识 API 包装函数需要同步更新浏览器夹具')
        return { contents: `import { callBackend } from './src/backend.ts';\n${wrappers.join('\n')}`, loader: 'ts', resolveDir: process.cwd() }
      })
    },
  }],
})).outputFiles[0].text
const remoteCollections = new Map()
let saveRequests = 0
const server = http.createServer(async (request, response) => {
  if (request.url?.startsWith('/api/')) {
    response.setHeader('content-type', 'application/json')
    try {
      let body = ''
      for await (const chunk of request) body += chunk
      const payload = JSON.parse(body)
      if (!['ai', 'exam'].includes(payload.kind)) throw new Error('无效知识类型')
      const current = remoteCollections.get(payload.kind) ?? { kind: payload.kind, revision: '', entries: [], updatedAt: null }
      if (request.url === '/api/load_personal_knowledge') { response.end(JSON.stringify(current)); return }
      if (request.url !== '/api/save_personal_knowledge') throw new Error('未知夹具接口')
      if (payload.expectedRevision !== current.revision) {
        response.writeHead(409)
        response.end(JSON.stringify({ message: '知识已在另一设备更新，请重新读取', code: 'REVISION_CONFLICT' }))
        return
      }
      validatePersonalKnowledgeEntries(payload.kind, payload.entries)
      const next = { kind: payload.kind, revision: randomUUID(), entries: payload.entries, updatedAt: new Date().toISOString() }
      remoteCollections.set(payload.kind, next)
      saveRequests += 1
      response.end(JSON.stringify(next))
    } catch (error) { response.writeHead(400); response.end(JSON.stringify({ message: error.message })) }
    return
  }
  response.setHeader('content-type', request.url === '/bundle.js' ? 'text/javascript' : 'text/html')
  response.end(request.url === '/bundle.js' ? bundle : '<!doctype html><title>Local knowledge check</title><div id="root"></div>')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
const legacyKey = 'random-token-studio:ai-knowledge-entries:v1'
const draft = { title: '并发知识', body: '完整正文', category: '分类', summary: '摘要', sourceLabel: '', sourceUrl: '', tags: [] }
const legacy = { version: 1, selectedEntryId: 'custom:legacy', customEntries: [{ ...draft, id: 'custom:legacy', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] }
async function load(page) {
  await page.goto(origin)
  await page.evaluate(async (draft) => { window.api = await import('/bundle.js'); window.draft = draft; window.api.mount() }, draft)
}
try {
  for (const name of selected) {
    const browser = await browsers[name].launch({ headless: true })
    try {
      const context = await browser.newContext()
      const pages = await Promise.all([context.newPage(), context.newPage()])
      await pages[0].goto(origin)
      await pages[0].evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify(legacy)), { key: legacyKey, legacy })
      await Promise.all(pages.map(load))
      await Promise.all(pages.map((page) => page.waitForFunction(() => window.observed?.length === 1)))
      const batches = await Promise.all(pages.map((page, index) => page.evaluate((index) => Promise.all(Array.from({ length: 10 }, (_, offset) => window.api.ai.addCustomKnowledgeEntry({ ...window.draft, title: `${index}-${offset}` }))), index)))
      const added = batches.flat()
      const exported = await pages[0].evaluate(() => window.api.ai.exportCustomKnowledge())
      assert.equal(exported.entries.length, 21)
      const edits = await Promise.all(pages.map((page, index) => page.evaluate(async ({ item, index }) => {
        try { await window.api.ai.updateCustomKnowledgeEntry(item.id, { ...window.draft, title: `胜出修改-${index}` }, item); return 'saved' }
        catch (error) { return error.message }
      }, { item: added[0], index })))
      assert.equal(edits.filter((result) => result === 'saved').length, 1)
      assert.equal(edits.filter((result) => result.includes('其他页面修改')).length, 1)
      await Promise.all(pages.map((page) => page.waitForFunction(() => window.observed?.length === 21 && window.observed.some((entry) => entry.title.startsWith('胜出修改-')))))
      const current = await pages[1].evaluate(() => window.api.ai.exportCustomKnowledge())
      await load(pages[0])
      await pages[0].waitForFunction(() => window.observed?.length === 21)
      assert.deepEqual(await pages[0].evaluate(() => window.api.ai.exportCustomKnowledge()), current)
      // 原 localStorage 副本不再是写入源；刷新不能用它回退已经提交到 IDB 的数据。
      assert.equal(await pages[0].evaluate((key) => localStorage.getItem(key), legacyKey), JSON.stringify(legacy))
      const quota = await pages[0].evaluate(async () => {
        const original = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') }
        try { await window.api.ai.addCustomKnowledgeEntry(window.draft); return 'unexpected success' }
        catch (error) { return error.message }
        finally { IDBObjectStore.prototype.put = original }
      })
      assert.match(quota, /本次修改未保存/)
      assert.deepEqual(await pages[0].evaluate(() => window.api.ai.exportCustomKnowledge()), current)
      // put 已成功仍可能整笔事务回滚；此时不得发布成功或改变持久化内容。
      const lateAbort = await pages[0].evaluate(async () => {
        const original = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = function (...args) {
          const request = original.apply(this, args)
          request.addEventListener('success', () => this.transaction.abort())
          return request
        }
        try { await window.api.ai.addCustomKnowledgeEntry(window.draft); return 'unexpected success' }
        catch (error) { return error.message }
        finally { IDBObjectStore.prototype.put = original }
      })
      assert.match(lateAbort, /本次修改未保存/)
      assert.deepEqual(await pages[0].evaluate(() => window.api.ai.exportCustomKnowledge()), current)
      const examDraft = { title: '应试', summary: '摘要', categoryId: 'simulation', steps: ['步骤'], aliases: [], keywords: [], formats: ['通用'], boundary: '', rationale: '', sourceNote: '' }
      await Promise.all(pages.map((page) => page.evaluate((draft) => window.api.exam.saveCustomExamKnowledge(draft), examDraft)))
      assert.equal((await pages[0].evaluate(() => window.api.exam.exportCustomExamKnowledge())).entries.length, 2)
      await context.close()
      const migrationContext = await browser.newContext()
      const migrationPage = await migrationContext.newPage()
      await migrationPage.goto(origin)
      const failedMigration = await migrationPage.evaluate(async ({ key, legacy, draft }) => {
        localStorage.setItem(key, JSON.stringify(legacy))
        const api = await import('/bundle.js')
        const original = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError') }
        let message = ''
        try { await api.ai.addCustomKnowledgeEntry(draft) } catch (error) { message = error.message }
        finally { IDBObjectStore.prototype.put = original }
        return { message, legacy: localStorage.getItem(key), restored: await api.ai.exportCustomKnowledge() }
      }, { key: legacyKey, legacy, draft })
      assert.match(failedMigration.message, /本次修改未保存/)
      assert.equal(failedMigration.legacy, JSON.stringify(legacy))
      assert.equal(failedMigration.restored.entries.length, 1)
      // 合法 JSON 的坏集合不能被后续新增覆盖，也不能导出成看似成功的空备份。
      const corrupt = await migrationPage.evaluate(async ({ key, draft }) => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('random-token-studio-local-knowledge-v1', 1)
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        const original = { version: 1, customEntries: { recoverable: draft } }
        const transaction = db.transaction('collections', 'readwrite')
        transaction.objectStore('collections').put(original, key)
        await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onabort = reject })
        const api = await import('/bundle.js')
        const errors = []
        for (const action of [() => api.ai.addCustomKnowledgeEntry(draft), () => api.ai.exportCustomKnowledge()]) {
          try { await action(); errors.push('unexpected success') } catch (error) { errors.push(error.message) }
        }
        const saved = await new Promise((resolve, reject) => {
          const request = db.transaction('collections').objectStore('collections').get(key)
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        db.close()
        return { errors, unchanged: JSON.stringify(saved) === JSON.stringify(original) }
      }, { key: legacyKey, draft })
      assert.equal(corrupt.unchanged, true)
      assert.equal(corrupt.errors.length, 2)
      assert.ok(corrupt.errors.every((message) => message.includes('原有本机知识')))
      await migrationContext.close()
      // 两个独立上下文模拟不同设备；不共享 localStorage/IndexedDB，只通过真实 HTTP 客户端访问夹具。
      remoteCollections.clear()
      saveRequests = 0
      const syncContexts = await Promise.all([browser.newContext(), browser.newContext()])
      try {
        const syncPages = await Promise.all(syncContexts.map((item) => item.newPage()))
        await Promise.all(syncPages.map(load))
        await Promise.all(syncPages.map((page) => page.waitForFunction(() => window.observed?.length === 0)))
        const localEntries = await Promise.all(syncPages.map((page, index) => page.evaluate((index) => window.api.ai.addCustomKnowledgeEntry({ ...window.draft, title: `设备 ${index} 本机知识` }), index)))
        await syncPages[0].evaluate(() => window.api.ai.aiKnowledgeStorage.setMode('server'))
        assert.equal(saveRequests, 1)
        await syncPages[1].evaluate(() => window.api.ai.aiKnowledgeStorage.setMode('server', { mergeLocal: false }))
        assert.equal(saveRequests, 1, '只连接服务端不得上传第二台设备的本机条目')
        await Promise.all(syncPages.map((page) => page.waitForFunction((id) => window.observed?.length === 1 && window.observed[0].id === id, localEntries[0].id)))
        await syncPages[0].evaluate(() => window.api.ai.updateCustomKnowledgeEntry(window.observed[0].id, { ...window.draft, title: '服务端更新' }, window.observed[0]))
        await syncPages[1].evaluate(() => window.api.ai.aiKnowledgeStorage.refresh())
        await syncPages[1].waitForFunction(() => window.observed?.[0]?.title === '服务端更新')
        const remote = await syncPages[1].evaluate(() => window.api.ai.exportCustomKnowledge())
        assert.equal(remote.entries[0].title, '服务端更新')
        await Promise.all(syncPages.map((page) => page.evaluate(() => window.api.ai.aiKnowledgeStorage.setMode('local'))))
        const originals = await Promise.all(syncPages.map((page) => page.evaluate(() => window.api.ai.exportCustomKnowledge())))
        originals.forEach((data, index) => assert.deepEqual(data.entries, [localEntries[index]]))
        assert.equal(remoteCollections.get('ai').entries[0].title, '服务端更新')
        const conflict = await syncPages[0].evaluate(async () => {
          try { await window.api.ai.aiKnowledgeStorage.setMode('server'); return 'unexpected success' }
          catch (error) { return error.message }
        })
        assert.match(conflict, /不同版本/)
        await syncPages[0].evaluate(() => window.api.ai.aiKnowledgeStorage.setMode('server', { mergeLocal: false }))
        assert.equal((await syncPages[0].evaluate(() => window.api.ai.exportCustomKnowledge())).entries[0].title, '服务端更新')
        console.log(`${name}: opt-in upload, isolated device read, connect-only without upload, edit/refresh, JSON export, preserved local originals and merge-conflict reconnect passed`)
      } finally { await Promise.all(syncContexts.map((item) => item.close())) }
      console.log(`${name}: migration/reload, 20 concurrent additions, one conflicting edit, cross-page refresh, latest export, quota failure, post-put transaction abort, migration retry and corrupt storage preservation passed`)
    } finally { await browser.close() }
  }
} finally { server.close() }