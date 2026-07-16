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
