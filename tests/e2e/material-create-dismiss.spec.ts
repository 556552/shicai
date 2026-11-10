import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('material creation ignores Enter during Escape dismissal and restores its opener', async ({ page }) => {
  await openCategories(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  let writes = 0
  await page.route('**/api/create_group', async (route) => {
    writes += 1
    // 误提交不能被快速响应掩盖：退场期间的失败曾留下透明且锁住页面的弹窗。
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.fulfill({ status: 422, json: { error: '已取消的创建不应提交' } })
  })
  await page.getByRole('button', { name: '素材库与模块管理', exact: true }).click()
  const workspace = page.getByLabel('素材库结构管理', { exact: true })
  const trigger = workspace.getByRole('button', { name: '新建素材库', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const name = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
  await name.fill('取消后不能创建')
  // 真实键盘事件覆盖尚未卸载的 240ms 退场窗口，不能靠 reducedMotion 跳过。
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
  expect(writes).toBe(0)
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('')
  await name.fill('重新打开仍可编辑')
  await expect(dialog.getByRole('button', { name: '创建并打开', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  expect(writes).toBe(0)
})