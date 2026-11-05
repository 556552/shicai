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

test('the cold scope dialog is visible and cancelable while its module is still downloading', async ({ page, isMobile }) => {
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
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('正在加载生成范围…', { exact: true })).toBeVisible()
    await expect.poll(() => waiting).toBe(true)
    await expect(dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(navigation).toBeFocused()

    const loaded = page.waitForResponse((response) => inspectorChunk(new URL(response.url())) && response.ok())
    releaseChunk()
    await loaded
    await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await openGenerationScope(page, isMobile)
    await selectLibraryGenerationNavigationScope(page)
    await expect(dialog).toHaveCount(1)
  } finally {
    releaseChunk()
  }
})

test('a failed scope download can retry inside the same dialog', async ({ page, isMobile }) => {
  test.skip(process.env.E2E_DEV_SERVER !== '1', '使用 Vite 源码 URL 定向验证备用模块')
  let failures = 0
  let retries = 0
  await page.route(inspectorChunk, (route) => {
    if (new URL(route.request().url()).searchParams.has('retry')) {
      retries += 1
      return route.continue()
    }
    failures += 1
    return route.abort('failed')
  })
  await openCategories(page)
  await openGenerationScope(page, isMobile)
  const dialog = scopeDialog(page)
  const retry = dialog.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeVisible()
  expect(failures).toBeGreaterThan(0)
  await retry.click()
  await selectLibraryGenerationNavigationScope(page)
  expect(retries).toBeGreaterThan(0)
  await expect(dialog).toHaveCount(1)
  await expect(retry).toHaveCount(0)
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(generationNavigation(page, isMobile)).toBeFocused()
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

  await dialog.getByRole('button', { name: '继续显示 80 个素材库', exact: true }).click()
  await expect(cards).toHaveCount(241)
  await expect(card(161)).toHaveCount(1)
  await expect(card(260)).toHaveCount(1)
  await expect(card(250)).toHaveCount(0)

  await dialog.getByRole('searchbox', { name: '查找生成范围', exact: true }).fill('目录验收库 250')
  await expect(cards).toHaveCount(1)
  await expect(card(250)).toBeVisible()
})