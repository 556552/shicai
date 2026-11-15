import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('expired mobile access restores document scrolling and can reopen the workspace', async ({ context, page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await mockFeedbackApp(context)
  await context.route('**/api/verify_access', (route) => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ token: 'mobile-shell-lifecycle-fixture' }),
  }))
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.mobile-nav')).toBeVisible()

  // 必须先进入业务壳再失效，冷启动登录没有常驻的移动壳样式，无法复现根节点锁滚动。
  await page.evaluate(() => window.dispatchEvent(new Event('random-token-studio:access-rejected')))
  await expect(page.getByText('登录状态已失效，请重新验证')).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await expect(page.locator('.access-gate-footer > p')).toBeInViewport({ ratio: 1 })

  await page.getByLabel('配对码或访问密码', { exact: true }).fill('fixture-password')
  const submit = page.getByRole('button', { name: '进入工作台', exact: true })
  await expect(submit).toBeInViewport({ ratio: 1 })
  await submit.click()
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.mobile-nav')).toBeInViewport({ ratio: 1 })
  await expect.poll(() => page.locator('.app-shell').evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return Math.abs(rect.top) <= 1 && Math.abs(rect.bottom - innerHeight) <= 1
  })).toBe(true)
})

test('large phones keep mobile navigation and hide compliance in landscape', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.setViewportSize({ width: 932, height: 430 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })
  // 环境不一定配置备案号；只补通用 footer 验证真实样式，不依赖生产构建配置。
  await page.locator('.app-shell').evaluate((shell) => {
    const footer = document.createElement('footer')
    footer.className = 'site-compliance-footer'
    footer.dataset.testid = 'mobile-compliance-fixture'
    footer.textContent = '备案信息'
    shell.append(footer)
  })
  for (const viewport of [{ width: 932, height: 430 }, { width: 956, height: 440 }]) {
    await page.setViewportSize(viewport)
    await expect(page.locator('.mobile-nav')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.group-panel')).toBeHidden()
    await expect(page.getByTestId('mobile-compliance-fixture')).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})