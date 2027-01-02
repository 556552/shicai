import { build } from 'esbuild'
import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('断网时默认请求选择最近的完整快照，服务探测和筛选请求不借用缓存', async ({ page, context }) => {
  // 隔离页面使用真实 IndexedDB 和请求校验，避免依赖生产构建或已有登录状态。
  await page.route('**/offline-test', (route) => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  await page.route('**/api/load_app_data', (route) => route.abort())
  await page.goto('/offline-test')
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import { callBackend } from './src/backend'
      import { validateCommandPayload } from './shared/commandSchemas.mjs'
      import { cacheOfflineAppDataSnapshot, cacheOfflineSnapshot, resetOfflineSnapshotScope } from './src/modules/offlineDatabase'
      window.checkSnapshots = async (prepare) => {
        const body = { dbConfig: { driver: 'mysql' }, status: { ok: true, message: '' }, settings: {},
          groups: [{ id: 1, name: '测试' }], activeGroupId: 1, items: [{ id: 10, groupId: 1, value: '旧' }],
          history: [], presets: [], quoteGroups: [], quoteItems: [], memory: { summary: null, dueReviews: [], upcomingReviews: [] } }
        const load = (groupId, extra = {}, networkOnly = false) => callBackend('load_app_data',
          { groupId, memorySummary: true, ...extra }, { networkOnly, maxAttempts: 1 })
          .then(data => data.items[0].value, () => null)
        if (prepare) {
          await cacheOfflineSnapshot('load_app_data', validateCommandPayload('load_app_data', { groupId: 1, memorySummary: true }), body)
          await cacheOfflineAppDataSnapshot({ ...body, items: [{ ...body.items[0], value: '新' }] })
          // 超过单份容量时必须保留原快照和默认库重定向，不能只留下截断正文。
          await cacheOfflineAppDataSnapshot({ ...body, items: [{ ...body.items[0], value: '测'.repeat(2 * 1024 * 1024) }] })
          await cacheOfflineAppDataSnapshot({ ...body, deferredResources: ['history'] })
          const unavailable = { ...body, status: { ok: false, message: '数据库暂不可用' }, items: [] }
          await cacheOfflineAppDataSnapshot(unavailable)
          await cacheOfflineSnapshot('load_app_data', validateCommandPayload('load_app_data', { groupId: 1, memorySummary: true }), unavailable)
          return [await load(null), await load(1)]
        }
        const results = await Promise.all([load(null), load(1), load(2), load(1, { materialQuery: { searchTerm: '筛选' } }),
          load(1, { deferResources: true }), load(1, {}, true)])
        resetOfflineSnapshotScope()
        return [...results, await load(1)]
      }
    ` },
    bundle: true, write: false, define: { 'import.meta.env': '{}' },
  })
  const check = (prepare: boolean) => page.evaluate((prepare) =>
    (window as unknown as { checkSnapshots: (prepare: boolean) => Promise<unknown[]> }).checkSnapshots(prepare), prepare)
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  expect(await check(true)).toEqual(['新', '新'])
  // 重建页面环境，确认冷启动读到的是同一会话已落盘的数据。
  await page.reload()
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await context.setOffline(true)
  expect(await check(false)).toEqual(['新', '新', null, null, null, null, null])
})

test('快照按库合并，延迟任务不能覆盖新数据，联网但服务器不可达时优先恢复完整副本', async ({ page }) => {
  await page.route('**/snapshot-test', (route) => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  await page.route('**/api/load_app_data', (route) => route.abort())
  await page.goto('/snapshot-test')
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import { callBackend } from './src/backend'
      import { validateCommandPayload } from './shared/commandSchemas.mjs'
      import { cacheOfflineSnapshot, scheduleOfflineAppDataSnapshot as schedule } from './src/modules/offlineDatabase'
      window.recover = async () => {
        const body = (id, value) => ({ dbConfig: { driver: 'mysql' }, status: { ok: true, message: '' }, settings: {},
          groups: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }], activeGroupId: id, items: [{ id: 10, groupId: id, value }],
          history: [], presets: [], quoteGroups: [], quoteItems: [], memory: { summary: null, dueReviews: [], upcomingReviews: [] } })
        const payload = (groupId, deferResources = false) => validateCommandPayload('load_app_data', { groupId, memorySummary: true, deferResources })
        const read = async (id) => (await callBackend('load_app_data', payload(id, !id), { maxAttempts: 1, preferCompleteSnapshot: !id })).items[0].value
        const wait = () => new Promise(resolve => setTimeout(resolve, 450))
        await cacheOfflineSnapshot('load_app_data', payload(null,true), {...body(1,'partial'),deferredResources:['history']})
        schedule(body(1, 'A'))
        schedule(body(2, 'B'))
        schedule({...body(2, 'incomplete'), deferredResources:['history']})
        await wait()
        const values = [await read(1),await read(2),await read(null)]
        const now = Date.now
        Date.now = () => 1800000000000
        schedule(body(1,'stale'))
        await cacheOfflineSnapshot('load_app_data', payload(1), body(1,'latest'))
        await cacheOfflineSnapshot('load_app_data', payload(1), {...body(1,'partial'),deferredResources:['history']})
        Date.now = now
        await wait()
        const first = [await read(1), await read(null)]
        const fetch = window.fetch
        let finish, ready
        const started = new Promise(resolve => { ready = resolve })
        const response = value => new Response(JSON.stringify(body(2, value)), {headers:{'content-type':'application/json'}})
        window.fetch = () => finish ? Promise.resolve(response('new')) : new Promise(resolve => { finish = resolve; ready() })
        const pending = read(2)
        await started
        await read(2)
        finish(response('old'))
        await pending
        window.fetch = fetch
        await wait()
        return [...values, ...first, await read(2)]
      }
    ` }, bundle: true, write: false, define: { 'import.meta.env': '{}' },
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  expect(await page.evaluate(() => (window as unknown as { recover: () => Promise<string[]> }).recover())).toEqual(['A', 'B', 'B', 'latest', 'latest', 'new'])
})

test('快照淘汰和时钟回拨后仍能按库读取最新完整副本', async ({ page }) => {
  await page.route('**/snapshot-clock', (route) => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  await page.goto('/snapshot-clock')
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import { validateCommandPayload } from './shared/commandSchemas.mjs'
      import { cacheOfflineAppDataSnapshot, cacheOfflineSnapshot, readOfflineSnapshot } from './src/modules/offlineDatabase'
      window.verifyClock = async (prepare) => {
        const command = 'load_app_data'
        const payload = groupId => validateCommandPayload(command, { groupId, memorySummary: true })
        const body = value => ({ activeGroupId: 1, value, status: { ok: true } })
        const read = async groupId => (await readOfflineSnapshot(command, payload(groupId)))?.value ?? null
        Date.now = () => prepare ? 1800000000000 : 1799999990000
        if (prepare) {
          await cacheOfflineAppDataSnapshot(body('local'))
          await cacheOfflineSnapshot(command, payload(1), body('new'))
          for (let id = 1; id <= 18; id++) await cacheOfflineSnapshot('load_history_detail', { id }, { id })
          return [await read(null), await read(1)]
        }
        await cacheOfflineSnapshot(command, payload(1), body('fresh'))
        const value = await read(1)
        await cacheOfflineSnapshot(command, payload(null), body('default'))
        return [value, await read(null), await read(1), await read(2)]
      }
    ` }, bundle: true, write: false, define: { 'import.meta.env': '{"VITE_OFFLINE_SNAPSHOT_LIMIT":20}' },
  })
  const run = async (prepare: boolean) => {
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    return page.evaluate((flag) => (window as unknown as { verifyClock: (flag: boolean) => Promise<string[]> }).verifyClock(flag), prepare)
  }
  expect(await run(true)).toEqual(['new', 'new'])
  await page.reload()
  expect(await run(false)).toEqual(['fresh', 'default', 'default', null])
})

for (const repeated of [false, true]) {
  test(`命令面板分包失败后${repeated ? '再次失败仍可取消' : '重试成功并可重新打开'}`, async ({ context, page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await mockFeedbackApp(context)
    const requests = new Set<string>()
    await page.route(/\/commandPaletteDialog\d*(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/, (route) => {
      requests.add(route.request().url())
      return repeated || requests.size === 1 ? route.abort() : route.continue()
    })
    await page.goto('/')
    const opener = page.getByRole('button', { name: '命令面板', exact: true })
    await opener.click()
    const alert = page.getByRole('alert').filter({ hasText: '加载失败' })
    await alert.getByRole('button', { name: '重试', exact: true }).click()
    const dialog = page.locator('.command-palette-dialog')
    if (repeated) {
      await page.getByRole('alert').filter({ hasText: '重试仍未成功' }).getByRole('button', { name: '取消' }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    } else {
      await expect(dialog).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await opener.click()
      await expect(dialog).toBeVisible()
      await expect(dialog.getByLabel('搜索命令')).toBeFocused()
    }
    expect(requests.size).toBe(2)
  })
}