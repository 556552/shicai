import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('CSV export retains the original multiline temporary value after the next-generation template changes', async ({ page }) => {
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events)$/.test(command)) persistentRequests.push(command)
  })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('radio', { name: '复杂素材', exact: true }).click()
  const value = '原始第一行\n原始第二行'
  await panel.getByRole('textbox', { name: '临时复杂素材内容', exact: true }).fill(value)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expect(panel.getByText('暂存 1 条素材', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption('template')
  await settings.getByRole('textbox', { name: '输出模板', exact: true }).fill('旧模板:{内容}')
  await page.getByTestId('generation-submit').click()
  const results = page.getByTestId('generation-results')
  await expect(results).toContainText('原始第一行')
  await expect(results).toContainText('原始第二行')
  // 只修改下次生成的模板，不重新生成。CSV仍应来自本次抽中的单条完整素材。
  await settings.getByRole('textbox', { name: '输出模板', exact: true }).fill('新模板:{内容}')
  await results.getByRole('button', { name: '更多结果操作', exact: true }).click()
  await page.getByRole('dialog', { name: '结果操作', exact: true }).getByRole('button', { name: '导出结果', exact: true }).click()
  const exportDialog = page.getByRole('dialog', { name: '导出', exact: true })
  await exportDialog.getByRole('combobox', { name: '导出格式', exact: true }).selectOption('csv')
  const downloadPromise = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: '导出文件', exact: true }).click()
  const download = await downloadPromise
  const csv = await readFile((await download.path())!, 'utf8')
  expect(csv.replace(/^\uFEFF/, '')).toBe(`"结果"\r\n"${value}"`)
  expect(persistentRequests).toEqual([])
})

test('temporary generation keeps its last result after an excessive count and reproduces fixed-seed output through main controls', async ({ page }) => {
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    const command = new URL(request.url()).pathname
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events)$/.test(command)) persistentRequests.push(command)
  })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('甲素材\n乙素材\n丙素材')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  const results = page.getByTestId('generation-results')
  await settings.getByRole('checkbox', { name: '允许重复', exact: true }).uncheck()
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await page.getByRole('button', { name: '更多规则', exact: true }).filter({ visible: true }).first().click()
  const seed = page.getByRole('textbox', { name: '固定随机种子', exact: true }).filter({ visible: true })
  await seed.fill('temporary-fixed-seed')
  await seed.press('Tab')
  await page.getByRole('button', { name: '关闭检查器', exact: true }).filter({ visible: true }).first().click()
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true,
    value: async (text: string) => { (window as unknown as Record<string, unknown>).__temporaryRuleCopy = text },
  }))
  async function copy() {
    await results.getByRole('button', { name: '复制', exact: true }).click()
    const feedback = page.getByRole('dialog', { name: '已复制', exact: true })
    await expect(feedback).toBeVisible()
    const text = await page.evaluate(() => String((window as unknown as Record<string, unknown>).__temporaryRuleCopy ?? ''))
    await feedback.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(feedback).toHaveCount(0)
    return text
  }
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('3')
  await page.getByTestId('generation-submit').click()
  const first = await copy()
  expect(first.split('\n').sort()).toEqual(['丙素材', '乙素材', '甲素材'])
  await page.getByTestId('generation-submit').click()
  expect(await copy()).toBe(first)
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('4')
  await page.getByTestId('generation-submit').click()
  await expect(results.getByRole('alert')).toContainText('最多生成 3 条')
  expect(await copy()).toBe(first)
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材 · 3 条')
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('3')
  await page.getByTestId('generation-submit').click()
  await expect(results.getByRole('alert')).toHaveCount(0)
  expect(await copy()).toBe(first)
  const values = first.split('\n')
  for (const [format, expected] of [['space', values.join(' ')], ['tab', values.join('\t')], ['table', values.join('\n')]] as const) {
    await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption(format)
    await page.getByTestId('generation-submit').click()
    expect(await copy()).toBe(expected)
  }
  await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption('template')
  await settings.getByRole('textbox', { name: '输出模板', exact: true }).fill('{序号}|{内容}')
  await page.getByTestId('generation-submit').click()
  expect(await copy()).toBe(values.map((value, index) => `${index + 1}|${value}`).join('\n'))
  expect(persistentRequests).toEqual([])
})

test('an amplified temporary template fails locally before replacing the previous result', async ({ page }) => {
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events)$/.test(new URL(request.url()).pathname)) persistentRequests.push(request.url())
  })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  const value = `正文-${'字'.repeat(16 * 1024)}`
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(value)
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption('template')
  const template = settings.getByRole('textbox', { name: '输出模板', exact: true })
  await template.fill('有效:{内容}')
  await page.getByTestId('generation-submit').click()
  const results = page.getByTestId('generation-results')
  await expect(results).toContainText('正文-')
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true,
    value: async (text: string) => { (window as unknown as Record<string, unknown>).__temporaryBoundedCopy = text },
  }))
  await template.fill('{内容}'.repeat(1024))
  await page.getByTestId('generation-submit').click()
  await expect(results.getByRole('alert')).toContainText('生成结果过长')
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材 · 1 条')
  await results.getByRole('button', { name: '复制', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '已复制', exact: true })).toBeVisible()
  expect(await page.evaluate(() => String((window as unknown as Record<string, unknown>).__temporaryBoundedCopy ?? ''))).toBe(`有效:${value}`)
  expect(persistentRequests).toEqual([])
})

test('excessive empty-title substitutions fail locally and preserve the previous temporary result', async ({ page }) => {
  const persistentRequests: string[] = []
  page.on('request', (request) => {
    if (/\/api\/(?:add_items|add_complex_items|save_generation_history|generate_random_selection|append_feedback_events)$/.test(new URL(request.url()).pathname)) persistentRequests.push(request.url())
  })
  await openCategories(page)
  const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
  await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = dialog.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(Array.from({ length: 1000 }, (_, index) => `短素材-${index}`).join('\n'))
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await expect(panel.getByText('暂存 1000 条素材', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await settings.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true,
    value: async (text: string) => { (window as unknown as Record<string, unknown>).__temporaryOperationCopy = text },
  }))
  await page.getByTestId('generation-submit').click()
  const results = page.getByTestId('generation-results')
  await expect(results).toContainText('短素材-')
  async function copyResult() {
    await results.getByRole('button', { name: /^(?:已)?复制$/, exact: true }).click()
    const feedback = page.getByRole('dialog', { name: '已复制', exact: true })
    await expect(feedback).toBeVisible()
    const value = await page.evaluate(() => String((window as unknown as Record<string, unknown>).__temporaryOperationCopy ?? ''))
    await feedback.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(feedback).toHaveCount(0)
    return value
  }
  const previous = await copyResult()
  await settings.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1000')
  await settings.getByRole('combobox', { name: '输出格式', exact: true }).selectOption('template')
  await settings.getByRole('textbox', { name: '输出模板', exact: true }).fill('{标题}'.repeat(1000))
  await page.getByTestId('generation-submit').click()
  await expect(results.getByRole('alert')).toContainText('输出模板过于复杂')
  await expect(page.getByRole('button', { name: '选择生成范围', exact: true })).toContainText('临时素材 · 1000 条')
  expect(await copyResult()).toBe(previous)
  expect(persistentRequests).toEqual([])
})