import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

const item = {
  id: 1, revision: 1, groupId: 1, title: null, itemType: 'text',
  value: '第一段目标。第二段目标。第三段目标。', tags: [], enabled: true,
  weight: 1, assetCount: 0, contentHash: 'find-keyboard-fixture', createdAt: '', updatedAt: '',
}

async function openDetailFind(context: BrowserContext, page: Page) {
  await page.setViewportSize({ width: Number(process.env.FIGMA_FIND_WIDTH ?? 1440), height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  // 只覆盖本场景的正文读取，沿用公共应用桩和真实素材库入口。
  await context.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: [item], total: 1, limit: 120, offset: 0, hasMore: false } }))
  await context.route('**/api/get_material_detail', (route) => route.fulfill({ json: { item, assets: [] } }))
  await page.goto('/')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog')
  await expect(library).toBeVisible()
  await library.locator('.material-display-button').first().click()
  const detail = page.getByRole('dialog', { name: '素材详情', exact: true })
  const opener = detail.getByRole('button', { name: '在正文中查找', exact: true })
  await opener.click()
  const find = detail.getByRole('search', { name: '在正文中查找', exact: true })
  const search = find.getByRole('searchbox', { name: '在正文中查找', exact: true })
  await expect(search).toBeFocused()
  return { detail, find, search, opener }
}

test('Figma empty detail find Escape closes only find and restores its opener', async ({ context, page }, info) => {
  const { detail, find, search, opener } = await openDetailFind(context, page)
  await expect(search).toHaveValue('')
  await search.press('Escape')
  await expect(find).toBeHidden()
  await expect(detail).toBeVisible()
  await expect(opener).toBeFocused()
  await page.screenshot({ path: info.outputPath('detail-empty-find-closed.png') })
})

test('Figma detail find preserves composing keys and navigates matches with ordinary Enter', async ({ context, page }, info) => {
  const { detail, find, search, opener } = await openDetailFind(context, page)
  await search.fill('目标')
  const count = find.locator('.display-find-count')
  await expect(count).toHaveText('第 1 / 3 处')
  // 候选词提交与取消属于输入法，不能提前跳转、清空或关闭正文查找。
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ['Enter', 'Escape']) {
      await search.dispatchEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...composing })
      await expect(detail).toBeVisible()
      await expect(find).toBeVisible()
      await expect(search).toHaveValue('目标')
      await expect(count).toHaveText('第 1 / 3 处')
      await expect(search).toBeFocused()
    }
  }
  await search.press('Enter')
  await expect(count).toHaveText('第 2 / 3 处')
  await search.press('Shift+Enter')
  await expect(count).toHaveText('第 1 / 3 处')
  await page.screenshot({ path: info.outputPath('detail-find-matches.png') })
  await search.press('Escape')
  await expect(find).toBeHidden()
  await expect(detail).toBeVisible()
  await expect(opener).toBeFocused()
})