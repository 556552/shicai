import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('simulation retains zero-hit candidates and keeps cumulative history outside probability claims', async ({ page, isMobile }) => {
  const fixture = await openCategories(page, { settings: { generationSourceScope: { kind: 'group', categoryId: 1, groupId: 1 } } })
  const items = [
    { ...fixture.data.items[0], value: '常见候选', weight: 1_000_000, contentHash: 'common' },
    { ...fixture.data.items[0], id: 2, value: '稀有候选', weight: 0.001, contentHash: 'rare' },
  ]
  await page.route('**/api/load_items_for_groups', route => route.fulfill({ json: items }))
  await page.route('**/api/load_random_stats', route => route.fulfill({ json: items.map(item => ({ ...item, itemId: item.id,
    uniqueKey: item.contentHash, hitCount: 100, missRounds: 0, lastHitHistoryId: 1, lastHitAt: null, updatedAt: null })) }))
  await page.locator(isMobile ? '.mobile-nav [data-mobile-tab-value="generator"]' : '[data-workspace-module="generator"]').click()
  await page.getByRole('dialog', { name: '选择生成范围', exact: true }).getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '更多规则', exact: true }).filter({ visible: true }).first().click()
  await page.getByTestId('generation-advanced-toggle').filter({ visible: true }).click()
  const stats = page.locator('.random-diagnostic-panel').filter({ has: page.getByText('随机统计', { exact: true }) }).filter({ visible: true })
  const diagnostics = page.locator('.fairness-analysis-panel').filter({ visible: true })
  await stats.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(diagnostics).toContainText('展示 2 条累计统计')
  await expect(diagnostics).toContainText('尚未模拟')
  await expect(diagnostics).not.toContainText('高权重但实际命中偏低')
  const seed = page.getByRole('textbox', { name: '固定随机种子', exact: true }).filter({ visible: true })
  await seed.fill('zero-hit-report'); await seed.press('Tab')
  const simulation = page.locator('.random-diagnostic-panel').filter({ has: page.getByText('单抽概率模拟', { exact: true }) }).filter({ visible: true })
  await simulation.getByRole('button', { name: '1,000', exact: true }).click()
  await expect(simulation).toContainText('1000 次单抽')
  await expect(simulation.locator('.random-table-row')).toHaveCount(2)
  const rare = simulation.locator('.random-table-row').filter({ hasText: '稀有候选' })
  await expect(rare.locator('span').first()).toHaveText('0.00%')
  await expect(diagnostics).toContainText('完整有效候选池，包含零命中项')
  await page.getByRole('combobox', { name: '权重模式', exact: true }).filter({ visible: true }).selectOption('equal')
  await expect(rare.locator('span').nth(1)).toHaveText('0.00%')
  await expect(simulation).toContainText('更改配置后请重新模拟')
  await seed.fill(''); await seed.press('Tab')
  await simulation.getByRole('button', { name: '1,000', exact: true }).click()
  await expect(page.getByText(/复现种子：simulation:/).filter({ visible: true }).first()).toBeVisible()
})