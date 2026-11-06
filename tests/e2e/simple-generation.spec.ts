import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const dialogFor = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })
const panelFor = (page: Page) => dialogFor(page).getByRole('region', { name: '简单生成', exact: true })
const resultsFor = (panel: Locator) => panel.getByRole('region', { name: '简单生成结果', exact: true })

async function reopenSimple(page: Page) {
  const mobileNavigation = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  const navigation = await mobileNavigation.isVisible() ? mobileNavigation : page.locator('[data-workspace-module="generator"]')
  await navigation.click()
  const dialog = dialogFor(page)
  await dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true }).getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = panelFor(page)
  await expect(panel).toBeVisible()
  return panel
}

async function openSimple(page: Page, options: Parameters<typeof openCategories>[1] = {}) {
  // 临时素材必须留在内存中；真实网络监听同时拦住意外复用持久化生成控制器的回归。
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection)$/.test(command)) persistentRequests.push(command)
  })
  const state = await openCategories(page, options)
  const panel = await reopenSimple(page)
  return { panel, persistentRequests, state }
}

async function addLines(panel: Locator, text: string) {
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(text)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
}

async function expectCount(panel: Locator, count: number) {
  await expect(panel.getByText(`暂存 ${count} 条素材`, { exact: true })).toBeVisible()
}

async function expectRejectedCount(panel: Locator, count: string) {
  const result = resultsFor(panel)
  const previous = await result.textContent()
  await panel.getByRole('spinbutton', { name: '生成数量', exact: true }).fill(count)
  const generate = panel.getByRole('button', { name: '开始随机生成', exact: true })
  // 禁用入口和执行时校验均可，关键是不覆盖上一次有效结果。
  if (await generate.isEnabled()) {
    await generate.click()
    await expect(panel.getByRole('alert').filter({ hasText: /数量|最多|重复|整数/ }).first()).toBeVisible()
  } else await expect(generate).toBeDisabled()
  await expect(result).toHaveText(previous ?? '')
}

test('temporary candidates support deduplication, bounded draws, repetition, removal and clearing without persistence', async ({ page }) => {
  const { panel, persistentRequests, state } = await openSimple(page)
  const repeat = panel.getByRole('checkbox', { name: '允许重复', exact: true })
  const indexed = panel.getByRole('checkbox', { name: '带序号', exact: true })
  const deduplicate = panel.getByRole('checkbox', { name: '自动去重', exact: true })
  const quantity = panel.getByRole('spinbutton', { name: '生成数量', exact: true })
  const generate = panel.getByRole('button', { name: '开始随机生成', exact: true })
  await expect(repeat).not.toBeChecked()
  await expect(indexed).toBeChecked()
  await expect(deduplicate).not.toBeChecked()
  await expect(generate).toBeDisabled()

  await deduplicate.check()
  await addLines(panel, '甲素材\n甲素材\n\n乙素材')
  await expectCount(panel, 2)
  await expect(panel.getByRole('region', { name: '临时素材', exact: true })).toContainText('甲素材')
  await quantity.fill('2')
  // 页签持有焦点时也必须由临时模式接管快捷键，不能触发背景素材库的持久化生成。
  await dialogFor(page).getByRole('radio', { name: '简单生成', exact: true }).focus()
  await page.keyboard.press('Control+Enter')
  const results = resultsFor(panel)
  await expect(results).toContainText('甲素材')
  await expect(results).toContainText('乙素材')
  await expect(results).toContainText('1.')
  await expect(results).toContainText('2.')
  await expectRejectedCount(panel, '3')
  await expectRejectedCount(panel, '0')
  await expectRejectedCount(panel, '10001')

  await repeat.check()
  await indexed.uncheck()
  await quantity.fill('3')
  await generate.click()
  await expect(results).toContainText(/甲素材|乙素材/)
  await expect(results).not.toContainText('1.')
  await expect(results).not.toContainText('2.')
  await deduplicate.uncheck()
  await addLines(panel, '甲素材\n甲素材')
  await expectCount(panel, 4)
  await panel.getByRole('button', { name: '删除临时素材 1', exact: true }).click()
  await expectCount(panel, 3)
  await panel.getByRole('button', { name: '清空全部', exact: true }).click()
  await expectCount(panel, 0)
  await expect(generate).toBeDisabled()
  await expect(results).not.toContainText('甲素材')
  await expect(results).not.toContainText('乙素材')
  await expect(panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('')
  expect(persistentRequests).toEqual([])
  expect(state.settingsWrites.filter((settings) => Object.hasOwn(settings, 'generationSourceScope'))).toEqual([])
})

test('temporary candidates and drafts survive tab changes and are discarded when the dialog closes', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  const dialog = dialogFor(page)
  const modes = dialog.getByRole('radiogroup', { name: '生成范围类型', exact: true })
  await addLines(panel, '仅本次保留的素材')
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('尚未添加的草稿')
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  await expect(resultsFor(panel)).toContainText('仅本次保留的素材')
  await modes.getByRole('radio', { name: '素材库', exact: true }).click()
  await modes.getByRole('radio', { name: '简单生成', exact: true }).click()
  await expectCount(panel, 1)
  await expect(resultsFor(panel)).toContainText('仅本次保留的素材')
  await expect(panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('尚未添加的草稿')
  await expect(dialog.getByRole('button', { name: '应用范围', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: '关闭并清空', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  const reopened = await reopenSimple(page)
  await expectCount(reopened, 0)
  await expect(reopened.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('')
  await expect(resultsFor(reopened)).not.toContainText('仅本次保留的素材')
  await addLines(reopened, 'Escape 关闭清理')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expectCount(await reopenSimple(page), 0)
  expect(persistentRequests).toEqual([])
})

for (const libraries of ['none', 'empty'] as const) {
  test(`simple generation remains usable with ${libraries === 'none' ? 'no material libraries' : 'an empty material library'}`, async ({ page }) => {
    const groups = libraries === 'none' ? [] : [{ id: 1, name: '空素材库', categoryId: 1, itemCount: 0, enabledCount: 0 }]
    const { panel, persistentRequests } = await openSimple(page, { groups })
    await addLines(panel, '不依赖素材库的内容')
    await expectCount(panel, 1)
    await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
    await expect(resultsFor(panel)).toContainText('不依赖素材库的内容')
    expect(persistentRequests).toEqual([])
  })
}

test('simple generation wraps long content and keeps controls inside desktop and narrow dialogs', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 850 })
  const { panel, persistentRequests } = await openSimple(page)
  const longText = 'LongTemporaryMaterialWithoutSpaces'.repeat(24)
  await addLines(panel, longText)
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  await expect(resultsFor(panel)).toContainText(longText)
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 850 })
    for (const surface of [dialogFor(page), panel, resultsFor(panel)]) {
      expect(await surface.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    const close = dialogFor(page).getByRole('button', { name: '关闭并清空', exact: true })
    await expect(close).toBeInViewport()
    if (width === 320 || width === 1366) await dialogFor(page).screenshot({ path: testInfo.outputPath(`simple-generation-${width}.png`) })
  }
  expect(persistentRequests).toEqual([])
})

test('temporary series fill the local candidate pool without save actions and reset their parameters after closing', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('button', { name: '生成序列…', exact: true }).click()
  const series = page.getByRole('dialog', { name: '生成序列', exact: true })
  await expect(series).toBeVisible()
  await expect(series.getByRole('button', { name: /^保存/ })).toHaveCount(0)
  // 序列弹窗由全局公共样式提供布局，临时入口不依赖素材录入界面的样式副作用。
  expect(await series.evaluate((element) => getComputedStyle(element).getPropertyValue('--series-dialog-width').trim())).toBe('960px')
  await series.getByRole('textbox', { name: '结束数值（范围界限）', exact: true }).fill('3')
  await series.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(series.getByRole('textbox', { name: '序列预览内容', exact: true })).toHaveValue('1\n2\n3')
  await expect(series.getByRole('button', { name: /^保存/ })).toHaveCount(0)
  await series.getByRole('button', { name: '追加至输入框', exact: true }).click()
  await expect(series).toHaveCount(0)
  await expect(panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('1\n2\n3')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 3)
  await panel.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('3')
  await panel.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  expect((await resultsFor(panel).locator('pre').textContent())?.split('\n').sort()).toEqual(['1', '2', '3'])
  await dialogFor(page).getByRole('button', { name: '关闭并清空', exact: true }).click()
  const reopened = await reopenSimple(page)
  await expectCount(reopened, 0)
  await reopened.getByRole('button', { name: '生成序列…', exact: true }).click()
  await expect(series.getByRole('textbox', { name: '结束数值（范围界限）', exact: true })).toHaveValue('100')
  await expect(series.getByRole('button', { name: /^保存/ })).toHaveCount(0)
  expect(persistentRequests).toEqual([])
})

test('temporary complex material preserves multiline text and loads a local image before removal and close cleanup', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  const complexTab = panel.getByRole('radiogroup', { name: '临时素材添加方式', exact: true }).getByRole('radio', { name: '复杂素材', exact: true })
  await complexTab.click()
  await panel.getByRole('textbox', { name: '临时素材标题', exact: true }).fill('临时图文素材')
  await panel.getByRole('textbox', { name: '临时复杂素材内容', exact: true }).fill('第一行完整正文\n第二行完整正文')
  // 在测试本机创建有效的一像素 PNG，不访问外部图片或上传接口。
  await panel.getByLabel('选择图片', { exact: true }).setInputFiles({
    name: 'temporary-pixel.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'),
  })
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 1)
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  const results = resultsFor(panel)
  await expect(results).toContainText('临时图文素材')
  await expect(results.locator('pre')).toContainText('第一行完整正文\n第二行完整正文')
  const preview = results.getByRole('img', { name: 'temporary-pixel.png', exact: true })
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true)
  await expect(preview).toHaveAttribute('src', /^blob:/)
  await panel.getByRole('button', { name: '删除临时素材 1', exact: true }).click()
  await expectCount(panel, 0)
  await expect(results.getByRole('img')).toHaveCount(0)
  await dialogFor(page).getByRole('button', { name: '关闭并清空', exact: true }).click()
  const reopened = await reopenSimple(page)
  await expectCount(reopened, 0)
  await reopened.getByRole('radio', { name: '复杂素材', exact: true }).click()
  await expect(reopened.getByRole('textbox', { name: '临时素材标题', exact: true })).toHaveValue('')
  await expect(reopened.getByRole('textbox', { name: '临时复杂素材内容', exact: true })).toHaveValue('')
  await expect(reopened.getByText('temporary-pixel.png', { exact: true })).toHaveCount(0)
  await expect(resultsFor(reopened).getByRole('img')).toHaveCount(0)
  expect(persistentRequests).toEqual([])
})

test('the settings-card temporary dialog clears after global navigation leaves and returns to the generator', async ({ page }) => {
  const { persistentRequests } = await openSimple(page)
  const dialog = dialogFor(page)
  await dialog.getByRole('button', { name: '关闭并清空', exact: true }).click()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  await trigger.click()
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = panelFor(page)
  await addLines(panel, '离开生成页必须清空的素材')
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  await expect(resultsFor(panel)).toContainText('离开生成页必须清空的素材')
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('尚未添加的离页草稿')
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).focus()
  await page.keyboard.press('Control+2')
  await expect(page.locator('[data-app-focus-root]')).toHaveAttribute('data-active-workspace', 'materials')
  // 确认离页后立即返回，不等待隐藏 Activity 的后台渲染先替测试清空状态。
  await page.keyboard.press('Control+1')
  await expect(page.locator('[data-app-focus-root]')).toHaveAttribute('data-active-workspace', 'generator')
  await expect(dialog).toHaveCount(0)
  await trigger.click()
  await expect(dialog.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  await expectCount(panel, 0)
  await expect(panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('')
  await expect(resultsFor(panel)).not.toContainText('离开生成页必须清空的素材')
  expect(persistentRequests).toEqual([])
})

test('applying a library after using the settings-card temporary tab closes and discards its temporary session', async ({ page }) => {
  const { persistentRequests, state } = await openSimple(page, { multipleGroups: true })
  const dialog = dialogFor(page)
  await dialog.getByRole('button', { name: '关闭并清空', exact: true }).click()
  const trigger = page.getByRole('button', { name: '选择生成范围', exact: true })
  await trigger.click()
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = panelFor(page)
  await addLines(panel, '应用别的范围后不能残留')
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  await expect(resultsFor(panel)).toContainText('应用别的范围后不能残留')
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('未添加的范围切换草稿')
  await dialog.getByRole('radio', { name: '素材库', exact: true }).click()
  await dialog.locator('.generator-source-group').filter({ has: page.getByText('乙库', { exact: true }) }).click()
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toContainText('乙库')
  expect(state.settingsWrites.at(-1)).toMatchObject({ generationSourceScope: { kind: 'group', groupId: 2 } })
  await trigger.click()
  await expect(dialog.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  await expect(dialog.getByRole('button', { name: '应用范围', exact: true })).toBeVisible()
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  await expectCount(panel, 0)
  await expect(panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('')
  await expect(resultsFor(panel)).not.toContainText('应用别的范围后不能残留')
  await expect(dialog.getByRole('button', { name: '应用范围', exact: true })).toHaveCount(0)
  expect(persistentRequests).toEqual([])
})

test('the leftmost simple-generation tab keeps repeated additions by default and deduplicates only when requested', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  const modes = dialogFor(page).getByRole('radiogroup', { name: '生成范围类型', exact: true })
  await expect(modes.getByRole('radio').first()).toHaveAccessibleName('简单生成')
  const simpleBounds = await modes.getByRole('radio', { name: '简单生成', exact: true }).boundingBox()
  for (const name of ['素材库', '智能集合']) {
    const bounds = await modes.getByRole('radio', { name, exact: true }).boundingBox()
    expect(simpleBounds!.x).toBeLessThan(bounds!.x)
  }
  const deduplicate = panel.getByRole('checkbox', { name: '自动去重', exact: true })
  await expect(deduplicate).not.toBeChecked()
  // 连续单条追加与一次粘贴多条都保留重复内容，每条均是可抽取的临时素材。
  for (const count of [1, 2, 3]) {
    await addLines(panel, '111')
    await expectCount(panel, count)
  }
  await addLines(panel, '111\n111\n222')
  await expectCount(panel, 6)
  await deduplicate.check()
  await addLines(panel, '111\n222\n333\n333')
  await expectCount(panel, 7)
  await panel.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('7')
  await panel.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await panel.getByRole('button', { name: '开始随机生成', exact: true }).click()
  expect((await resultsFor(panel).locator('pre').textContent())?.split('\n').sort()).toEqual(['111', '111', '111', '111', '111', '222', '333'])
  const generated = await resultsFor(panel).locator('pre').textContent()
  await addLines(panel, '111')
  await expectCount(panel, 7)
  await expect(resultsFor(panel).locator('pre')).toHaveText(generated ?? '')
  expect(persistentRequests).toEqual([])
})