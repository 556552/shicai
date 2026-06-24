import { expect, test } from '@playwright/test'

test('browser service exposes health check and locked access page', async ({ page, request }) => {
  const health = await request.get('/api/health')
  expect(health.ok()).toBe(true)
  const healthBody = await health.json()
  expect(healthBody).toMatchObject({ service: 'random-token-studio' })
  expect(typeof healthBody.ok).toBe('boolean')
  expect(healthBody.database).toBeTruthy()
  expect(healthBody.disk).toBeTruthy()
  expect(health.headers()['x-content-type-options']).toBe('nosniff')

  await page.goto('/')
  await expect(page).toHaveTitle('蓍蔡')
  await expect(page.getByLabel('蓍蔡题诗')).toContainText('穷蓍蔡以像告')
  await expect(page.getByPlaceholder('访问密码')).toBeVisible()
  await expect(page.getByRole('button', { name: /进入/ })).toBeVisible()
})
