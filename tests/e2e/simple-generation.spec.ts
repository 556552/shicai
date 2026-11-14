import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const dialogFor = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })
const panelFor = (page: Page) => dialogFor(page).getByRole('region', { name: '简单生成', exact: true })
const settingsFor = (page: Page) => page.getByRole('region', { name: '生成设置', exact: true })
const sourceFor = (page: Page) => page.getByRole('button', { name: '选择生成范围', exact: true })
const resultsFor = (page: Page) => page.getByTestId('generation-results')

async function selectSimple(page: Page) {
  await dialogFor(page).getByRole('radiogroup', { name: '生成范围类型', exact: true }).getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = panelFor(page)
  await expect(panel).toBeVisible()
  return panel
}

async function openNavigation(page: Page) {
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  await expect(dialogFor(page)).toBeVisible()
}

async function openSimple(page: Page, options: Parameters<typeof openCategories>[1] = {}) {
  const persistentRequests: string[] = []
  // 临时池的添加、主模块生成均不能绕进素材写入、服务端抽取或反馈保存。
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events|(?:save|record)_random_\w+)$/.test(command)) persistentRequests.push(command)
  })
  const state = await openCategories(page, options)
  await openNavigation(page)
  return { panel: await selectSimple(page), persistentRequests, state }
}

async function addLines(panel: Locator, text: string) {
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(text)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
}

async function expectCount(panel: Locator, count: number) {
  await expect(panel.getByText(`暂存 ${count} 条素材`, { exact: true })).toBeVisible()
}

async function applyTemporary(page: Page, count: number) {
  await dialogFor(page).getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(dialogFor(page)).toHaveCount(0)
  await expect(sourceFor(page)).toContainText(`临时素材 · ${count} 条`)
}

async function editTemporary(page: Page) {
  await sourceFor(page).click()
  return selectSimple(page)
}

async function generate(page: Page, count: number) {
  await settingsFor(page).getByRole('spinbutton', { name: '生成数量', exact: true }).fill(String(count))
  await page.getByTestId('generation-submit').click()
  await expect(resultsFor(page)).toContainText(`${count} 条`)
}

async function copyGeneratedText(page: Page) {
  // 读取真实“复制”操作写出的内容，验证各显示模式而不依赖结果卡片的 DOM 结构。
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true,
    value: async (text: string) => { (window as unknown as Record<string, unknown>).__simpleGenerationCopy = text },
  }))
  await resultsFor(page).getByRole('button', { name: '复制', exact: true }).click()
  const feedback = page.getByRole('dialog', { name: '已复制', exact: true })
  await expect(feedback).toBeVisible()
  const text = await page.evaluate(() => String((window as unknown as Record<string, unknown>).__simpleGenerationCopy ?? ''))
  await feedback.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(feedback).toHaveCount(0)
  return text
}

test('the leftmost simple tab only edits candidates and repeated additions remain separate until deduplication is enabled', async ({ page }) => {
  const { panel, persistentRequests, state } = await openSimple(page)
  const modes = dialogFor(page).getByRole('radiogroup', { name: '生成范围类型', exact: true })
  await expect(modes.getByRole('radio').first()).toHaveAccessibleName('简单生成')
  const left = await modes.getByRole('radio', { name: '简单生成', exact: true }).boundingBox()
  for (const name of ['素材库', '智能集合']) expect(left!.x).toBeLessThan((await modes.getByRole('radio', { name, exact: true }).boundingBox())!.x)
  await expect(panel.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: /开始.*生成/ })).toHaveCount(0)
  await expect(panel.getByRole('region', { name: '简单生成结果', exact: true })).toHaveCount(0)
  const deduplicate = panel.getByRole('checkbox', { name: '自动去重', exact: true })
  await expect(deduplicate).not.toBeChecked()
  for (const count of [1, 2, 3]) { await addLines(panel, '111'); await expectCount(panel, count) }
  await addLines(panel, '111\n111\n222')
  await expectCount(panel, 6)
  await deduplicate.check()
  await addLines(panel, '111\n222\n333\n333')
  await expectCount(panel, 7)
  await modes.getByRole('radio', { name: '素材库', exact: true }).click()
  await selectSimple(page)
  await expectCount(panel, 7)
  await applyTemporary(page, 7)
  await settingsFor(page).getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await settingsFor(page).getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await generate(page, 7)
  expect((await copyGeneratedText(page)).split('\n').sort()).toEqual(['111', '111', '111', '111', '111', '222', '333'])
  expect(state.settingsWrites.filter((settings) => Object.hasOwn(settings, 'generationSourceScope'))).toEqual([])
  expect(persistentRequests).toEqual([])
})

test('the main generation settings control temporary count, format, repetition and numbering without saving history', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '甲素材\n乙素材')
  await applyTemporary(page, 2)
  const settings = settingsFor(page)
  await settings.getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).check()
  await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption('comma')
  await generate(page, 2)
  const indexed = await copyGeneratedText(page)
  expect(indexed).toMatch(/^1\. [甲乙]素材, 2\. [甲乙]素材$/)
  expect(indexed).toContain('甲素材')
  expect(indexed).toContain('乙素材')
  await settings.getByRole('checkbox', { name: '允许重复', exact: true }).check()
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption('lines')
  await generate(page, 5)
  const repeated = (await copyGeneratedText(page)).split('\n')
  expect(repeated).toHaveLength(5)
  expect(repeated.every((value) => ['甲素材', '乙素材'].includes(value))).toBe(true)
  await resultsFor(page).getByRole('button', { name: '更多结果操作', exact: true }).click()
  const actions = page.getByRole('dialog', { name: '结果操作', exact: true })
  await actions.getByRole('button', { name: /查看原文与诊断/ }).click()
  const secondary = page.getByRole('dialog', { name: '查看原文与诊断', exact: true })
  await expect(secondary.getByRole('button', { name: '保存结果集', exact: true })).toBeDisabled()
  expect(persistentRequests).toEqual([])
})

test('switching back to the same regular library restores normal generation and history saving', async ({ page }) => {
  const { panel, persistentRequests, state } = await openSimple(page)
  await addLines(panel, '仅用于临时生成的内容')
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('仅用于临时生成的内容')
  expect(persistentRequests).toEqual([])
  const item = state.data.items[0]
  await page.route('**/api/generate_random_selection', (route) => route.fulfill({ json: {
    selections: [{ id: item.id, groupId: item.groupId, uniqueKey: `item:${item.id}`, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }],
    meta: { generatedAt: new Date().toISOString(), engine: 'server', candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1 },
  } }))
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 88 } }))
  await sourceFor(page).click()
  const dialog = dialogFor(page)
  await dialog.getByRole('radio', { name: '素材库', exact: true }).click()
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  // 默认保留已选库；确认选择而非再次点击取消它。
  await dialog.locator('.generator-source-group').filter({ has: page.getByText('分类测试库', { exact: true }) }).check()
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sourceFor(page)).not.toContainText('临时素材')
  await expect(resultsFor(page)).not.toContainText('仅用于临时生成的内容')
  const saved = page.waitForRequest('**/api/save_generation_history')
  await generate(page, 1)
  expect((await saved).postDataJSON()).toMatchObject({ resultItemIds: [item.id] })
  await expect(resultsFor(page)).toContainText(item.value)
  expect(persistentRequests.filter((path) => path.endsWith('/save_generation_history'))).toHaveLength(1)
})

test('cancel discards unapplied drafts while reopening an applied pool allows transactional editing and clearing', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '未应用的临时素材')
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('尚未添加的草稿')
  await dialogFor(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialogFor(page)).toHaveCount(0)
  await expect(sourceFor(page)).not.toContainText('临时素材')
  await editTemporary(page)
  await expectCount(panel, 0)
  await expect(panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })).toHaveValue('')
  await addLines(panel, '已经应用的素材')
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('已经应用的素材')
  await editTemporary(page)
  await expectCount(panel, 1)
  await addLines(panel, '取消时丢弃的新增素材')
  await expectCount(panel, 2)
  await dialogFor(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialogFor(page)).toHaveCount(0)
  await expect(sourceFor(page)).toContainText('临时素材 · 1 条')
  await expect(resultsFor(page)).toContainText('已经应用的素材')
  await editTemporary(page)
  await expectCount(panel, 1)
  await panel.getByRole('button', { name: '删除临时素材 1', exact: true }).click()
  await expectCount(panel, 0)
  await expect(dialogFor(page).getByRole('button', { name: '使用临时素材', exact: true })).toBeDisabled()
  await addLines(panel, '替换后的素材')
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('替换后的素材')
  await settingsFor(page).getByRole('button', { name: '清空临时素材', exact: true }).click()
  await expect(sourceFor(page)).not.toContainText('临时素材')
  await expect(resultsFor(page)).not.toContainText('替换后的素材')
  await editTemporary(page)
  await expectCount(panel, 0)
  expect(persistentRequests).toEqual([])
})

test('applying a regular library exits temporary generation and discards the temporary result', async ({ page }) => {
  const { panel, persistentRequests, state } = await openSimple(page, { multipleGroups: true })
  await addLines(panel, '切回素材库后不能残留')
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('切回素材库后不能残留')
  await sourceFor(page).click()
  const dialog = dialogFor(page)
  await dialog.getByRole('radio', { name: '素材库', exact: true }).click()
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  await dialog.locator('.generator-source-group').filter({ has: page.getByText('乙库', { exact: true }) }).check()
  await dialog.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sourceFor(page)).toContainText('乙库')
  await expect(resultsFor(page)).not.toContainText('切回素材库后不能残留')
  expect(state.settingsWrites.at(-1)).toMatchObject({ generationSourceScope: { kind: 'group', groupId: 2 } })
  await editTemporary(page)
  await expectCount(panel, 0)
  expect(persistentRequests).toEqual([])
})

test('leaving the generator and reloading discard applied temporary pools and their results', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await addLines(panel, '离开生成页必须丢弃')
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('离开生成页必须丢弃')
  await page.getByTestId('generation-submit').focus()
  await page.keyboard.press('Control+2')
  await expect(page.locator('[data-app-focus-root]')).toHaveAttribute('data-active-workspace', 'materials')
  await page.keyboard.press('Control+1')
  await expect(page.locator('[data-app-focus-root]')).toHaveAttribute('data-active-workspace', 'generator')
  await expect(sourceFor(page)).not.toContainText('临时素材')
  await expect(resultsFor(page)).not.toContainText('离开生成页必须丢弃')
  await editTemporary(page)
  await expectCount(panel, 0)
  await addLines(panel, '刷新后必须丢弃')
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText('刷新后必须丢弃')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await openNavigation(page)
  await selectSimple(page)
  await expectCount(panel, 0)
  await dialogFor(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialogFor(page)).toHaveCount(0)
  await expect(sourceFor(page)).not.toContainText('临时素材')
  await expect(resultsFor(page)).not.toContainText('刷新后必须丢弃')
  expect(persistentRequests).toEqual([])
})

for (const libraries of ['none', 'empty'] as const) {
  test(`temporary main generation works with ${libraries === 'none' ? 'no material libraries' : 'an empty material library'}`, async ({ page }) => {
    const groups = libraries === 'none' ? [] : [{ id: 1, name: '空素材库', categoryId: 1, itemCount: 0, enabledCount: 0 }]
    const { panel, persistentRequests } = await openSimple(page, { groups })
    await addLines(panel, '不依赖素材库的内容')
    await applyTemporary(page, 1)
    await generate(page, 1)
    await expect(resultsFor(page)).toContainText('不依赖素材库的内容')
    expect(persistentRequests).toEqual([])
  })
}

test('temporary sequences fill the source editor and generate only after applying to the main module', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  await panel.getByRole('button', { name: '生成序列…', exact: true }).click()
  const series = page.getByRole('dialog', { name: '生成序列', exact: true })
  await expect(series.getByRole('button', { name: /^保存/ })).toHaveCount(0)
  await series.getByRole('textbox', { name: '结束数值（范围界限）', exact: true }).fill('3')
  await series.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(series.getByRole('textbox', { name: '序列预览内容', exact: true })).toHaveValue('1\n2\n3')
  await series.getByRole('button', { name: '追加至输入框', exact: true }).click()
  await expect(series).toHaveCount(0)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 3)
  await applyTemporary(page, 3)
  await settingsFor(page).getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await settingsFor(page).getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await generate(page, 3)
  expect((await copyGeneratedText(page)).split('\n').sort()).toEqual(['1', '2', '3'])
  await editTemporary(page)
  await expectCount(panel, 3)
  await panel.getByRole('button', { name: '生成序列…', exact: true }).click()
  await expect(series.getByRole('textbox', { name: '结束数值（范围界限）', exact: true })).toHaveValue('100')
  expect(persistentRequests).toEqual([])
})

test('the temporary editor and main result wrap long content at desktop and 320px widths', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 850 })
  const { panel, persistentRequests } = await openSimple(page)
  const longText = 'LongTemporaryMaterialWithoutSpaces'.repeat(24)
  await addLines(panel, longText)
  for (const width of [1366, 320]) {
    await page.setViewportSize({ width, height: 850 })
    for (const surface of [dialogFor(page), panel]) expect(await surface.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await expect(dialogFor(page).getByRole('button', { name: '取消', exact: true })).toBeInViewport()
    await expect(dialogFor(page).getByRole('button', { name: '使用临时素材', exact: true })).toBeInViewport()
    await dialogFor(page).screenshot({ path: testInfo.outputPath(`simple-source-${width}.png`) })
  }
  await applyTemporary(page, 1)
  await generate(page, 1)
  await expect(resultsFor(page)).toContainText(longText)
  expect(await resultsFor(page).evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  expect(persistentRequests).toEqual([])
})

test('temporary series fill all 10000 candidates and reject a partial batch without replacing the draft', async ({ page }) => {
  const { panel, persistentRequests } = await openSimple(page)
  const input = panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true })
  const series = page.getByRole('dialog', { name: '生成序列', exact: true })
  await panel.getByRole('button', { name: '生成序列…', exact: true }).click()
  await series.getByRole('textbox', { name: '结束数值（范围界限）', exact: true }).fill('10000')
  await series.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(series.getByRole('textbox', { name: '序列预览内容', exact: true })).toHaveValue('1\n2\n3\n4\n5\n9998\n9999\n10000')
  await series.getByRole('button', { name: '追加至输入框', exact: true }).click()
  await expect(series).toHaveCount(0)
  // 检查完整顺序，避免仅看首尾而漏掉中间批次。
  await expect.poll(() => input.evaluate((element: HTMLTextAreaElement) => {
    const lines = element.value.split('\n')
    return lines.length === 10000 && lines.every((value, index) => value === String(index + 1))
  })).toBe(true)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expectCount(panel, 10000)
  await expect(input).toHaveValue('')

  await input.fill('超限时必须保留的草稿')
  await panel.getByRole('button', { name: '生成序列…', exact: true }).click()
  await series.getByRole('textbox', { name: '结束数值（范围界限）', exact: true }).fill('10001')
  await series.getByRole('button', { name: '生成预览', exact: true }).click()
  await expect(series.getByRole('status')).toContainText('请减少范围、数量或单条文本后重试')
  await expect(series.getByRole('button', { name: '追加至输入框', exact: true })).toBeDisabled()
  await expect(series.getByRole('textbox', { name: '序列预览内容', exact: true })).toHaveCount(0)
  await series.getByRole('button', { name: '取消', exact: true }).click()
  await expect(series).toHaveCount(0)
  await expect(input).toHaveValue('超限时必须保留的草稿')
  await expectCount(panel, 10000)
  expect(persistentRequests).toEqual([])
})