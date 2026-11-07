import { expect, test, type Page } from '@playwright/test'
import type { GenerationHistory, GenerationRuleSnapshot } from '../../src/modules/appSupport'
import type { GenerationPreset } from '../../src/modules/generationSource'
import { openCategories } from './material-category-fixture'

async function reuseHistory(page: Page, groupId: number, snapshot?: Partial<GenerationRuleSnapshot>) {
  const state = await openCategories(page)
  const entry = { id: 91, revision: 1, groupId, groupName: '保存的来源', sourceLabel: '保存的来源', countRequested: 100,
    allowRepeat: true, outputFormat: 'lines', includeIndex: true, hasMedia: false,
    resultPreview: '历史素材', resultLength: 4, createdAt: '2026-11-05 10:00:00',
    ruleSnapshot: { countRequested: 100, allowRepeat: true, outputFormat: 'lines', includeIndex: true,
      groupId, sourceScope: { kind: 'group', categoryId: 1, groupId }, ...snapshot },
  } as GenerationHistory
  ;(state.data.history as GenerationHistory[]).push(entry)
  state.data.historyPage.total = 1
  await page.route('**/api/load_history_page', route => route.fulfill({ json: { items: [entry], total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.route('**/api/load_history_detail', route => route.fulfill({ json: { text: entry.resultPreview, payload: null, assets: [] } }))
  const generationRequests: unknown[] = []
  await page.route('**/api/generate_random_selection', route => { generationRequests.push(route.request().postDataJSON()); return route.fulfill({ json: {} }) })
  await page.reload()
  await expect(page.locator('.material-library-page')).toBeVisible()
  const navigation = page.locator('[data-workspace-module="history"]').filter({ visible: true })
  if (!await navigation.count()) await page.locator('.module-nav-more-toggle, .mobile-nav [data-mobile-tab-value="more"]').filter({ visible: true }).first().click()
  await page.locator('[data-workspace-module="history"]').or(page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^历史 / })).filter({ visible: true }).first().click()
  await page.locator('[data-history-id="91"]').getByRole('button', { name: '更多历史操作', exact: true }).click()
  await page.getByRole('menuitem', { name: '复用规则', exact: true }).click()
  return { state, generationRequests }
}

test('deleted saved sources are rejected without changing the current source or generating', async ({ page }) => {
  const { state, generationRequests } = await reuseHistory(page, 99)
  await expect(page.getByText('来源已失效或包含不支持的筛选，未应用规则，请重新选择生成范围', { exact: true })).toBeVisible()
  expect(state.settingsWrites.filter((settings) => Object.hasOwn(settings, 'generationSourceScope'))).toEqual([])
  expect(generationRequests).toEqual([])
})

test('the shared saved-rule path restores count, repeat, seed and exclusion controls on desktop and mobile', async ({ page }) => {
  await reuseHistory(page, 1, { randomSeed: 'complete-rule-seed', randomWeightMode: 'equal', excludePreviousResult: true, randomExcludeScope: 'both' })
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await expect(settings.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('100')
  await expect(settings.getByRole('checkbox', { name: '允许重复', exact: true })).toBeChecked()
  await page.getByRole('button', { name: '更多规则', exact: true }).filter({ visible: true }).first().click()
  await expect(page.getByRole('textbox', { name: '固定随机种子', exact: true }).filter({ visible: true })).toHaveValue('complete-rule-seed')
  await expect(page.getByRole('checkbox', { name: '排除上次结果', exact: true }).filter({ visible: true })).toBeChecked()
})

test('complete preset UI saves advanced rules and restores them after controls change', async ({ page }) => {
  const { state } = await reuseHistory(page, 1)
  const saved: Array<{ ruleSnapshot: GenerationRuleSnapshot }> = []
  await page.route('**/api/save_preset', async (route) => {
    const payload = route.request().postDataJSON() as GenerationPreset & { ruleSnapshot: GenerationRuleSnapshot }
    saved.push(payload)
    ;(state.data.presets as GenerationPreset[]).push({ ...payload, id: 9, createdAt: '2026-11-07 10:00:00', updatedAt: '2026-11-07 10:00:00' })
    await route.fulfill({ json: { presetId: 9, message: '完整预设已保存', data: state.data } })
  })
  await page.getByRole('button', { name: '更多规则', exact: true }).filter({ visible: true }).first().click()
  await page.getByTestId('generation-advanced-toggle').filter({ visible: true }).click()
  const seed = page.getByRole('textbox', { name: '固定随机种子', exact: true }).filter({ visible: true })
  const weight = page.getByRole('combobox', { name: '权重模式', exact: true }).filter({ visible: true })
  const excluded = page.getByRole('checkbox', { name: '排除上次结果', exact: true }).filter({ visible: true })
  const exclusionScope = page.getByRole('combobox', { name: '排除范围', exact: true }).filter({ visible: true })
  const presets = page.getByRole('combobox', { name: '规则预设', exact: true }).filter({ visible: true })
  await seed.fill('preset-ui-seed')
  await seed.press('Tab')
  await weight.selectOption('equal')
  await excluded.check()
  await exclusionScope.selectOption('both')
  const name = page.getByRole('textbox', { name: '预设名称', exact: true }).filter({ visible: true })
  await name.fill('完整规则预设')
  await name.press('Tab')
  await page.getByRole('button', { name: '保存预设', exact: true }).filter({ visible: true }).click()
  await expect(page.getByText('完整预设已保存', { exact: true })).toBeVisible()
  expect(saved).toHaveLength(1)
  expect(saved[0].ruleSnapshot).toMatchObject({ countRequested: 100, allowRepeat: true,
    randomSeed: 'preset-ui-seed', randomWeightMode: 'equal', excludePreviousResult: true, randomExcludeScope: 'both',
    sourceScope: { kind: 'group', groupId: 1, categoryId: 1 } })
  await seed.fill('changed-seed')
  await seed.press('Tab')
  await weight.selectOption('item')
  await exclusionScope.selectOption('itemId')
  await excluded.uncheck()
  await presets.selectOption('')
  await presets.selectOption('9')
  await expect(seed).toHaveValue('preset-ui-seed')
  await expect(weight).toHaveValue('equal')
  await expect(excluded).toBeChecked()
  await expect(exclusionScope).toHaveValue('both')
  await expect(page.getByText('已应用规则预设：完整规则预设', { exact: true })).toBeVisible()
})