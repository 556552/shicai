import { expect, test } from '@playwright/test'

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
test('browser service exposes health check and locked access page', async ({ page, request }) => {
  const health = await request.get('/api/health')
  expect(health.ok()).toBe(true)
  const healthBody = await health.json()
  expect(healthBody).toMatchObject({ service: 'random-token-studio' })
  expect(typeof healthBody.ok).toBe('boolean')
  expect(healthBody.checks?.database).toBeTruthy()
  expect(healthBody.checks?.disk).toBeTruthy()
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

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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

// 中文注释：是什么：test 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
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
