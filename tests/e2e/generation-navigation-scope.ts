import { expect, type Page } from '@playwright/test'

const automaticScope = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })

/** 保留已应用的内容范围，继续验收原生成工作台。 */
export async function dismissGenerationNavigationScope(page: Page) {
  const dialog = automaticScope(page)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** 获取导航自动打开的范围弹窗，并确认默认进入素材库。 */
export async function selectLibraryGenerationNavigationScope(page: Page) {
  const dialog = automaticScope(page)
  await expect(dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true }).getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  return dialog
}