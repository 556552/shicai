import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function openMaterials(context: BrowserContext, page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  const loaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/')
  const data = await (await loaded).json()
  const writes: string[] = []
  for (const command of ['create_group', 'rename_group', 'update_item']) {
    await context.route(`**/api/${command}`, async (route) => {
      writes.push(command)
      await route.fulfill({ json: { message: '已完成', data } })
    })
  }
  await context.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false } }))
  return { writes }
}

test('material library creation and rename do not commit WebKit composing keys', async ({ context, page }) => {
  const { writes } = await openMaterials(context, page)
  await page.getByRole('button', { name: '新建素材库', exact: true }).click()
  const name = page.getByRole('textbox', { name: '新素材库名称', exact: true })
  await name.fill('输入法候选')
  await name.dispatchEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true })
  await page.waitForLoadState('networkidle')
  await expect(name).toBeVisible()
  expect(writes).toEqual([])
  await expect(page.getByRole('dialog', { name: '创建素材库', exact: true }).getByRole('button', { name: '关闭', exact: true })).toHaveCount(1)
  await name.press('Escape')
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  const card = page.locator('[data-material-group-id="1"]')
  await card.getByRole('button', { name: '重命名', exact: true }).click()
  const rename = card.getByRole('textbox', { name: '重命名素材库 反馈测试素材库', exact: true })
  await rename.fill('正在组合的新名字')
  for (const key of ['Enter', 'Escape']) {
    await rename.dispatchEvent('keydown', { key, keyCode: 229, bubbles: true })
    await page.waitForLoadState('networkidle')
    await expect(rename).toHaveValue('正在组合的新名字')
    expect(writes).toEqual([])
  }
  await rename.press('Enter')
  await expect(rename).toHaveCount(0)
  expect(writes).toEqual(['rename_group'])
})