import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('mixed libraries retain own content, recursive scope and four-level navigation without redrawing on return', async ({ page }) => {
  const { data } = await openCategories(page, { groups: [
    { id: 1, name: '普通库', categoryId: 1, contentMode: 'direct' },
    { id: 10, name: '混合课程库', categoryId: 1, contentMode: 'mixed', itemCount: 1, enabledCount: 1, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 3, aggregateEnabledCount: 3 },
    { id: 11, name: '第二层容器', categoryId: 1, parentGroupId: 10, contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 },
    { id: 12, name: '第三层混合库', categoryId: 1, parentGroupId: 11, contentMode: 'mixed', itemCount: 1, enabledCount: 1, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 },
    { id: 13, name: '第四层内容库', categoryId: 1, parentGroupId: 12, contentMode: 'direct', itemCount: 1, enabledCount: 1 },
  ] })
  const draws: Array<{ source: { kind: string; groupId?: number; groupIds?: number[] }; target: string }> = []
  const generations: Array<{ source: { groupId: number; version: number; contentScope: string; selectionPath: { version: number; steps: Array<{ groupId: number }> } } }> = []
  const item = (groupId: number) => ({ id: groupId * 100, groupId, itemType: 'text', title: null, value: `来自第 ${groupId} 库的素材`, tags: [], enabled: true, weight: 1, revision: 1, assetCount: 0, createdAt: '2026-11-15 10:00:00', updatedAt: '2026-11-15 10:00:00' })
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const request = route.request().postDataJSON() as typeof draws[number] & { count: number }
    draws.push(request)
    const node = data.groups.find((group) => request.source.kind === 'library' ? group.parentGroupId === request.source.groupId : request.source.groupIds?.includes(group.id))!
    await route.fulfill({ json: { nodes: [node], meta: { target: request.target, candidateCount: 1, rng: 'crypto', poolHash: `pool-${node.id}` } } })
  })
  await page.route('**/api/load_material_page', async (route) => {
    const { groupId } = route.request().postDataJSON() as { groupId: number }
    await route.fulfill({ json: { items: [item(groupId)], total: 1, limit: 200, offset: 0, hasMore: false } })
  })
  await page.route('**/api/generate_random_selection', async (route) => {
    const request = route.request().postDataJSON() as typeof generations[number]
    generations.push(request)
    const entry = item(request.source.groupId)
    await route.fulfill({ json: { selections: [{ id: entry.id, groupId: entry.groupId, uniqueKey: `item:${entry.id}`, value: entry.value, weight: 1, item: entry, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }], meta: { generatedAt: '2026-11-15T10:00:00Z', engine: 'server', candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1 } } })
  })
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: generations.length } }))
  await page.route('**/api/pick_background_asset', (route) => route.fulfill({ json: null }))
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await picker.locator('.category-outline-label').filter({ hasText: /^工作$/ }).filter({ visible: true }).click()
  await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
  await picker.locator('.generator-source-group').filter({ has: page.getByText('混合课程库', { exact: true }) }).click()
  await picker.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(picker).toBeHidden()
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 混合课程库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  const back = () => stage.getByRole('button', { name: '返回上一级', exact: true }).click()
  await stage.getByRole('button', { name: /^本库素材 · 1 条$/ }).click()
  await stage.getByTestId('generation-submit').click()
  await expect.poll(() => generations.length).toBe(1)
  expect(generations[0].source).toMatchObject({ groupId: 10, version: 2, contentScope: 'self' })
  await expect(stage.getByText('来自第 10 库的素材', { exact: true })).toBeVisible()
  await back()
  await stage.getByRole('button', { name: /^本库及全部子库 · 3 条$/ }).click()
  await stage.getByTestId('generation-submit').click()
  await expect.poll(() => generations.length).toBe(2)
  expect(generations[1].source).toMatchObject({ groupId: 10, version: 2, contentScope: 'subtree' })
  await back()
  expect(draws).toHaveLength(1)
  await stage.getByRole('button', { name: /^本库素材 · 1 条$/ }).click()
  await expect(stage.getByTestId('generation-results')).toHaveCount(0)
  await back()

  for (const name of ['第二层容器', '第三层混合库', '第四层内容库']) {
    await stage.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
    await stage.getByTestId('generation-submit').click()
    await stage.getByRole('button', { name: `打开 ${name} 的生成设置`, exact: true }).click()
    await expect(stage.getByLabel('当前生成路径', { exact: true })).toContainText(name)
  }
  await stage.getByTestId('generation-submit').click()
  await expect.poll(() => generations.length).toBe(3)
  expect(generations[2].source.selectionPath.version).toBe(2)
  expect(generations[2].source.selectionPath.steps.map((step) => step.groupId)).toEqual([10, 11, 12, 13])
  await expect(stage.getByText('来自第 13 库的素材', { exact: true })).toBeVisible()
  const drawsBeforeReturn = draws.length
  for (const name of ['第四层内容库', '第三层混合库', '第二层容器']) {
    await back()
    await expect(stage.getByRole('button', { name: `打开 ${name} 的生成设置`, exact: true })).toBeVisible()
    expect(draws).toHaveLength(drawsBeforeReturn)
    expect(generations).toHaveLength(3)
  }
})