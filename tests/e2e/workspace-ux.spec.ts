import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = [
  { id: 1, name: '直接保存素材的普通库', categoryId: 1, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 10, name: '会话课程甲', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 },
  { id: 11, name: '课程甲模块', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
  { id: 20, name: '会话课程乙', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 1, availableModuleCount: 1, aggregateItemCount: 2, aggregateEnabledCount: 2 },
  { id: 21, name: '课程乙模块', categoryId: 1, parentGroupId: 20, contentMode: 'direct' as const, itemCount: 2, enabledCount: 2 },
]

async function navigate(page: Page, module: 'materials' | 'generator', mobile: boolean) {
  if (mobile) await page.locator('.mobile-nav').getByRole('button', { name: module === 'generator' ? '生成' : '素材', exact: true }).click()
  else await page.locator(`.module-nav-${module}`).click()
}

async function prepareSession(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
  await openCategories(page, { groups })
  const draws: Array<Record<string, unknown>> = []
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const request = route.request().postDataJSON() as { target: string; count: number; seed?: string }
    draws.push(request)
    await route.fulfill({ json: { nodes: [groups[1], groups[3]],
      meta: { target: request.target, candidateCount: 2, seed: request.seed, poolHash: 'session-pool', rng: 'seeded' } } })
  })
  await navigate(page, 'generator', mobile)
  // 标签必须能完整读到，不以辅助名称掩盖视觉截断。
  for (const name of ['素材内容', '分类逐层生成']) {
    const label = page.getByRole('radio', { name, exact: true }).locator('span')
    const measure = await label.evaluate((node) => ({ visible: node.clientWidth, content: node.scrollWidth }))
    expect(measure.content).toBeLessThanOrEqual(measure.visible + 1)
    if (process.env.WORKSPACE_UX_VISUAL_CHECK) console.log(`${mobile ? 'mobile' : 'desktop'} ${name}: ${JSON.stringify(measure)}`)
  }
  await page.getByRole('radio', { name: '分类逐层生成', exact: true }).click()
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await workspace.getByRole('combobox', { name: '逐层生成素材库形式', exact: true }).selectOption('modules')
  await workspace.getByRole('spinbutton', { name: '抽取素材库数量', exact: true }).fill('2')
  await workspace.getByText('高级随机设置', { exact: true }).click()
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('workspace-session')
  await workspace.getByRole('checkbox', { name: '包含子分类', exact: true }).uncheck()
  if (process.env.WORKSPACE_UX_VISUAL_CHECK) await page.screenshot({ path: `/tmp/random-studio-workspace-${mobile ? 'mobile' : 'desktop'}.png` })
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  const results = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await expect(results).toBeVisible()
  await expect(results.locator('[data-generation-library-id]')).toHaveCount(2)
  await results.getByRole('button', { name: '返回生成设置', exact: true }).click()
  await expect(results).toBeHidden()
  return { workspace, results, draws }
}

async function expectSession(page: Page, workspace: ReturnType<Page['getByRole']>, results: ReturnType<Page['getByRole']>, draws: unknown[]) {
  await expect(workspace.getByRole('spinbutton', { name: '抽取素材库数量', exact: true })).toHaveValue('2')
  await expect(workspace.getByRole('textbox', { name: '素材库固定种子', exact: true })).toHaveValue('workspace-session')
  await expect(workspace.getByRole('checkbox', { name: '包含子分类', exact: true })).not.toBeChecked()
  await workspace.getByRole('button', { name: /查看上次素材库结果/ }).click()
  await expect(results).toContainText('会话课程甲')
  await expect(results).toContainText('会话课程乙')
  expect(draws).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(results).toBeHidden()
}

for (const mobile of [false, true]) {
  test(`switching content and hierarchical modes preserves settings and sampled libraries ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    const session = await prepareSession(page, mobile)
    await page.getByRole('radio', { name: '素材内容', exact: true }).click()
    await expect(session.workspace).toBeHidden()
    // 隐藏的层级工作区不得继续锁住焦点或阻止普通生成的弹层。
    const sourceButton = page.getByRole('button', { name: '选择生成范围', exact: true })
    await sourceButton.click()
    const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    await expect(picker).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker).toBeHidden()
    await expect(sourceButton).toBeFocused()
    await page.getByRole('radio', { name: '分类逐层生成', exact: true }).click()
    await expectSession(page, session.workspace, session.results, session.draws)
  })

  test(`visiting material management and returning to generation preserves the current hierarchy session ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    const session = await prepareSession(page, mobile)
    await navigate(page, 'materials', mobile)
    await expect(session.workspace).toBeHidden()
    await expect(page.getByRole('dialog', { name: '素材库抽取结果', exact: true })).toHaveCount(0)
    await navigate(page, 'generator', mobile)
    await expectSession(page, session.workspace, session.results, session.draws)
  })
}

test('hierarchy module load failure stays local and retries without resetting the workspace', async ({ page, isMobile }) => {
  test.skip(isMobile || process.env.E2E_DEV_SERVER !== '1', '源码模块网络故障使用桌面 Vite 验收')
  let blocked = true
  let failures = 0
  await page.route('**/src/modules/GenerationHierarchyWorkspace.tsx*', async (route) => {
    if (blocked && !new URL(route.request().url()).searchParams.has('retry')) { failures++; await route.abort('failed') }
    else await route.continue()
  })
  await openCategories(page, { groups })
  await navigate(page, 'generator', false)
  await page.getByRole('radio', { name: '分类逐层生成', exact: true }).click()
  const retry = page.getByRole('button', { name: '重试加载分类逐层生成', exact: true })
  await expect(retry).toBeVisible()
  expect(failures).toBeGreaterThan(0)
  blocked = false
  await retry.click()
  await expect(page.getByRole('region', { name: '分类逐层生成', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '随机抽取素材库', exact: true })).toBeEnabled()
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
})

test('material picker module load failure preserves results, closes and retries locally', async ({ page, isMobile }) => {
  test.skip(isMobile || process.env.E2E_DEV_SERVER !== '1', '源码模块网络故障使用桌面 Vite 验收')
  let blocked = true
  let failures = 0
  await page.route('**/src/modules/GenerationItemScopeDialog.tsx*', async (route) => {
    if (blocked && !new URL(route.request().url()).searchParams.has('retry')) { failures++; await route.abort('failed') }
    else await route.continue()
  })
  const { workspace, results } = await prepareSession(page, false)
  await page.route('**/api/generate_material_node_selection', (route) => route.fulfill({ json: {
    nodes: [groups[0]], meta: { target: 'library', candidateCount: 1, poolHash: 'ordinary-pool', rng: 'crypto' },
  } }))
  await workspace.getByRole('combobox', { name: '逐层生成素材库形式', exact: true }).selectOption('direct')
  await workspace.getByRole('spinbutton', { name: '抽取素材库数量', exact: true }).fill('1')
  await workspace.getByRole('button', { name: '随机抽取素材库', exact: true }).click()
  const openPicker = results.getByRole('button', { name: '选择 直接保存素材的普通库 的参与素材', exact: true })
  await openPicker.click()
  const failed = page.getByRole('dialog', { name: '素材选择暂时不可用', exact: true })
  await expect(failed).toContainText('素材选择暂时不可用')
  expect(failures).toBeGreaterThan(0)
  await failed.getByRole('button', { name: '返回抽取结果', exact: true }).click()
  await expect(failed).toBeHidden()
  await expect(results).toContainText('直接保存素材的普通库')
  await expect(openPicker).toBeFocused()
  await openPicker.click()
  await expect(failed).toContainText('素材选择暂时不可用')
  blocked = false
  await failed.getByRole('button', { name: '重试加载素材选择', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: '取消', exact: true }).click()
  await expect(results).toContainText('直接保存素材的普通库')
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
})