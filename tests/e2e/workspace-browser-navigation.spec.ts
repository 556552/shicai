import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

async function navigate(page: Page, module: 'materials' | 'memory', mobile: boolean) {
  if (mobile) await page.locator('.mobile-nav').getByRole('button', { name: module === 'materials' ? '素材' : '学习', exact: true }).click()
  else await page.locator(`.module-nav-${module}`).click()
  await expect(page.locator('[data-active-workspace]')).toHaveAttribute('data-active-workspace', module)
  await expect.poll(() => new URL(page.url()).searchParams.get('workspace')).toBe(module)
}

test('workspace back, forward and reload preserve destinations, URL context and settings', async ({ page, isMobile }) => {
  // API 全部由夹具承接；导航验收不触碰运行中的用户数据。
  const fixture = await openCategories(page)
  await page.route('**/api/load_learning_overview', (route) => route.fulfill({ json: { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] } } }))
  await page.goto('/?source=notification&workspace=materials#app-main-content', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.material-category-outline')).toBeVisible()
  await page.evaluate(() => history.replaceState({ host: 'preserved' }, '', location.href))
  const initialLength = await page.evaluate(() => history.length)
  await navigate(page, 'memory', isMobile)
  await navigate(page, 'materials', isMobile)
  expect(await page.evaluate(() => history.length)).toBe(initialLength + 2)
  // 重按当前页不产生重复历史，所有入口都由实际工作区状态驱动 URL。
  await navigate(page, 'materials', isMobile)
  expect(await page.evaluate(() => history.length)).toBe(initialLength + 2)
  const settingsWrites = fixture.settingsWrites.length
  await page.goBack()
  await expect(page.locator('[data-active-workspace]')).toHaveAttribute('data-active-workspace', 'memory')
  if (isMobile) await expect(page.locator('.mobile-nav [data-mobile-tab-value="memory"]')).toHaveAttribute('aria-current', 'page')
  await page.goForward()
  await expect(page.locator('[data-active-workspace]')).toHaveAttribute('data-active-workspace', 'materials')
  await page.goBack()
  await expect(page.locator('[data-active-workspace]')).toHaveAttribute('data-active-workspace', 'memory')
  expect(fixture.settingsWrites).toHaveLength(settingsWrites)
  expect(await page.evaluate(() => history.length)).toBe(initialLength + 2)
  expect(await page.evaluate(() => history.state)).toEqual({ host: 'preserved' })
  expect(new URL(page.url()).searchParams.get('source')).toBe('notification')
  expect(new URL(page.url()).hash).toBe('#app-main-content')
  // 夹具每次载入都把 localStorage 重置为 materials，验证地址目的地优先且刷新可恢复。
  await page.reload()
  await expect(page.locator('[data-active-workspace]')).toHaveAttribute('data-active-workspace', 'memory')
})

test('first visit keeps the default workspace and replaces only the initial history entry', async ({ page }) => {
  await openCategories(page)
  await expect(page.locator('[data-active-workspace]')).toHaveAttribute('data-active-workspace', 'materials')
  await expect.poll(() => new URL(page.url()).searchParams.get('workspace')).toBe('materials')
  // 初始 about:blank → 应用只占一个访问记录；初始化不得增加一次额外返回。
  expect(await page.evaluate(() => history.length)).toBe(2)
})