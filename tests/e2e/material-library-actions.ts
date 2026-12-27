import type { Page } from '@playwright/test'

// 同一操作在手机上通过“更多”进入，桌面上直接使用工具栏。
export async function openMaterialLibraryAction(page: Page, name: '已归档' | '背景库' | '关系图谱') {
  const toolbar = page.locator('.material-library-header-actions')
  await toolbar.waitFor({ state: 'visible' })
  const more = toolbar.getByRole('button', { name: '更多素材库操作' })
  if (await more.isVisible()) {
    await more.click()
    await page.getByRole('menu', { name: '更多素材库操作' }).getByRole('menuitem', { name, exact: true }).click()
  } else {
    await toolbar.getByRole('button', { name, exact: true }).click()
  }
}