import type { Locator, Page } from '@playwright/test'

/** 紧凑文件界面的附加操作统一走真实菜单，保留业务用例的原有断言。 */
export async function invokeLibraryViewerAction(viewer: Locator, name: string) {
  await viewer.getByRole('button', { name: '更多文件操作', exact: true }).click()
  await viewer.getByRole('menuitem', { name, exact: true }).click()
}
export async function invokeLibraryFileAction(row: Locator, name: string) {
  await row.hover(); await row.getByRole('button', { name: /更多操作$/ }).click()
  await row.getByRole('menuitem', { name, exact: true }).click()
}
export async function revealLibraryFileTools(page: Page) {
  if (await page.locator('.library-file-toolbar').isVisible()) return
  await page.getByRole('button', { name: '更多文件工具', exact: true }).click()
  await page.getByRole('menuitem', { name: '显示搜索与文件工具', exact: true }).click()
}
export function libraryFileHeading(viewer: Locator, title: string, level: number) {
  return viewer.getByRole('treeitem', { name: title, exact: true }).and(viewer.locator(`[aria-level="${level}"]`))
}