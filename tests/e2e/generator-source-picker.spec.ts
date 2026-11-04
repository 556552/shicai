import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = Array.from({ length: 96 }, (_, index) => ({
  id: index + 1, name: `资料库 ${index + 1}`, categoryId: index % 2 === 0 ? 11 : 2,
  itemCount: index === 2 ? 0 : 1, enabledCount: index === 2 ? 0 : 1,
}))

async function openPicker(page: Page, mobile = false) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
  // 当前库排到手动顺序末尾，避免首行天然在屏内掩盖打开时的定位问题。
  const state = await openCategories(page, { groups, settings: {
    pinnedMaterialGroupIds: [4, 2], materialGroupOrderIds: [...groups.slice(1).map(group => group.id), 1],
    generationSourceScope: { kind: 'group', categoryId: 11, groupId: 1 },
  } })
  await (mobile ? page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }) : page.locator('.module-nav-generator')).click()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  const search = dialog.getByRole('searchbox', { name: '查找生成范围', exact: true })
  const rows = dialog.locator('.generator-source-group')
  const row = (id: number) => rows.filter({ has: page.getByText(`资料库 ${id}`, { exact: true }) })
  const footer = dialog.locator('footer')
  const apply = footer.getByRole('button', { name: /^应用范围/ })
  const cancel = footer.getByRole('button', { name: '取消', exact: true })
  return { apply, cancel, dialog, footer, row, rows, search, state, trigger }
}

async function expectReachable(...controls: Locator[]) {
  for (const control of controls) await expect(control).toBeInViewport({ ratio: 0.99 })
}

for (const mobile of [false, true]) {
  test(`long source lists reveal the selection and keep search, cancel and apply reachable at ${mobile ? 390 : 1366}px`, async ({ page }) => {
    const { apply, cancel, dialog, footer, row, rows, search, state, trigger } = await openPicker(page, mobile)
    await expect(rows).toHaveCount(groups.length)
    await expect(row(1)).toHaveAttribute('aria-checked', 'true')
    await expect(row(1)).toBeInViewport({ ratio: 0.9 })
    await expect(footer).toContainText('资料库 1')
    await expect(row(1)).toContainText('项目甲')
    await expect(row(1).getByLabel('已选择', { exact: true })).toBeVisible()
    // 长列表的库名、路径和统计不能压到下一行（桌面与窄屏都检查实际排版）。
    const gap = await rows.evaluateAll(elements => {
      const firstBottom = Math.max(...Array.from(elements[0].querySelectorAll('strong, small'), label => label.getBoundingClientRect().bottom))
      return elements[1].querySelector('strong')!.getBoundingClientRect().top - firstBottom
    })
    expect(gap).toBeGreaterThanOrEqual(-1)
    await expectReachable(search, cancel, apply)
    if (process.env.SOURCE_PICKER_ARTIFACTS) await dialog.screenshot({ path: `${process.env.SOURCE_PICKER_ARTIFACTS}/generator-source-${mobile ? 'mobile' : 'desktop'}.png` })
    const initial = await Promise.all([search.boundingBox(), footer.boundingBox()])
    await rows.first().scrollIntoViewIfNeeded()
    await expectReachable(search, cancel, apply)
    const afterScroll = await Promise.all([search.boundingBox(), footer.boundingBox()])
    afterScroll.forEach((bounds, i) => expect(Math.abs(bounds!.y - initial[i]!.y)).toBeLessThanOrEqual(1))
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)

    await row(4).click()
    await expect(row(4)).toHaveAttribute('aria-checked', 'true')
    await expect(footer).toContainText('资料库 4')
    await cancel.click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toContainText('资料库 1')
    expect(state.settingsWrites.filter(write => write.generationSourceScope)).toHaveLength(0)
    await trigger.click()
    await row(4).click()
    await apply.click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toContainText('资料库 4')
    await expect.poll(() => state.settingsWrites.at(-1)?.generationSourceScope).toMatchObject({ kind: 'group', groupId: 4 })
  })
}

test('custom source drafts survive category, pin and empty filters and search across categories in saved order', async ({ page }) => {
  const { apply, dialog, row, rows, search, state } = await openPicker(page)
  const pinned = dialog.getByRole('checkbox', { name: '仅看置顶', exact: true })
  const hideEmpty = dialog.getByRole('checkbox', { name: '隐藏空库', exact: true })
  await expect(pinned).not.toBeChecked()
  await expect(hideEmpty).not.toBeChecked()
  await expect(row(3)).toBeDisabled()
  await hideEmpty.check()
  await expect(row(3)).toHaveCount(0)
  await hideEmpty.uncheck()
  await expect(row(3)).toHaveCount(1)

  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  await dialog.getByRole('radio', { name: '自定义组合', exact: true }).click()
  await expect(row(1)).toHaveAttribute('aria-checked', 'true')
  await expect(row(4)).toHaveCount(0)
  await search.fill('资料库')
  await pinned.check()
  await expect(rows.locator('strong')).toHaveText(['资料库 4', '资料库 2'])
  await row(4).click()
  await search.fill('无匹配项')
  await expect(rows).toHaveCount(0)
  await expect(apply).toBeEnabled()
  await pinned.uncheck()
  await search.fill('项目甲')
  await expect(row(1)).toHaveAttribute('aria-checked', 'true')
  await expect(row(4)).toHaveCount(0)
  await apply.click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => state.settingsWrites.at(-1)?.generationSourceScope).toEqual({ kind: 'custom', groupIds: [1, 4] })
})

test('applying waits for the single save and retains the draft after an error for retry', async ({ page }) => {
  const { apply, dialog, row, state, trigger } = await openPicker(page)
  await row(2).click()
  state.failNextSettings = true
  // 延迟首次 HTTP 回包，使同一轮事件中的重复提交也必须经过保护。
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let requests = 0
  await page.route('**/api/save_app_settings', async route => { requests++; await gate; await route.fallback() })
  await apply.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  try {
    await expect.poll(() => requests).toBe(1)
    await expect(apply).toBeDisabled()
  } finally { release() }
  await expect(dialog).toContainText('范围未保存，请重试')
  await expect(row(2)).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('.generator-source-trigger')).toContainText('资料库 1')
  await expect(apply).toBeEnabled()
  expect(requests).toBe(1)
  await apply.click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toContainText('资料库 2')
  expect(requests).toBe(2)
})