import { expect, test } from '@playwright/test'

test('browser service exposes health check and locked access page', async ({ page, request }) => {
  const health = await request.get('/api/health')
  expect(health.ok()).toBe(true)
  const healthBody = await health.json()
  expect(healthBody).toMatchObject({ service: 'random-token-studio' })
  expect(healthBody.ok).toBe(true)
  expect(healthBody.checks?.database).toBeTruthy()
  expect(healthBody.checks?.disk).toBeTruthy()
  expect(healthBody.checks?.backup).toBeTruthy()
  expect(healthBody.checks?.remoteBackup).toBeTruthy()
  expect(typeof healthBody.alertCount).toBe('number')
  expect(health.headers()['x-content-type-options']).toBe('nosniff')

  await page.goto('/')
  await expect(page).toHaveTitle('蓍蔡')
  await expect(page.getByLabel('蓍蔡题诗')).toContainText('穷蓍蔡以像告')
  await expect(page.getByPlaceholder('访问密码')).toBeVisible()
  await expect(page.getByRole('button', { name: /进入/ })).toBeVisible()

  const crossOrigin = await request.get('/api/health', {
    headers: { origin: 'https://example.invalid' },
  })
  expect(crossOrigin.status()).toBe(403)
})

test('password login survives a page reload through the HttpOnly session cookie', async ({ page }) => {
  await page.goto('/?workspace=exam', { waitUntil: 'domcontentloaded' })
  const password = page.getByLabel('配对码或访问密码')
  await password.fill('e2e-test')
  await page.getByRole('button', { name: '进入工作台', exact: true }).click()
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(password).toHaveCount(0)
})

test('browser service protects ops status with access token', async ({ request }) => {
  const unauthorized = await request.get('/api/ops_status')
  expect(unauthorized.status()).toBe(401)

  const denied = await request.post('/api/verify_access', {
    data: { password: 'wrong-password' },
  })
  expect(denied.status()).toBe(401)

  const verified = await request.post('/api/verify_access', {
    data: { password: 'e2e-test' },
  })
  expect(verified.ok()).toBe(true)
  const { token } = await verified.json()

  const ops = await request.get('/api/ops_status', {
    headers: { 'x-access-token': token },
  })
  expect(ops.ok()).toBe(true)
  const body = await ops.json()
  expect(body).toMatchObject({ service: 'random-token-studio' })
  expect(Array.isArray(body.alerts)).toBe(true)
  expect(Array.isArray(body.backupFiles)).toBe(true)
  expect(Array.isArray(body.restoreDrills)).toBe(true)
  expect(Array.isArray(body.alertHistory)).toBe(true)
  expect(body.imageStorage).toMatchObject({ ok: expect.any(Boolean) })
  expect(body.importQueue).toMatchObject({
    queued: expect.any(Number),
    running: expect.any(Number),
    failed: expect.any(Number),
    stale: expect.any(Number),
  })
})

test('browser service loads the complete application contract from local SQLite', async ({ request }) => {
  const verified = await request.post('/api/verify_access', {
    data: { password: 'e2e-test' },
  })
  expect(verified.ok()).toBe(true)
  const { token } = await verified.json()

  const response = await request.post('/api/load_app_data', {
    headers: { 'x-access-token': token },
    data: {},
  })
  expect(response.ok()).toBe(true)
  const data = await response.json()
  expect(data.dbConfig).toMatchObject({ driver: 'sqlite' })
  expect(data.status).toMatchObject({ ok: true })
  expect(Array.isArray(data.groups)).toBe(true)
  expect(Array.isArray(data.history)).toBe(true)
})

test('local SQLite supports the core create, write and generate flow', async ({ request }) => {
  const verified = await request.post('/api/verify_access', { data: { password: 'e2e-test' } })
  const { token } = await verified.json()
  const headers = { 'x-access-token': token }
  const name = `SQLite 核心闭环 ${Date.now()}`

  const created = await request.post('/api/create_group', { headers, data: { name } })
  expect(created.ok()).toBe(true)
  const createdBody = await created.json()
  const groupId = Number(createdBody.data.activeGroupId)
  expect(groupId).toBeGreaterThan(0)

  const added = await request.post('/api/add_items', {
    headers,
    data: { groupId, rawText: 'SQLite 本地素材', autoDeduplicate: true, requestId: `sqlite-e2e-${groupId}` },
  })
  expect(added.ok(), await added.text()).toBe(true)

  const generated = await request.post('/api/generate_random_selection', {
    headers,
    data: {
      groupId,
      groupIds: [],
      rule: { count: 1, allowRepeat: false, seed: 'sqlite-e2e', filters: { tags: [], itemTypes: [], groupIds: [] } },
      previous: { selectedItemIds: [], selectedUniqueKeys: [] },
    },
  })
  expect(generated.ok()).toBe(true)
  await expect(generated.json()).resolves.toMatchObject({ values: ['SQLite 本地素材'] })
})

test('generation scopes resolve whole categories and persist in settings and presets', async ({ request }) => {
  const verified = await request.post('/api/verify_access', { data: { password: 'e2e-test' } })
  const { token } = await verified.json()
  const headers = { 'x-access-token': token }
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const call = async (command: string, data: Record<string, unknown>) => {
    const response = await request.post(`/api/${command}`, { headers, data })
    expect(response.ok(), `${command}: ${await response.text()}`).toBe(true)
    return response.json()
  }

  const categoryResult = await call('create_material_category', { name: `生成大类 ${unique}` })
  expect(categoryResult.data.status.ok, categoryResult.data.status.message).toBe(true)
  const createdCategory = categoryResult.data.categories.at(-1)
  expect(createdCategory?.name).toBe(`生成大类 ${unique}`)
  const categoryId = Number(createdCategory?.id)
  expect(categoryId).toBeGreaterThan(0)
  const first = await call('create_group', { name: `生成范围甲 ${unique}`, categoryId })
  const firstGroupId = Number(first.data.activeGroupId)
  const second = await call('create_group', { name: `生成范围乙 ${unique}`, categoryId })
  const secondGroupId = Number(second.data.activeGroupId)
  await call('add_items', {
    groupId: firstGroupId,
    rawText: `大类素材甲 ${unique}`,
    autoDeduplicate: true,
    requestId: `category-first-${unique}`,
  })
  await call('add_items', {
    groupId: secondGroupId,
    rawText: `大类素材乙 ${unique}`,
    autoDeduplicate: true,
    requestId: `category-second-${unique}`,
  })

  const sourceScope = { kind: 'category', categoryId }
  const generated = await call('generate_random_selection', {
    groupId: null,
    groupIds: [],
    source: sourceScope,
    rule: { count: 2, allowRepeat: false, seed: `category-${unique}`, filters: { tags: [], itemTypes: [], groupIds: [] } },
    previous: { selectedItemIds: [], selectedUniqueKeys: [] },
  })
  expect(new Set(generated.values)).toEqual(new Set([`大类素材甲 ${unique}`, `大类素材乙 ${unique}`]))

  const beforeSettings = await call('load_app_data', { groupId: secondGroupId })
  await call('save_app_settings', { settings: { ...beforeSettings.settings, generationSourceScope: sourceScope } })
  await call('save_preset', {
    name: `整类生成 ${unique}`,
    countRequested: 2,
    allowRepeat: false,
    outputFormat: 'lines',
    outputTemplate: '',
    includeIndex: false,
    groupId: secondGroupId,
    sourceScope,
  })
  const restored = await call('load_app_data', { groupId: secondGroupId })
  expect(restored.settings.generationSourceScope).toEqual(sourceScope)
  expect(restored.presets.find((preset: { name: string }) => preset.name === `整类生成 ${unique}`)?.sourceScope).toEqual(sourceScope)
})

test('quote spotlight supports paged libraries, stable picks and synced preferences', async ({ request }) => {
  const verified = await request.post('/api/verify_access', { data: { password: 'e2e-test' } })
  const { token } = await verified.json()
  const headers = { 'x-access-token': token }
  const call = async (command: string, data: Record<string, unknown>) => {
    const response = await request.post(`/api/${command}`, { headers, data })
    expect(response.ok(), `${command}: ${await response.text()}`).toBe(true)
    return response.json()
  }

  const created = await call('create_quote_group', { name: `分页语录 ${Date.now()}` })
  const groupId = Number(created.data.quoteGroups.at(-1)?.id)
  expect(groupId).toBeGreaterThan(0)
  await call('add_quotes', {
    groupId,
    rawText: '第一条 #分页\n第二条 #分页\n第三条 #其他',
    autoDeduplicate: true,
    requestId: `quote-e2e-${groupId}`,
  })

  const page = await call('load_quote_page', {
    groupId,
    searchTerm: '第二条',
    statusFilter: 'all',
    tagFilter: '',
    sortMode: 'updated_desc',
    limit: 1,
    offset: 0,
  })
  expect(page).toMatchObject({ total: 1, groupTotal: 3, enabledCount: 3, hasMore: false })
  expect(page.items[0].value).toContain('第二条')
  expect(page.tags).toEqual(expect.arrayContaining(['分页', '其他']))
  const exported = await call('export_quote_group', { groupId })
  expect(exported).toMatchObject({ total: 3 })
  expect(exported.content.split('\n')).toHaveLength(3)

  const pickPayload = { groupId, mode: 'daily', dayKey: '2026-07-18', recentIds: [], fixedQuoteId: null }
  const firstPick = await call('pick_quote_spotlight', pickPayload)
  const secondPick = await call('pick_quote_spotlight', pickPayload)
  expect(secondPick.id).toBe(firstPick.id)
  const click = await call('record_quote_click', { id: firstPick.id })
  expect(click).toMatchObject({ id: firstPick.id, clickCount: 1 })

  const updatedAt = '2026-07-18T09:30:00.000Z'
  await call('save_quote_spotlight_preference', {
    preference: { mode: 'fixed', visibility: 'compact', selectedGroupId: groupId, fixedQuoteId: firstPick.id, updatedAt },
  })
  const appDataResponse = await request.post('/api/load_app_data', { headers, data: {} })
  const appData = await appDataResponse.json()
  expect(appData.settings).toMatchObject({
    quoteSpotlightMode: 'fixed',
    quoteSpotlightVisibility: 'compact',
    quoteSpotlightGroupId: groupId,
    quoteSpotlightFixedQuoteId: firstPick.id,
    quoteSpotlightUpdatedAt: updatedAt,
  })
})

test('document import queue persists text and ordered multi-image material end to end', async ({ request }) => {
  const verified = await request.post('/api/verify_access', { data: { password: 'e2e-test' } })
  const { token } = await verified.json()
  const headers = { 'x-access-token': token }
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const call = async (command: string, data: Record<string, unknown>) => {
    const response = await request.post(`/api/${command}`, { headers, data })
    expect(response.ok(), `${command}: ${await response.text()}`).toBe(true)
    return response.json()
  }

  const created = await call('create_group', { name: `导入闭环 ${unique}` })
  const groupId = Number(created.data.activeGroupId)
  const sessionKey = `e2e-import-${unique}`
  const session = await call('create_import_session', {
    sessionKey,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document-media',
    sourceFileName: 'import-e2e.pdf',
    sourceFileSize: 136,
    totalCount: 2,
    estimatedBytes: 256,
    config: { source: 'browser-service-e2e' },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  const repeatedSession = await call('create_import_session', {
    sessionKey,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document-media',
    sourceFileName: 'import-e2e.pdf',
    sourceFileSize: 136,
    totalCount: 2,
    estimatedBytes: 256,
    config: { source: 'browser-service-e2e' },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  expect(repeatedSession.id).toBe(session.id)

  await call('upsert_import_items', {
    sessionId: session.id,
    items: [
      {
        clientItemId: 'text-1',
        targetGroupId: groupId,
        status: 'draft',
        itemType: 'text',
        title: '导入文本闭环',
        text: `导入文本 ${unique}`,
        textPreview: `导入文本 ${unique}`,
        tags: ['e2e'],
        sourceMeta: { fileName: 'import-e2e.pdf', imageCount: 0 },
        originalSize: 20,
        compressedSize: 20,
        sortOrder: 0,
      },
      {
        clientItemId: 'gallery-1',
        targetGroupId: groupId,
        status: 'compressed',
        itemType: 'image',
        title: '导入多图闭环',
        text: '',
        textPreview: '',
        tags: ['e2e', '多图素材'],
        sourceMeta: {
          fileName: 'import-e2e.pdf',
          imageCount: 2,
          sources: [{ pageNumber: 1, imageIndex: 0 }, { pageNumber: 2, imageIndex: 1 }],
        },
        originalSize: 136,
        compressedSize: 136,
        sortOrder: 1,
      },
    ],
  })
  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlJ7ZkAAAAASUVORK5CYII='
  for (const assetIndex of [0, 1]) {
    await call('stage_import_item_asset', {
      sessionId: session.id,
      clientItemId: 'gallery-1',
      assetIndex,
      fileName: `page-${assetIndex + 1}.png`,
      mimeType: 'image/png',
      dataBase64: pngBase64,
    })
  }
  await call('enqueue_import_session', { sessionId: session.id, priority: 10 })

  let detail: {
    status: string
    savedCount: number
    failedCount: number
    errorMessage: string
    items: Array<{ status: string }>
  } | null = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    detail = await call('load_import_session_detail', { sessionId: session.id })
    if (detail.status === 'completed') break
    if (detail.status === 'failed') throw new Error(`导入任务失败：${detail.errorMessage}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  expect(detail).toMatchObject({ status: 'completed', savedCount: 2, failedCount: 0 })
  expect(detail?.items.map((item: { status: string }) => item.status)).toEqual(['saved', 'saved'])

  const appData = await call('load_app_data', { groupId })
  expect(appData.items.some((item: { value: string }) => item.value === `导入文本 ${unique}`)).toBe(true)
  const gallery = appData.items.find((item: { title: string }) => item.title === '导入多图闭环')
  expect(gallery?.assetCount).toBe(2)
  const galleryDetail = await call('get_material_detail', { id: gallery.id })
  expect(galleryDetail.assets).toHaveLength(2)
  expect(galleryDetail.assets.map((asset: { sortOrder: number }) => asset.sortOrder)).toEqual([0, 1])

  await call('rollback_import_session', { sessionId: session.id })
  const rolledBack = await call('load_app_data', { groupId })
  expect(rolledBack.items.some((item: { value: string }) => item.value === `导入文本 ${unique}`)).toBe(false)
  expect(rolledBack.items.some((item: { title: string }) => item.title === '导入多图闭环')).toBe(false)
})

test('document import queue retries only the selected failed item', async ({ request }) => {
  const verified = await request.post('/api/verify_access', { data: { password: 'e2e-test' } })
  const { token } = await verified.json()
  const headers = { 'x-access-token': token }
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const call = async (command: string, data: Record<string, unknown>) => {
    const response = await request.post(`/api/${command}`, { headers, data })
    expect(response.ok(), `${command}: ${await response.text()}`).toBe(true)
    return response.json()
  }

  const created = await call('create_group', { name: `失败项重试 ${unique}` })
  const groupId = Number(created.data.activeGroupId)
  const session = await call('create_import_session', {
    sessionKey: `e2e-import-retry-${unique}`,
    targetGroupId: groupId,
    status: 'preparing',
    sourceType: 'document',
    sourceFileName: 'retry-e2e.md',
    sourceFileSize: 64,
    totalCount: 2,
    estimatedBytes: 64,
    config: { source: 'browser-service-retry-e2e' },
    targetPolicy: { mode: 'single', fallbackGroupId: groupId },
    checkpoint: {},
  })
  await call('upsert_import_items', {
    sessionId: session.id,
    items: [0, 1].map((index) => ({
      clientItemId: `failed-text-${index + 1}`,
      targetGroupId: groupId,
      status: 'failed',
      itemType: 'text',
      title: `失败文本 ${index + 1}`,
      text: `失败重试文本 ${index + 1} ${unique}`,
      textPreview: `失败重试文本 ${index + 1} ${unique}`,
      tags: ['e2e'],
      sourceMeta: { fileName: 'retry-e2e.md', imageCount: 0 },
      errorMessage: '模拟失败',
      originalSize: 32,
      compressedSize: 32,
      sortOrder: index,
    })),
  })
  await call('update_import_session', {
    sessionId: session.id,
    status: 'failed',
    preparedCount: 2,
    failedCount: 2,
    errorMessage: '模拟部分失败',
  })

  const beforeRetry = await call('load_import_session_detail', { sessionId: session.id })
  expect(beforeRetry.items.map((item: { status: string }) => item.status)).toEqual(['failed', 'failed'])
  await call('retry_import_item', { sessionId: session.id, itemId: beforeRetry.items[0].id })

  let detail: {
    status: string
    savedCount: number
    failedCount: number
    items: Array<{ status: string }>
  } | null = null
  for (let attempt = 0; attempt < 80; attempt += 1) {
    detail = await call('load_import_session_detail', { sessionId: session.id })
    if (detail.status === 'failed' && detail.savedCount === 1) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  expect(detail).toMatchObject({ status: 'failed', savedCount: 1, failedCount: 1 })
  expect(detail?.items.map((item: { status: string }) => item.status)).toEqual(['saved', 'failed'])

  const appData = await call('load_app_data', { groupId })
  expect(appData.items.some((item: { value: string }) => item.value === `失败重试文本 1 ${unique}`)).toBe(true)
  expect(appData.items.some((item: { value: string }) => item.value === `失败重试文本 2 ${unique}`)).toBe(false)
  await call('rollback_import_session', { sessionId: session.id })
})

test('browser service returns stable errors for malformed json', async ({ request }) => {
  const response = await request.post('/api/verify_access', {
    headers: {
      'content-type': 'application/json',
      'x-request-id': 'malformed-json-e2e',
    },
    data: Buffer.from('{"password":'),
  })

  expect(response.status()).toBe(400)
  expect(response.headers()['x-request-id']).toBe('malformed-json-e2e')
  await expect(response.json()).resolves.toEqual({
    error: '请求 JSON 格式不正确',
    requestId: 'malformed-json-e2e',
  })
})