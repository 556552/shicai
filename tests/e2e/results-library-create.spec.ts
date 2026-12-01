import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import { dismissGenerationNavigationScope } from './generation-navigation-scope'

async function openResults(context: BrowserContext, page: Page, values = ['春风', '晚霞'], format?: string) {
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const loaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const data = await (await loaded).json()
  await page.route('**/api/save_app_settings', async (route) => {
    const payload = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(data.settings, payload.settings)
    await route.fulfill({ json: data })
  })
  const creates: Array<Record<string, unknown>> = []
  const saves: Array<Record<string, unknown>> = []
  const failures = { create: false, save: false }
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 1, data } }))
  await page.route('**/api/load_history_detail', (route) => route.fulfill({ json: { text: '', payload: null, assets: [] } }))
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as Record<string, unknown>
    creates.push(payload)
    if (failures.create) {
      failures.create = false
      return route.fulfill({ status: 503, json: { error: '创建暂时失败' } })
    }
    data.groups.push({ ...data.groups[0], id: 100, name: payload.name, itemCount: 0, enabledCount: 0 })
    data.activeGroupId = 100
    await route.fulfill({ json: { groupId: 100, message: '素材库已创建', data } })
  })
  await page.route(/\/api\/(?:add_items|add_items_with_fields)$/, async (route) => {
    const payload = route.request().postDataJSON() as Record<string, unknown>
    saves.push(payload)
    if (failures.save) {
      failures.save = false
      return route.fulfill({ status: 503, json: { error: '结果保存暂时失败' } })
    }
    await route.fulfill({ json: { insertedCount: 2, message: '结果已保存', data } })
  })
  await page.route('**/api/generate_random_selection', (route) => {
    const selections = values.map((value, index) => {
      const item = { ...data.items[0], id: index + 1, value }
      return { id: item.id, groupId: item.groupId, uniqueKey: `${index}`, value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }
    })
    const diagnostics = { inputCount: 2, effectiveCandidateCount: 2, uniqueCandidateCount: 2 }
    const poolSnapshot = { sampleSize: 2, truncatedCount: 0, totalEffectiveWeight: 2, items: [] }
    return route.fulfill({ json: { selections, values: selections.map((selection) => selection.value), itemIds: [1, 2], diagnostics,
      meta: { algorithm: 'fixture', generatedAt: '2026-11-10 10:00:00', engine: 'server', rng: 'seeded', allowRepeat: true,
        weightMode: 'item', fairnessMode: 'off', excludeScope: 'material', mixedMode: false, candidateCount: 2,
        uniqueCandidateCount: 2, sourceGroupCount: 1, poolHash: 'result-library-fixture', poolSnapshot, selectionPoolSnapshot: poolSnapshot, diagnostics } } })
  })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()
  if (format) {
    await page.getByRole('combobox', { name: '输出格式', exact: true }).selectOption(format)
    await page.getByRole('checkbox', { name: '带序号', exact: true }).uncheck()
  }
  await page.getByTestId('generation-submit').click()
  const results = page.getByTestId('generation-results')
  for (const value of values) await expect(results).toContainText(value)
  return { creates, saves, failures, results }
}

async function openResultLibrary(page: Page, entry: 'menu' | 'editor' | 'feedback') {
  if (entry === 'feedback') {
    await page.getByRole('button', { name: '有启发', exact: true }).click()
    await page.getByRole('button', { name: '转为素材库', exact: true }).click()
  } else {
    await page.getByTestId('generation-results').getByRole('button', { name: '更多结果操作', exact: true }).click()
    await page.getByRole('dialog', { name: '结果操作', exact: true }).getByRole('button', { name: /查看原文与诊断/ }).click()
    const menu = page.getByRole('dialog', { name: '查看原文与诊断', exact: true })
    await menu.getByRole('button', { name: entry === 'editor' ? '编辑结果' : '创建素材库', exact: true }).click()
    if (entry === 'editor') await page.locator('.result-draft-panel').getByRole('button', { name: '创建素材库', exact: true }).click()
  }
  return page.getByRole('dialog', { name: '创建素材库', exact: true })
}

for (const entry of ['menu', 'editor', 'feedback'] as const) {
  test(`result library ${entry} entry confirms the name and cancels without creating`, async ({ context, page }) => {
    const { creates, saves, results } = await openResults(context, page)
    const dialog = await openResultLibrary(page, entry)
    const name = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
    await expect(name).toBeFocused()
    await name.fill('尚未提交的素材库')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(creates).toHaveLength(0)
    expect(saves).toHaveLength(0)
    // 编辑与反馈状态继续保留；从各入口重新打开仍走同一个创建流程。
    if (entry === 'feedback') await page.getByRole('button', { name: '转为素材库', exact: true }).click()
    else if (entry === 'editor') await page.locator('.result-draft-panel').getByRole('button', { name: '创建素材库', exact: true }).click()
    else await openResultLibrary(page, entry)
    await name.fill(`结果素材库 ${entry}`)
    await dialog.getByRole('button', { name: '创建并保存结果', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(creates).toEqual([expect.objectContaining({ name: `结果素材库 ${entry}` })])
    expect(saves).toEqual([expect.objectContaining({ groupId: 100, rawText: '春风\n晚霞' })])
    if (entry !== 'feedback') await expect(results).toContainText('春风')
  })
}

test('result library retries creation failures and reuses a created library after a save failure', async ({ context, page }) => {
  const { creates, saves, failures } = await openResults(context, page)
  const dialog = await openResultLibrary(page, 'menu')
  const name = dialog.getByRole('textbox', { name: '新素材库名称', exact: true })
  await name.fill('失败后重试的结果素材库')
  failures.create = true
  await dialog.getByRole('button', { name: '创建并保存结果', exact: true }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(name).toHaveValue('失败后重试的结果素材库')
  expect(creates).toHaveLength(1)
  expect(saves).toHaveLength(0)
  failures.save = true
  await dialog.getByRole('button', { name: '创建并保存结果', exact: true }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(name).toHaveAttribute('readonly', '')
  expect(creates).toHaveLength(2)
  expect(saves).toHaveLength(1)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  for (const [module, label] of [['materials', '素材库'], ['generator', '生成']]) {
    const desktop = page.locator(`.module-nav-${module}`)
    if (await desktop.isVisible()) await desktop.click()
    else await page.locator('.mobile-nav').getByRole('button', { name: label.replace('库', ''), exact: true }).click()
  }
  await dismissGenerationNavigationScope(page)
  await openResultLibrary(page, 'menu')
  await expect(name).toHaveValue('失败后重试的结果素材库')
  await expect(name).toHaveAttribute('readonly', '')
  await dialog.getByRole('button', { name: '继续保存结果', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(creates).toHaveLength(2)
  expect(saves).toEqual([
    expect.objectContaining({ groupId: 100, rawText: '春风\n晚霞' }),
    expect.objectContaining({ groupId: 100, rawText: '春风\n晚霞' }),
  ])
})

for (const [format, values] of [
  ['space', ['New York', 'Los Angeles']],
  ['comma', ['甲, 乙', '丙, 丁']],
  ['lines', ['第一段\n第二段', '另一条内容']],
] as const) {
  test(`result library preserves original item boundaries for ${format} output`, async ({ context, page }) => {
    const { saves } = await openResults(context, page, [...values], format)
    const dialog = await openResultLibrary(page, 'menu')
    await dialog.getByRole('button', { name: '创建并保存结果', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(saves).toEqual([expect.objectContaining(format === 'lines'
      ? { groupId: 100, entries: values.map(value => expect.objectContaining({ value })) }
      : { groupId: 100, rawText: values.join('\n') })])
  })
}