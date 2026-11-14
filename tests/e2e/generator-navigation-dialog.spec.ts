import { expect, test, type Page } from '@playwright/test'
import { selectLibraryGenerationNavigationScope } from './generation-navigation-scope'
import { openCategories } from './material-category-fixture'

function generationNavigation(page: Page, mobile: boolean) {
  return page.locator(mobile ? '.mobile-nav [data-mobile-tab-value="generator"]' : '[data-workspace-module="generator"]')
}

async function openGenerationScope(page: Page, mobile: boolean) {
  const navigation = generationNavigation(page, mobile)
  await (mobile ? navigation.tap() : navigation.click())
}

const scopeDialog = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })
const inspectorChunk = (url: URL) => /\/(?:src\/modules\/generatorInspector\.tsx|assets\/generatorInspector-[^/]+\.js)$/.test(url.pathname)

test('the primary generation entry opens one scope dialog and reopens it on the active page', async ({ page, isMobile }) => {
  await openCategories(page)
  const navigation = generationNavigation(page, isMobile)
  const dialog = scopeDialog(page)
  await expect(navigation).not.toHaveAttribute('aria-current', 'page')
  await openGenerationScope(page, isMobile)
  await selectLibraryGenerationNavigationScope(page)
  await expect(dialog).toHaveCount(1)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(navigation).toHaveAttribute('aria-current', 'page')
  await expect(navigation).toBeFocused()

  // 在模态层屏蔽入口之前模拟连续激活，检查界面始终只有一个弹窗。
  await navigation.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  await selectLibraryGenerationNavigationScope(page)
  await expect(dialog).toHaveCount(1)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await openGenerationScope(page, isMobile)
  await selectLibraryGenerationNavigationScope(page)
  await expect(dialog).toHaveCount(1)
})

test('cold generation navigation preserves the current page and can cancel its pending download', async ({ page, isMobile }) => {
  let releaseChunk = () => {}
  const pending = new Promise<void>((resolve) => { releaseChunk = resolve })
  let waiting = false
  await page.route(inspectorChunk, async (route) => {
    waiting = true
    await pending
    await route.continue()
  })
  try {
    await openCategories(page)
    const navigation = generationNavigation(page, isMobile)
    const dialog = scopeDialog(page)
    await openGenerationScope(page, isMobile)
    const loading = page.getByRole('status').filter({ hasText: '正在打开生成' })
    await expect(loading).toBeVisible()
    await expect(navigation).not.toHaveAttribute('aria-current', 'page')
    await expect.poll(() => waiting).toBe(true)
    await expect(dialog).toHaveCount(0)
    await loading.getByRole('button', { name: '取消页面切换', exact: true }).click()
    await expect(loading).toHaveCount(0)
    await expect(navigation).not.toHaveAttribute('aria-current', 'page')

    const loaded = page.waitForResponse((response) => inspectorChunk(new URL(response.url())) && response.ok())
    releaseChunk()
    await loaded
    // 下载完成不能提交已取消的导航；当前素材页及其入口仍可继续使用。
    await expect(navigation).not.toHaveAttribute('aria-current', 'page')
    await expect(dialog).toHaveCount(0)
    await openGenerationScope(page, isMobile)
    await selectLibraryGenerationNavigationScope(page)
    await expect(dialog).toHaveCount(1)
  } finally {
    releaseChunk()
  }
})

test('a failed generation download retries locally without reloading the current page', async ({ page, isMobile }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', '使用 Vite 源码 URL 定向验证备用模块')
  let failures = 0
  let retries = 0
  let releaseFailure = () => {}
  const pendingFailure = new Promise<void>((resolve) => { releaseFailure = resolve })
  await page.route(inspectorChunk, async (route) => {
    if (new URL(route.request().url()).searchParams.has('retry')) {
      retries += 1
      return route.continue()
    }
    // 预取与导航共享请求；故障在用户激活后才落地，避免闲时失败提前消耗本次注入。
    await pendingFailure
    failures += 1
    return route.abort('failed')
  })
  try {
    await openCategories(page)
    const documentToken = await page.evaluate(() => { const token = crypto.randomUUID(); document.documentElement.dataset.navigationToken = token; return token })
    await openGenerationScope(page, isMobile)
    releaseFailure()
    const dialog = scopeDialog(page)
    const retry = page.getByRole('button', { name: '重试打开生成', exact: true })
    await expect(retry).toBeVisible()
    expect(failures).toBeGreaterThan(0)
    await expect(generationNavigation(page, isMobile)).not.toHaveAttribute('aria-current', 'page')
    await expect(dialog).toHaveCount(0)
    await retry.click()
    await selectLibraryGenerationNavigationScope(page)
    expect(retries).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.dataset.navigationToken)).toBe(documentToken)
    await expect(dialog).toHaveCount(1)
    await expect(retry).toHaveCount(0)
    await expect(page.locator('.app-error-fallback')).toHaveCount(0)
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(generationNavigation(page, isMobile)).toBeFocused()
  } finally { releaseFailure() }
})

test('large scope catalogs retain the selected library and search beyond the rendered batch', async ({ page, isMobile }) => {
  await openCategories(page, {
    groups: Array.from({ length: 260 }, (_, index) => ({ id: index + 1, name: `目录验收库 ${index + 1}`, categoryId: 1 })),
    settings: { generationSourceScope: { kind: 'group', groupId: 260, categoryId: 1 } },
  })
  await openGenerationScope(page, isMobile)
  const dialog = await selectLibraryGenerationNavigationScope(page)
  const cards = dialog.locator('.generator-source-group')
  const card = (id: number) => cards.filter({ has: page.getByText(`目录验收库 ${id}`, { exact: true }) })
  await expect(cards).toHaveCount(161)
  await expect(card(260)).toHaveAttribute('aria-checked', 'true')
  await expect(card(260)).toBeInViewport()
  await expect(card(161)).toHaveCount(0)

  await dialog.getByRole('button', { name: '继续显示候选', exact: true }).click()
  await expect(cards).toHaveCount(241)
  await expect(card(161)).toHaveCount(1)
  await expect(card(260)).toHaveCount(1)
  await expect(card(250)).toHaveCount(0)

  await dialog.getByRole('searchbox', { name: '查找生成范围', exact: true }).fill('目录验收库 250')
  await expect(cards).toHaveCount(1)
  await expect(card(250)).toBeVisible()
})