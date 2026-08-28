import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(import.meta.dirname, '..')
const bundlePath = path.join(projectRoot, 'src-tauri', 'resources', 'local-service.mjs')
const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-desktop-'))
const port = await availablePort()
const baseUrl = `http://127.0.0.1:${port}`
const accessPassword = randomBytes(32).toString('hex')
let accessToken = ''
let output = ''
const child = spawn(process.execPath, [bundlePath], {
  cwd: projectRoot,
  env: {
    ...process.env,
    LOCAL_DESKTOP: '1',
    DESKTOP_ACCESS_PASSWORD: accessPassword,
    MOBILE_HOST: '127.0.0.1',
    MOBILE_PORT: String(port),
    APP_DATA_DIR: path.join(directory, 'server-data'),
    BACKUP_DIR: path.join(directory, 'backups'),
    ACCESS_CONTROL_ALLOW_ORIGIN: 'tauri://localhost',
    // 桌面契约测试保持离线；模型链路由 hybrid-search.test.mjs 独立覆盖。
    SEARCH_EMBEDDING_PROVIDER: 'disabled',
    SEARCH_RERANK_PROVIDER: 'disabled',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout.on('data', (chunk) => { output += chunk })
child.stderr.on('data', (chunk) => { output += chunk })

try {
  await waitForHealth()
  await expectUnauthorized('load_app_data')
  const login = await post('verify_access', { password: accessPassword })
  accessToken = login.token
  const access = await post('access_status')
  assert.deepEqual(access, { ...access, required: true, authenticated: true, readOnly: false, writable: true })

  const initial = await post('load_app_data')
  assert.equal(initial.dbConfig.driver, 'sqlite')
  // 产品默认不把历史自动加入记忆；本闭环显式启用后再验证计划创建。
  await post('save_app_settings', {
    settings: { ...initial.settings, memoryAutoAddHistory: true },
  })
  const group = await post('create_group', { name: '桌面 SQLite 闭环' })
  const groupId = Number(group.data.activeGroupId)
  assert.ok(groupId > 0)

  const createdCategory = await post('create_material_category', { name: '桌面分类闭环' })
  const categoryId = Number(createdCategory.data.categories.find((category) => category.name === '桌面分类闭环')?.id)
  assert.ok(categoryId > 0)
  const categorizedGroup = await post('create_group', { name: '桌面已分类素材库', categoryId })
  assert.equal(categorizedGroup.data.groups.find((item) => item.name === '桌面已分类素材库')?.categoryId, categoryId)
  const renamedCategory = await post('rename_material_category', { id: categoryId, name: '桌面分类已重命名' })
  assert.equal(renamedCategory.data.categories.find((category) => category.id === categoryId)?.name, '桌面分类已重命名')
  const assignedGroups = await post('assign_groups_to_category', { groupIds: [groupId], categoryId })
  assert.equal(assignedGroups.data.groups.find((item) => item.id === groupId)?.categoryId, categoryId)

  const added = await post('add_items', {
    groupId,
    rawText: '桌面端全域搜索素材 #sidecar',
    autoDeduplicate: true,
    requestId: `desktop-material-${groupId}`,
  })
  const itemId = Number(added.data.items.find((item) => item.groupId === groupId)?.id)
  assert.ok(itemId > 0)

  const search = await post('global_search', { query: '全域搜索素材', limit: 8 })
  assert.ok(
    search.groups.some((entry) => entry.items.some((item) => Number(item.targetId) === itemId)),
    `全域搜索未返回刚写入的素材：${JSON.stringify(search)}`,
  )

  const history = await post('save_generation_history', {
    groupId,
    sourceLabel: '桌面 SQLite 闭环',
    resultName: '桌面测试结果',
    resultSet: false,
    favorite: false,
    countRequested: 1,
    allowRepeat: false,
    outputFormat: 'lines',
    includeIndex: false,
    result: '桌面端全域搜索素材 #sidecar',
    resultItemIds: [itemId],
    resultMeta: null,
    ruleSnapshot: { count: 1, seed: 'desktop-sqlite' },
  })
  assert.ok(Number(history.historyId) > 0)
  const afterHistory = await post('load_app_data', { groupId })
  assert.ok(Number(afterHistory.memory.summary.totalPlans) > 0)

  const importSession = await post('create_import_session', {
    sessionKey: `desktop-import-${Date.now()}`,
    targetGroupId: groupId,
    status: 'pending',
    sourceType: 'document',
    sourceFileName: 'desktop.md',
    sourceFileSize: 168,
    totalCount: 2,
    estimatedBytes: 256,
    config: {},
    targetPolicy: {},
    checkpoint: {},
  })
  const importResult = await post('upsert_import_items', {
    sessionId: importSession.id,
    items: [
      {
        clientItemId: 'desktop-import-item-1',
        targetGroupId: groupId,
        status: 'draft',
        itemType: 'text',
        title: '导入闭环',
        text: '导入队列 SQLite 素材',
        textPreview: '导入队列 SQLite 素材',
        tags: ['sidecar'],
        sourceMeta: { imageCount: 0 },
        originalSize: 24,
        compressedSize: 24,
        sortOrder: 0,
      },
      {
        clientItemId: 'desktop-import-gallery-1',
        targetGroupId: groupId,
        status: 'compressed',
        itemType: 'image',
        title: '桌面导入多图闭环',
        text: '',
        textPreview: '',
        tags: ['sidecar', '多图素材'],
        sourceMeta: { imageCount: 2, sources: [{ pageNumber: 1 }, { pageNumber: 2 }] },
        originalSize: 144,
        compressedSize: 144,
        sortOrder: 1,
      },
    ],
  })
  assert.equal(importResult.savedCount, 2)
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlJ7ZkAAAAASUVORK5CYII='
  for (const assetIndex of [0, 1]) {
    await post('stage_import_item_asset', {
      sessionId: importSession.id,
      clientItemId: 'desktop-import-gallery-1',
      assetIndex,
      fileName: `desktop-page-${assetIndex + 1}.png`,
      mimeType: 'image/png',
      dataBase64: pngBase64,
    })
  }
  await post('enqueue_import_session', { sessionId: importSession.id, priority: 1 })
  const completedImport = await waitForImportCompletion(importSession.id)
  assert.equal(completedImport.status, 'completed')
  assert.equal(completedImport.savedCount, 2)
  assert.equal(completedImport.failedCount, 0)
  const importedData = await post('load_app_data', { groupId })
  assert.ok(
    importedData.items.some((item) => item.value === '导入队列 SQLite 素材'),
    `桌面导入队列未写入素材：${JSON.stringify(completedImport)}`,
  )
  const importedGallery = importedData.items.find((item) => item.title === '桌面导入多图闭环')
  assert.equal(importedGallery?.assetCount, 2)
  const importedGalleryDetail = await post('get_material_detail', { id: importedGallery.id })
  assert.equal(importedGalleryDetail.assets.length, 2)
  assert.deepEqual(importedGalleryDetail.assets.map((asset) => asset.sortOrder), [0, 1])
  const rolledBackImport = await post('rollback_import_session', { sessionId: importSession.id })
  assert.match(rolledBackImport.message, /撤回/)
  const rolledBackData = await post('load_app_data', { groupId })
  assert.equal(rolledBackData.items.some((item) => item.value === '导入队列 SQLite 素材'), false)
  assert.equal(rolledBackData.items.some((item) => item.title === '桌面导入多图闭环'), false)

  const quoted = await post('add_quotes', {
    groupId: initial.quoteGroups[0].id,
    rawText: '桌面 SQLite 语录 #sidecar',
    autoDeduplicate: true,
    materialGroupId: groupId,
    requestId: `desktop-quote-${groupId}`,
  })
  assert.ok(quoted.data.quoteItems.some((item) => item.value.includes('桌面 SQLite 语录')))

  const analytics = await post('load_analytics_report', { days: 30 })
  assert.ok(analytics && typeof analytics === 'object')
  const backup = await post('create_backup')
  assert.ok(Array.isArray(backup.groups) && backup.groups.length >= 2)
  assert.ok(backup.categories.some((category) => category.name === '桌面分类已重命名'))
  const deletedCategory = await post('delete_material_category', { id: categoryId })
  assert.equal(deletedCategory.data.categories.some((category) => category.id === categoryId), false)
  assert.equal(deletedCategory.data.groups.find((item) => item.id === groupId)?.categoryId, null)
  const restoredBackup = await post('restore_backup', { backup })
  const restoredCategory = restoredBackup.data.categories.find((category) => category.name === '桌面分类已重命名')
  assert.ok(Number(restoredCategory?.id) > 0)
  assert.equal(
    restoredBackup.data.groups.find((item) => item.name === '桌面 SQLite 闭环')?.categoryId,
    restoredCategory.id,
  )
  console.log(`桌面 SQLite 全领域契约通过：${baseUrl}`)
} finally {
  child.kill('SIGTERM')
  await new Promise((resolve) => child.once('exit', resolve))
  await rm(directory, { recursive: true, force: true })
}

async function post(command, data = {}) {
  const response = await fetch(`${baseUrl}/api/${command}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'tauri://localhost',
      ...(accessToken ? { 'x-access-token': accessToken } : {}),
    },
    body: JSON.stringify(data),
  })
  const body = await response.json().catch(() => null)
  assert.equal(response.ok, true, `${command} 失败：${JSON.stringify(body)}\n${output}`)
  return body
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`桌面 sidecar 提前退出：\n${output}`)
    try {
      const response = await fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch {
      // 等待 sidecar 完成首次 schema 初始化。
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`桌面 sidecar 启动超时：\n${output}`)
}

async function waitForImportCompletion(sessionId) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const session = await post('load_import_session_detail', { sessionId })
    if (session.status === 'completed') return session
    if (session.status === 'failed') throw new Error(`桌面导入任务失败：${session.errorMessage}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('桌面导入任务等待超时')
}

async function expectUnauthorized(command) {
  const response = await fetch(`${baseUrl}/api/${command}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'tauri://localhost' },
    body: '{}',
  })
  assert.equal(response.status, 401, `${command} 在没有桌面会话密钥时应被拒绝`)
}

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
