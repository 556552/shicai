import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const projectRoot = path.resolve(import.meta.dirname, '../..')

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((error) => error ? reject(error) : resolve(port))
    })
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForHealth(child, baseUrl, output) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`服务在健康检查前退出：\n${output()}`)
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch {
      // 等待 SQLite 建库和监听端口。
    }
    await sleep(100)
  }
  throw new Error(`服务健康检查超时：\n${output()}`)
}

async function startService(overrides = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'random-token-user-journey-'))
  const port = await availablePort()
  const password = randomBytes(32).toString('hex')
  let output = ''
  const child = spawn(process.execPath, [path.join(projectRoot, 'server', 'lan-server.mjs')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      LOCAL_DESKTOP: '1',
      DESKTOP_ACCESS_PASSWORD: password,
      MOBILE_HOST: '127.0.0.1',
      MOBILE_PORT: String(port),
      MOBILE_ACCESS_PASSWORD: password,
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: path.join(root, 'journey.sqlite3'),
      APP_DATA_DIR: root,
      BACKUP_DIR: path.join(root, 'backups'),
      SEARCH_EMBEDDING_PROVIDER: 'disabled',
      SEARCH_RERANK_PROVIDER: 'disabled',
      ...overrides,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const appendOutput = (chunk) => { output = `${output}${chunk}`.slice(-40_000) }
  child.stdout.on('data', appendOutput)
  child.stderr.on('data', appendOutput)
  const baseUrl = `http://127.0.0.1:${port}`
  await waitForHealth(child, baseUrl, () => output)
  const call = async (command, payload = {}, headers = {}) => {
    const response = await fetch(`${baseUrl}/api/${command}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    })
    const body = await response.json().catch(() => null)
    assert.equal(response.ok, true, `${command} 失败 (${response.status}): ${JSON.stringify(body)}\n${output}`)
    return body
  }
  const login = await call('verify_access', { password })
  const tokenHeaders = { 'x-access-token': login.token }
  return {
    root,
    child,
    baseUrl,
    tokenHeaders,
    async call(command, payload = {}, extraHeaders = {}) {
      return call(command, payload, { ...tokenHeaders, ...extraHeaders })
    },
  }
}

async function stopService(service) {
  if (!service) return
  if (service.child.exitCode === null) {
    service.child.kill('SIGTERM')
    await Promise.race([
      new Promise((resolve) => service.child.once('exit', resolve)),
      sleep(5000),
    ])
    if (service.child.exitCode === null) service.child.kill('SIGKILL')
  }
  await rm(service.root, { recursive: true, force: true })
}

test('core user journey keeps each material library isolated after invalidation settings save', async (t) => {
  const service = await startService()
  t.after(() => stopService(service))
  const unique = `${Date.now()}-${randomBytes(3).toString('hex')}`

  const first = await service.call('create_group', { name: `中转 ${unique}` })
  const firstGroupId = Number(first.data.activeGroupId)
  const second = await service.call('create_group', { name: `806 ${unique}` })
  const secondGroupId = Number(second.data.activeGroupId)
  assert.notEqual(firstGroupId, secondGroupId)

  const firstItems = await service.call('add_items', {
    groupId: firstGroupId,
    rawText: `中转素材 ${unique}`,
    autoDeduplicate: true,
    requestId: `journey-first-${unique}`,
  })
  assert.ok(Array.isArray(firstItems.insertedIds) && firstItems.insertedIds.length === 1)
  assert.deepEqual(firstItems.insertedValues, [`中转素材 ${unique}`])
  const secondItems = await service.call('add_items', {
    groupId: secondGroupId,
    rawText: `806素材 ${unique}`,
    autoDeduplicate: true,
    requestId: `journey-second-${unique}`,
  })
  assert.ok(Array.isArray(secondItems.insertedIds) && secondItems.insertedIds.length === 1)

  const beforeSwitch = await service.call('load_app_data', { groupId: firstGroupId })
  const switchSettings = await service.call('save_app_settings', {
    settings: { ...beforeSwitch.settings, defaultGroupId: secondGroupId },
  }, { 'x-response-mode': 'invalidation' })
  assert.equal(switchSettings.data, undefined)
  assert.equal(switchSettings.response?.mode, 'invalidation')
  assert.equal(switchSettings.memorySettingsChanged, false)
  assert.ok(!(switchSettings.response?.change?.resources ?? []).some((resource) => resource.name === 'memory'))

  const pageOnly = await service.call('load_app_resources', {
    resources: ['materials'],
    groupId: secondGroupId,
    includeCatalog: false,
  })
  assert.equal(pageOnly.resources.materials.activeGroupId, secondGroupId)
  assert.equal(pageOnly.resources.materials.groups, undefined)
  assert.ok(Array.isArray(pageOnly.resources.materials.items))

  const openedSecond = await service.call('load_app_data', { groupId: secondGroupId })
  assert.equal(openedSecond.activeGroupId, secondGroupId)
  assert.equal(openedSecond.settings.defaultGroupId, secondGroupId)
  assert.deepEqual(openedSecond.items.map((item) => item.value), [`806素材 ${unique}`])

  const openedFirst = await service.call('load_app_data', { groupId: firstGroupId })
  assert.equal(openedFirst.activeGroupId, firstGroupId)
  assert.deepEqual(openedFirst.items.map((item) => item.value), [`中转素材 ${unique}`])

  const generatedSecond = await service.call('generate_random_selection', {
    groupId: secondGroupId,
    groupIds: [],
    rule: { count: 1, allowRepeat: false, seed: `second-${unique}`, filters: { tags: [], itemTypes: [], groupIds: [] } },
    previous: { selectedItemIds: [], selectedUniqueKeys: [] },
  })
  assert.deepEqual(generatedSecond.values, [`806素材 ${unique}`])

  const generatedFirst = await service.call('generate_random_selection', {
    groupId: firstGroupId,
    groupIds: [],
    rule: { count: 1, allowRepeat: false, seed: `first-${unique}`, filters: { tags: [], itemTypes: [], groupIds: [] } },
    previous: { selectedItemIds: [], selectedUniqueKeys: [] },
  })
  assert.deepEqual(generatedFirst.values, [`中转素材 ${unique}`])

  const renamed = await service.call('rename_group', { id: secondGroupId, name: `820 ${unique}` }, { 'x-response-mode': 'invalidation' })
  assert.equal(renamed.data, undefined)
  const afterRename = await service.call('load_app_data', { groupId: secondGroupId })
  assert.equal(afterRename.groups.find((group) => group.id === secondGroupId)?.name, `820 ${unique}`)
  assert.equal(afterRename.groups.find((group) => group.id === firstGroupId)?.name, `中转 ${unique}`)

  const itemId = Number(afterRename.items[0].id)
  const deleted = await service.call('delete_item', { id: itemId }, { 'x-response-mode': 'invalidation' })
  assert.equal(deleted.data, undefined)
  const afterDelete = await service.call('load_app_data', { groupId: secondGroupId })
  assert.equal(afterDelete.items.length, 0)
  const firstStillIntact = await service.call('load_app_data', { groupId: firstGroupId })
  assert.deepEqual(firstStillIntact.items.map((item) => item.value), [`中转素材 ${unique}`])

  const savedHistory = await service.call('save_generation_history', {
    groupId: secondGroupId,
    sourceLabel: '用户旅程',
    resultName: `806结果 ${unique}`,
    resultSet: false,
    favorite: false,
    countRequested: 1,
    allowRepeat: false,
    outputFormat: 'lines',
    includeIndex: false,
    result: `806素材 ${unique}`,
    resultItemIds: [],
    resultMeta: null,
    ruleSnapshot: { count: 1, seed: `history-${unique}` },
  })
  assert.ok(Number(savedHistory.historyId) > 0)
  const historyPage = await service.call('load_history_page', {
    groupFilter: 'all',
    selectedGroupId: secondGroupId,
    offset: 0,
  })
  assert.ok(
    (historyPage.items ?? []).some((entry) => `${entry.result ?? entry.resultName ?? ''}`.includes('806')),
    `历史分页未包含刚保存的记录：${JSON.stringify(historyPage)}`,
  )

  const complexGroup = await service.call('create_group', { name: `复杂 ${unique}` })
  const complexGroupId = Number(complexGroup.data.activeGroupId)
  const complexItems = await service.call('add_complex_items', {
    groupId: complexGroupId,
    entries: [{ title: `复杂 ${unique}`, text: `复杂素材 ${unique}`, images: [] }],
    autoDeduplicate: true,
    requestId: `journey-complex-${unique}`,
  })
  assert.ok(Array.isArray(complexItems.insertedIds) && complexItems.insertedIds.length === 1)
  assert.deepEqual(complexItems.insertedValues, [`复杂素材 ${unique}`])

  const importGroup = await service.call('create_group', { name: `导入目标 ${unique}` })
  const importGroupId = Number(importGroup.data.activeGroupId)
  const importSession = await service.call('create_import_session', {
    sessionKey: `journey-import-${unique}`,
    targetGroupId: importGroupId,
    sourceType: 'document',
    sourceFileName: `journey-${unique}.md`,
    sourceFileSize: 12,
    totalCount: 1,
  })
  const importSessionId = Number(importSession.id)
  assert.equal(importSession.status, 'pending')
  await service.call('delete_group', { id: importGroupId })
  const importSessions = await service.call('list_import_sessions', { includeItems: false, limit: 30 })
  const listedSessions = Array.isArray(importSessions) ? importSessions : []
  const cancelledSession = listedSessions.find((session) => Number(session.id) === importSessionId)
  assert.equal(cancelledSession?.status, 'cancelled', `删库后导入任务应取消：${JSON.stringify(importSessions)}`)
})

test('cold start keeps quote catalog and timer usable instead of painting empty or dead services', async (t) => {
  const service = await startService()
  t.after(() => stopService(service))
  const unique = `${Date.now()}-${randomBytes(3).toString('hex')}`

  const material = await service.call('create_group', { name: `素材 ${unique}` })
  const materialGroupId = Number(material.data.activeGroupId)
  await service.call('add_items', {
    groupId: materialGroupId,
    rawText: `可用素材 ${unique}`,
    autoDeduplicate: true,
    requestId: `journey-material-${unique}`,
  })

  const createdQuotes = await service.call('create_quote_group', { name: `语录 ${unique}` })
  const quoteGroupId = Number(createdQuotes.data.quoteGroups.at(-1)?.id)
  assert.ok(quoteGroupId > 0)
  await service.call('add_quotes', {
    groupId: quoteGroupId,
    rawText: `第一条语录 ${unique}\n第二条语录 ${unique}`,
    autoDeduplicate: true,
    requestId: `journey-quotes-${unique}`,
  })

  const deferred = await service.call('load_app_data', { groupId: materialGroupId, deferResources: true })
  assert.deepEqual(deferred.deferredResources, ['history', 'memory', 'quotes', 'tags'])
  assert.equal(deferred.quoteItems.length, 0)
  assert.ok(deferred.quoteGroups.some((group) => group.id === quoteGroupId && group.itemCount >= 2))
  assert.equal(deferred.quoteItemsTruncated, true)
  assert.ok(deferred.quoteItemsTotal >= 2)

  const pick = await service.call('pick_quote_spotlight', {
    groupId: quoteGroupId,
    mode: 'daily',
    dayKey: '2026-08-28',
    recentIds: [],
    fixedQuoteId: null,
  })
  assert.ok(Number(pick.id) > 0)
  assert.match(`${pick.value}`, new RegExp(unique))

  const patched = await service.call('load_app_resources', {
    resources: ['quotes'],
    groupId: materialGroupId,
    includeCatalog: true,
    includeMaterialPage: false,
  })
  assert.ok(patched.resources.quotes.quoteGroups.some((group) => group.id === quoteGroupId))
  assert.ok(patched.resources.quotes.quoteItems.length >= 2)

  const timerBefore = await service.call('load_timer_state')
  assert.equal(timerBefore.activeSession, null)
  const started = await service.call('start_timer', {
    clientSessionId: `timer-session:${unique}`,
    completionPolicy: 'manual',
    contextLabel: `素材 ${unique}`,
    contextModule: 'materials',
    mode: 'countup',
    name: `整理 ${unique}`,
    requestId: `timer-start:${unique}`,
    startedAtMs: Date.now(),
    targetDurationMs: 25 * 60_000,
  })
  assert.equal(started.activeSession.status, 'running')
  assert.equal(started.activeSession.name, `整理 ${unique}`)
  const paused = await service.call('pause_timer', {
    id: started.activeSession.id,
    expectedRevision: started.activeSession.revision,
    requestId: `timer-pause:${unique}`,
  })
  assert.equal(paused.activeSession.status, 'paused')
  const resumed = await service.call('resume_timer', {
    id: paused.activeSession.id,
    expectedRevision: paused.activeSession.revision,
    requestId: `timer-resume:${unique}`,
  })
  assert.equal(resumed.activeSession.status, 'running')
  const finished = await service.call('finish_timer', {
    id: resumed.activeSession.id,
    expectedRevision: resumed.activeSession.revision,
    name: resumed.activeSession.name,
    note: '旅程验收',
    requestId: `timer-finish:${unique}`,
  })
  assert.equal(finished.activeSession, null)
  const records = await service.call('list_timer_records', { limit: 20, status: 'completed' })
  assert.ok((records.items ?? []).some((item) => item.name === `整理 ${unique}`))

  const afterReload = await service.call('load_app_data', { groupId: materialGroupId, deferResources: true })
  assert.ok(afterReload.quoteGroups.some((group) => group.id === quoteGroupId && group.itemCount >= 2))
  assert.equal(afterReload.quoteItems.length, 0)
})


test('binary import batch persists completed items and can retry after an invalid image', async (t) => {
  const service = await startService()
  t.after(() => stopService(service))
  const group = await service.call('create_group', { name: `batch-${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const session = await service.call('create_import_session', { sessionKey: `batch-import-${Date.now()}`, targetGroupId: groupId, totalCount: 3, sourceType: 'document', sourceFileName: 'batch.png', sourceFileSize: 48 })
  await service.call('upsert_import_items', { sessionId: session.id, items: [1, 2, 3].map((id) => ({ clientItemId: `item-${id}`, targetGroupId: groupId, status: 'compressed', itemType: 'image', sortOrder: id })) })
  const png = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  const invalid = Buffer.alloc(png.length)
  const items = [1, 2, 3].map((id) => ({ clientItemId: `item-${id}`, assetIndex: 0, fileName: `${id}.png`, mimeType: 'image/png', fileSize: png.length, thumbnailSize: 0 }))
  const send = async (images) => {
    const response = await fetch(`${service.baseUrl}/api/stage_import_item_assets_binary`, {
      method: 'POST', headers: { ...service.tokenHeaders, 'content-type': 'application/octet-stream', 'x-response-mode': 'invalidation', 'x-import-batch': encodeURIComponent(JSON.stringify({ sessionId: session.id, items })) },
      body: Buffer.concat(images),
    })
    const result = await response.json()
    assert.equal(response.status, 200, JSON.stringify(result))
    return result
  }
  const truncated = await fetch(`${service.baseUrl}/api/stage_import_item_assets_binary`, {
    method: 'POST', headers: { ...service.tokenHeaders, 'content-type': 'application/octet-stream', 'x-import-batch': encodeURIComponent(JSON.stringify({ sessionId: session.id, items })) },
    body: Buffer.concat([png, png]),
  })
  assert.equal(truncated.status, 400)
  const first = await send([png, invalid, png])
  assert.deepEqual(first.results.map((entry) => entry.ok), [true, false])
  assert.match(first.results[1].error, /格式/)
  const retried = await send([png, png, png])
  assert.deepEqual(retried.results.map((entry) => entry.ok), [true, true, true])
  const final = await service.call('get_import_item_asset', { sessionId: session.id, clientItemId: 'item-3' })
  assert.equal(final.assets.length, 1)
  assert.equal(final.assets[0].dataUrl, `data:image/png;base64,${png.toString('base64')}`)
})

test('binary import batch retains per-item quota behavior when the whole batch is too large', async (t) => {
  const service = await startService({ IMPORT_LIBRARY_QUOTA_BYTES: '32', IMPORT_DISK_WATERMARK_BYTES: '0' })
  t.after(() => stopService(service))
  const group = await service.call('create_group', { name: `batch-quota-${Date.now()}` })
  const groupId = Number(group.data.activeGroupId)
  const session = await service.call('create_import_session', { sessionKey: `batch-quota-${Date.now()}`, targetGroupId: groupId, totalCount: 3, sourceType: 'document', sourceFileName: 'batch.png', sourceFileSize: 48 })
  await service.call('upsert_import_items', { sessionId: session.id, items: [1, 2, 3].map((id) => ({ clientItemId: `item-${id}`, targetGroupId: groupId, status: 'compressed', itemType: 'image', sortOrder: id })) })
  const png = Buffer.from('89504e470d0a1a0a0000000000000000', 'hex')
  const items = [1, 2, 3].map((id) => ({ clientItemId: `item-${id}`, assetIndex: 0, fileName: `${id}.png`, mimeType: 'image/png', fileSize: png.length, thumbnailSize: 0 }))
  const response = await fetch(`${service.baseUrl}/api/stage_import_item_assets_binary`, {
    method: 'POST', headers: { ...service.tokenHeaders, 'content-type': 'application/octet-stream', 'x-import-batch': encodeURIComponent(JSON.stringify({ sessionId: session.id, items })) },
    body: Buffer.concat([png, png, png]),
  })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.deepEqual(result.results.map((entry) => entry.ok), [true, true, false])
  assert.match(result.results[2].error, /配额不足/)
  const staged = await service.call('get_import_item_asset', { sessionId: session.id, clientItemId: 'item-2' })
  assert.equal(staged.assets.length, 1)
})