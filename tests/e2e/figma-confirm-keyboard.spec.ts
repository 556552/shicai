import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function openLibraryConfirmation(context: BrowserContext, page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'materials'))
  const loaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/')
  const data = await (await loaded).json()
  const deletions: unknown[] = []
  // 沿用公共应用桩，只记录本次真实删除请求，避免另写一套素材库数据。
  await context.route('**/api/delete_group', async (route) => {
    deletions.push(route.request().postDataJSON())
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '已删除', data }) })
  })
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  const open = async () => {
    await page.locator('[data-material-group-id="1"]').getByRole('button', { name: '删除', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '删除素材库', exact: true })).toBeVisible()
  }
  await open()
  return { deletions, dialog: page.getByRole('dialog', { name: '删除素材库', exact: true }), open }
}

test('Figma confirmation keeps Enter on cancel and confirms only once on its action', async ({ context, page }) => {
  const { deletions, dialog, open } = await openLibraryConfirmation(context, page)
  const cancel = dialog.getByRole('button', { name: '取消', exact: true })
  await cancel.focus()
  await expect(cancel).toBeFocused()
  await cancel.press('Enter')
  await expect(dialog).toBeHidden()
  expect(deletions).toHaveLength(0)

  await open()
  const confirm = dialog.getByRole('button', { name: '删除', exact: true })
  await confirm.focus()
  await expect(confirm).toBeFocused()
  await confirm.press('Enter')
  await expect(dialog).toBeHidden()
  expect(deletions).toEqual([{ id: 1 }])
})

test('Figma confirmation ignores composing keys and preserves its background Enter shortcut', async ({ context, page }) => {
  const { deletions, dialog } = await openLibraryConfirmation(context, page)
  await dialog.focus()
  // Safari 的候选词提交可能只有 keyCode 229，不能只检查 isComposing。
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ['Enter', 'Escape']) {
      await dialog.dispatchEvent('keydown', { key, code: key, ...composing })
      await expect(dialog).toBeVisible()
      expect(deletions).toHaveLength(0)
    }
  }
  await dialog.press('Enter')
  await expect(dialog).toBeHidden()
  expect(deletions).toEqual([{ id: 1 }])
})

test('Figma confirmation does not consume Enter from a nested command palette', async ({ context, page }) => {
  const { deletions, dialog } = await openLibraryConfirmation(context, page)
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.locator('.command-palette-dialog')
  await expect(palette).toBeVisible()
  const search = palette.getByRole('searchbox', { name: '搜索命令', exact: true })
  // 默认只展示前 14 条命令，先筛出不可执行的复制项，再通过键盘选中。
  await search.fill('复制当前结果')
  const commands = palette.getByRole('option')
  await expect(commands).toHaveCount(2)
  const copyIndex = (await commands.allTextContents()).findIndex((text) => text.trim().startsWith('复制当前结果'))
  expect(copyIndex).toBeGreaterThanOrEqual(0)
  const copy = commands.nth(copyIndex)
  await expect(copy).toBeDisabled()
  await search.press('Home')
  for (let index = 0; index < copyIndex; index += 1) await search.press('ArrowDown')
  await expect(copy).toHaveAttribute('aria-selected', 'true')
  // 当前命令不可执行时，Enter 仍属于命令面板，不能穿透到后台的删除确认。
  await search.press('Enter')
  await expect(palette).toBeVisible()
  await expect(page.locator('[data-confirm-dialog][aria-label="删除素材库"]')).toBeAttached()
  expect(deletions).toHaveLength(0)
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(palette).toBeVisible()
  await search.press('Escape')
  await expect(palette).toBeHidden()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(deletions).toHaveLength(0)
})