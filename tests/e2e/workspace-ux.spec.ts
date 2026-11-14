import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { emptyClipboardState } from '../../src/modules/clipboardState'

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

async function applyCategory(picker: Locator) {
  await picker.locator('.category-outline-label').filter({ hasText: /^工作$/ }).filter({ visible: true }).click()
  // 当前目录按真实节点多选；显式选当前大类的顶层库，不把子类或模块混入会话。
  await picker.getByRole('button', { name: '清空已选范围', exact: true }).click()
  for (const group of groups.filter((entry) => entry.parentGroupId == null)) {
    await picker.locator('[data-generation-node-level="library"] .generator-source-group').filter({ hasText: group.name }).check()
  }
  await picker.getByRole('button', { name: '应用范围', exact: true }).click()
  await expect(picker).toBeHidden()
}

async function prepareSession(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
  const state = await openCategories(page, { groups })
  const draws: Array<Record<string, unknown>> = []
  await page.route('**/api/generate_material_node_selection', async (route) => {
    const request = route.request().postDataJSON() as { target: string; source: { kind?: string; categoryId?: number | null; groupId?: number; groupIds?: number[]; contentMode?: string }; candidateIds?: number[]; count: number; allowRepeat?: boolean; seed?: string }
    draws.push(request)
    const candidates = state.data.groups.filter((group) => request.target === 'module'
      ? group.parentGroupId === request.source.groupId
      : group.parentGroupId == null && (request.source.kind === 'selection' ? request.source.groupIds?.includes(group.id) : group.categoryId === request.source.categoryId) && (!request.source.contentMode || request.source.contentMode === 'all' || group.contentMode === request.source.contentMode))
      .filter((group) => request.candidateIds === undefined || request.candidateIds.includes(group.id))
      .sort((left, right) => Number(right.contentMode === 'modules') - Number(left.contentMode === 'modules') || left.id - right.id)
    if (!candidates.length || !request.allowRepeat && request.count > candidates.length) return route.fulfill({ status: 422, json: { error: '当前候选不足，请调整生成范围或数量' } })
    const nodes = Array.from({ length: request.count }, (_, index) => candidates[index % candidates.length])
    await route.fulfill({ json: { nodes,
      meta: { target: request.target, candidateCount: candidates.length, seed: request.seed, poolHash: 'session-pool', rng: request.seed ? 'seeded' : 'crypto' } } })
  })
  await navigate(page, 'generator', mobile)
  await expect(page.getByRole('radio', { name: '分类逐层生成', exact: true })).toHaveCount(0)
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  // 统一入口的范围标签在窄屏也要能完整读到。
  for (const name of ['素材库', '智能集合']) {
    const label = picker.getByRole('radio', { name, exact: true }).locator('span').last()
    const measure = await label.evaluate((node) => ({ visible: node.clientWidth, content: node.scrollWidth }))
    expect(measure.content).toBeLessThanOrEqual(measure.visible + 1)
  }
  await applyCategory(picker)
  const workspace = page.getByRole('region', { name: '分类逐层生成', exact: true })
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('2')
  await workspace.getByText('高级随机设置', { exact: true }).click()
  await workspace.getByRole('textbox', { name: '素材库固定种子', exact: true }).fill('workspace-session')
  if (process.env.WORKSPACE_UX_VISUAL_CHECK) await page.screenshot({ path: `/tmp/random-studio-workspace-${mobile ? 'mobile' : 'desktop'}.png` })
  expect(draws).toHaveLength(0)
  await workspace.getByTestId('generation-submit').click()
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(2)
  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  const results = page.getByRole('dialog', { name: '素材库抽取结果', exact: true })
  await expect(results.locator('[data-generation-library-id]')).toHaveCount(2)
  expect(draws).toHaveLength(1)
  await results.getByRole('button', { name: '返回当前生成设置', exact: true }).click()
  await expect(results).toBeHidden()
  return { workspace, results, draws }
}

async function expectSession(page: Page, workspace: ReturnType<Page['getByRole']>, results: ReturnType<Page['getByRole']>, draws: unknown[]) {
  await expect(workspace.getByRole('spinbutton', { name: '生成数量', exact: true })).toHaveValue('2')
  const seed = workspace.getByRole('textbox', { name: '素材库固定种子', exact: true })
  if (!await seed.isVisible()) await workspace.getByText('高级随机设置', { exact: true }).click()
  await expect(seed).toHaveValue('workspace-session')
  await workspace.getByRole('button', { name: '选择生成范围', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(picker.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  for (const group of groups.filter((entry) => entry.parentGroupId == null)) {
    await expect(picker.locator('.generator-source-group').filter({ has: page.getByText(group.name, { exact: true }) })).toBeChecked()
  }
  await expect(picker.locator('.generator-source-summary')).toContainText('已选 3 个大素材库')
  await page.keyboard.press('Escape')
  await workspace.getByRole('button', { name: '展开生成结果', exact: true }).click()
  await expect(results).toContainText('会话课程甲')
  await expect(results).toContainText('会话课程乙')
  expect(draws).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(results).toBeHidden()
  await expect(workspace.locator('[data-generation-library-id]')).toHaveCount(2)
}

for (const mobile of [false, true]) {
  test(`switching content and library ranges preserves settings and sampled libraries ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    const session = await prepareSession(page, mobile)
    const sourceButton = page.getByRole('button', { name: '选择生成范围', exact: true })
    await sourceButton.click()
    const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    await expect(picker.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
    await picker.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
    await picker.getByRole('radio').filter({ has: page.getByText('直接保存素材的普通库', { exact: true }) }).check()
    await picker.getByRole('button', { name: '应用范围', exact: true }).click()
    await expect(session.workspace).toBeHidden()
    // 隐藏的节点工作区不得继续锁住焦点或阻止普通生成的弹层。
    await sourceButton.click()
    await expect(picker).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker).toBeHidden()
    await expect(sourceButton).toBeFocused()
    await sourceButton.click()
    await applyCategory(picker)
    await expectSession(page, session.workspace, session.results, session.draws)
  })

  test(`visiting material management and returning to generation preserves the current hierarchy session ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    const session = await prepareSession(page, mobile)
    await navigate(page, 'materials', mobile)
    await expect(session.workspace).toBeHidden()
    await expect(page.getByRole('dialog', { name: '素材库抽取结果', exact: true })).toHaveCount(0)
    await navigate(page, 'generator', mobile)
    const picker = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    await picker.getByRole('button', { name: '取消', exact: true }).click()
    await expect(picker).toBeHidden()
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
  await applyCategory(page.getByRole('dialog', { name: '选择生成范围', exact: true }))
  const retry = page.getByRole('button', { name: '重试加载分类逐层生成', exact: true })
  await expect(retry).toBeVisible()
  expect(failures).toBeGreaterThan(0)
  blocked = false
  await retry.click()
  await expect(page.getByRole('region', { name: '分类逐层生成', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '分类逐层生成', exact: true }).getByTestId('generation-submit')).toBeEnabled()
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
  const { workspace } = await prepareSession(page, false)
  await workspace.getByRole('spinbutton', { name: '生成数量', exact: true }).fill('1')
  await workspace.locator('summary').filter({ hasText: /^素材库候选范围/ }).click()
  await workspace.getByRole('radio', { name: '指定候选', exact: true }).click()
  await workspace.getByRole('checkbox', { name: '会话课程甲', exact: true }).uncheck()
  await workspace.getByRole('checkbox', { name: '会话课程乙', exact: true }).uncheck()
  await workspace.getByTestId('generation-submit').click()
  await workspace.getByRole('button', { name: '打开 直接保存素材的普通库 的生成设置', exact: true }).click()
  const stage = page.getByRole('dialog', { name: '素材库生成', exact: true })
  const openPicker = stage.getByRole('button', { name: '选择 直接保存素材的普通库 的参与素材', exact: true })
  await openPicker.click()
  const failed = page.getByRole('dialog', { name: '素材选择暂时不可用', exact: true })
  await expect(failed).toContainText('素材选择暂时不可用')
  expect(failures).toBeGreaterThan(0)
  await failed.getByRole('button', { name: '返回抽取结果', exact: true }).click()
  await expect(failed).toBeHidden()
  await expect(stage.getByLabel('当前生成路径', { exact: true })).toContainText('直接保存素材的普通库')
  await expect(openPicker).toBeFocused()
  await openPicker.click()
  await expect(failed).toContainText('素材选择暂时不可用')
  blocked = false
  await failed.getByRole('button', { name: '重试加载素材选择', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: '取消', exact: true }).click()
  await expect(stage.getByLabel('当前生成路径', { exact: true })).toContainText('直接保存素材的普通库')
  await expect(page.locator('.app-error-fallback')).toHaveCount(0)
})

for (const feature of ['ClipboardWorkspaceFeature', 'ClipboardSaveDialog'] as const) {
  test(`a failed ${feature} download stays local and preserves pending clipboard drafts on retry`, async ({ page }) => {
    test.skip(process.env.E2E_DEV_SERVER !== '1', '使用 Vite 源码 URL 定向验证备用模块')
    let failures = 0
    let retries = 0
    let fullLoads = 0
    await page.route(`**/src/modules/${feature}.tsx*`, (route) => {
      if (new URL(route.request().url()).searchParams.has('retry')) { retries += 1; return route.continue() }
      failures += 1
      return route.abort('failed')
    })
    // 隔离原生剪贴板，故障注入不能读取运行测试的电脑内容。
    await page.addInitScript(() => {
      class TestClipboard extends EventTarget {
        async read() { return [] }
        async readText() { return '' }
      }
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: new TestClipboard() })
    })
    const clipboardGroups = [{ id: 1, name: '剪贴板目标库', categoryId: 1, displayConfig: {} }]
    await openCategories(page, { groups: clipboardGroups })
    const token = await page.evaluate(() => { const value = crypto.randomUUID(); document.documentElement.dataset.clipboardRecovery = value; return value })
    let state = emptyClipboardState()
    state.records = [{ id: 'pending', contentHash: 'pending', capturedAt: '2026-11-14T00:00:00Z', title: '待处理记录', plainText: '原始正文', text: '原始正文', status: 'pending', materialId: null, images: [], sourceLabel: '隔离测试' }]
    state.drafts = { pending: { title: '手工草稿', text: '恢复后仍保留的手工正文', tags: ['保留标签'] } }
    state.session = { ...state.session, selectedIds: ['pending'], targetGroupId: 1 }
    const limits = { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 2 * 1024 * 1024 }
    await page.route('**/api/load_clipboard_state', (route) => {
      const summaryOnly = route.request().postDataJSON()?.summaryOnly
      if (!summaryOnly) fullLoads += 1
      return route.fulfill({ json: summaryOnly
        ? { revision: 1, scope: 'lazy-recovery', captureEnabled: false, pendingCount: 1 }
        : { revision: 1, scope: 'lazy-recovery', state, conflict: false, limits } })
    })
    await page.route('**/api/save_clipboard_state', (route) => {
      state = route.request().postDataJSON()?.state ?? state
      return route.fulfill({ json: { revision: 1, scope: 'lazy-recovery', state, conflict: false, limits } })
    })
    const retry = page.getByRole('button', { name: feature === 'ClipboardWorkspaceFeature' ? '重试加载剪贴板' : '重试加载剪贴板整理窗口', exact: true })
    const clipboardButton = page.getByRole('button', { name: '读取并保存剪贴板内容', exact: true })
    if (feature === 'ClipboardSaveDialog') { await clipboardButton.focus(); await clipboardButton.click() }
    await expect(retry).toBeVisible()
    expect(failures).toBeGreaterThan(0)
    await expect(page.locator('.app-error-fallback')).toHaveCount(0)
    await expect(page.locator('.material-category-outline')).toBeVisible()
    if (feature === 'ClipboardSaveDialog') await expect.poll(() => fullLoads).toBeGreaterThan(0)
    const loadedBeforeRetry = fullLoads
    await retry.click()
    await expect.poll(() => retries).toBeGreaterThan(0)
    if (feature === 'ClipboardWorkspaceFeature') { await clipboardButton.focus(); await clipboardButton.click() }
    const dialog = page.getByRole('dialog', { name: '保存剪贴板内容', exact: true })
    await expect(dialog.locator('.clipboard-content-block')).toContainText('恢复后仍保留的手工正文')
    if (feature === 'ClipboardSaveDialog') expect(fullLoads).toBe(loadedBeforeRetry)
    expect(await page.evaluate(() => document.documentElement.dataset.clipboardRecovery)).toBe(token)
    await dialog.getByRole('button', { name: '稍后处理', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(clipboardButton).toBeFocused()
    await expect(page.locator('.material-category-outline')).toBeVisible()
    expect(state.drafts.pending.text).toBe('恢复后仍保留的手工正文')
  })
}