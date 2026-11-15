import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function openMemoryManager(context: BrowserContext, page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  const loaded = page.waitForResponse('**/api/load_app_data')
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const data = await (await loaded).json()
  const candidates = [0, 1, 2].map((position) => ({
    cardId: position + 1, planId: position + 1, position, itemKey: `result:${position + 1}`,
    sourceItemId: 1, front: `正面 ${position + 1}`, answer: `答案 ${position + 1}`,
    hint: '', explanation: '', selected: position < 2, itemType: 'text', hasMedia: false, assets: [],
  }))
  const writes: Array<{ cards: Array<Record<string, unknown>>; historyId: number }> = []
  await context.route('**/api/load_memory_card_candidates', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(candidates) }))
  await context.route('**/api/save_generation_history', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }))
  await context.route('**/api/load_history_detail', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }))
  await context.route('**/api/sync_memory_cards', async (route) => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: '复习范围已保存', data }) })
  })
  await context.route('**/api/generate_random_selection', (route) => {
    const item = data.items[0]
    const selections = candidates.map(() => ({ id: item.id, groupId: item.groupId, uniqueKey: item.contentHash,
      value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }))
    const diagnostics = { inputCount: 1, effectiveCandidateCount: 1, uniqueCandidateCount: 1 }
    const poolSnapshot = { sampleSize: 1, truncatedCount: 0, totalEffectiveWeight: 1, items: [] }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ selections,
      values: selections.map((selection) => selection.value), itemIds: selections.map((selection) => selection.id),
      diagnostics, meta: { algorithm: 'fixture', generatedAt: '2026-10-27 10:00:00', engine: 'server', rng: 'seeded',
        allowRepeat: true, weightMode: 'item', fairnessMode: 'off', excludeScope: 'material', mixedMode: false,
        candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1, poolHash: 'memory-fixture',
        poolSnapshot, selectionPoolSnapshot: poolSnapshot, diagnostics } }) })
  })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()
  await page.getByTestId('generation-submit').click()
  const results = page.getByTestId('generation-results')
  await expect(results.locator('.media-result-box')).toBeVisible()
  await results.getByRole('button', { name: '更多结果操作', exact: true }).click()
  await page.getByRole('dialog', { name: '结果操作', exact: true }).getByRole('button', { name: /管理复习卡片/ }).click()
  const dialog = page.getByRole('dialog', { name: '管理原子记忆卡片', exact: true })
  await expect(dialog).toBeVisible()
  return { dialog, writes }
}

test('CMemoryCards retains each draft independently of the selected review range', async ({ context, page }) => {
  const { dialog, writes } = await openMemoryManager(context, page)
  await expect(dialog.getByRole('textbox', { name: '正面', exact: true })).toHaveCount(1)
  await dialog.getByRole('textbox', { name: '正面', exact: true }).fill('第一张草稿')
  await dialog.getByRole('button', { name: '编辑第 3 项', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: '选择第 3 项', exact: true })).not.toBeChecked()
  await dialog.getByRole('textbox', { name: '答案', exact: true }).fill('第三张草稿')
  await dialog.getByRole('button', { name: '编辑第 1 项', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: '正面', exact: true })).toHaveValue('第一张草稿')
  await dialog.getByRole('checkbox', { name: '选择第 1 项', exact: true }).uncheck()
  await expect(dialog.getByRole('button', { name: '编辑第 1 项', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('checkbox', { name: '选择第 3 项', exact: true }).check()
  await dialog.getByRole('button', { name: '编辑第 3 项', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: '答案', exact: true })).toHaveValue('第三张草稿')
  await dialog.getByRole('button', { name: '保存复习范围', exact: true }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ historyId: 1, cards: [
    { position: 1, front: '正面 2', answer: '答案 2', hint: '', explanation: '' },
    { position: 2, front: '正面 3', answer: '第三张草稿', hint: '', explanation: '' },
  ] })
  await expect(dialog).toBeHidden()
})

test('CMemoryCards blocks incomplete selected cards and resets removal confirmation after editing', async ({ context, page }) => {
  const { dialog, writes } = await openMemoryManager(context, page)
  const front = dialog.getByRole('textbox', { name: '正面', exact: true })
  const save = dialog.getByRole('button', { name: '保存复习范围', exact: true })
  await front.fill('  ')
  await expect(front).toHaveAttribute('aria-invalid', 'true')
  await expect(save).toBeDisabled()
  await front.fill('修复的正面')
  await expect(save).toBeEnabled()
  await dialog.getByRole('button', { name: '清空', exact: true }).click()
  await expect(save).toBeDisabled()
  await dialog.getByRole('button', { name: '移除本次复习卡片', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '确认移除本次全部复习卡片', exact: true })).toBeVisible()
  expect(writes).toHaveLength(0)
  // 编辑或重新选择后，之前的删除确认不能沿用到新的草稿状态。
  await front.fill('未勾选的草稿')
  await expect(dialog.getByRole('button', { name: '移除本次复习卡片', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '移除本次复习卡片', exact: true }).click()
  await dialog.getByRole('button', { name: '全选', exact: true }).click()
  await dialog.getByRole('button', { name: '清空', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '移除本次复习卡片', exact: true })).toBeVisible()
  expect(writes).toHaveLength(0)
  await dialog.getByRole('button', { name: '移除本次复习卡片', exact: true }).click()
  await dialog.getByRole('button', { name: '确认移除本次全部复习卡片', exact: true }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0]).toMatchObject({ historyId: 1, cards: [] })
  await expect(dialog).toBeHidden()
})

test('CMemoryCards follows content height and keeps narrow-screen actions outside body scrolling', async ({ context, page, hasTouch }, testInfo) => {
  const { dialog } = await openMemoryManager(context, page)
  const geometry = () => dialog.evaluate((root) => {
    const panel = root.querySelector<HTMLElement>('.memory-card-manager-dialog')!
    const header = root.querySelector<HTMLElement>('.memory-dialog-header')!
    const footer = root.querySelector<HTMLElement>('.memory-dialog-footer')!
    const fields = root.querySelector<HTMLElement>('.memory-card-fields')!
    const box = panel.getBoundingClientRect()
    return { width: box.width, height: box.height, header: header.getBoundingClientRect().height,
      footer: footer.getBoundingClientRect().height, actionGap: footer.getBoundingClientRect().top - fields.getBoundingClientRect().bottom,
      columns: getComputedStyle(fields).gridTemplateColumns.split(' ').length,
      rows: [...root.querySelectorAll('.memory-card-editor')].map((row) => row.getBoundingClientRect().height) }
  })
  // 触屏行保留 44px 控件、上下 10px 留白和 1px 分隔，不套用鼠标密度。
  const desktop = await geometry()
  expect(desktop).toMatchObject({ width: 920, header: 82, footer: hasTouch ? 76 : 68, columns: 2, rows: Array(3).fill(hasTouch ? 65 : 61) })
  expect(desktop.height).toBeLessThanOrEqual(860)
  expect(desktop.actionGap, 'short drafts keep save actions beside the content').toBeLessThanOrEqual(20)
  await page.screenshot({ path: testInfo.outputPath('CMemoryCards-desktop-1440.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await geometry()).columns).toBe(1)
  await page.screenshot({ path: testInfo.outputPath('CMemoryCards-mobile-390.png') })
  const body = dialog.locator('.memory-dialog-body')
  const footer = dialog.locator('.memory-dialog-footer')
  // 模拟用户拉高可调整的解析输入区，确认正文确实滚动时底部操作仍固定。
  await dialog.getByRole('textbox', { name: '解析', exact: true }).evaluate((element) => { element.style.height = '320px' })
  await expect.poll(() => body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  const beforeScroll = await footer.boundingBox()
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight })
  expect(await footer.boundingBox()).toEqual(beforeScroll)
  const issues = await dialog.evaluate((root) => {
    const panel = root.querySelector<HTMLElement>('.memory-card-manager-dialog')!
    const body = root.querySelector<HTMLElement>('.memory-dialog-body')!
    return [
      ...(panel.scrollWidth > panel.clientWidth + 1 ? ['panel horizontal overflow'] : []),
      ...(body.scrollWidth > body.clientWidth + 1 ? ['body horizontal overflow'] : []),
      ...(document.documentElement.scrollWidth > innerWidth + 1 ? ['page horizontal overflow'] : []),
      ...[...root.querySelectorAll<HTMLElement>('.memory-dialog-footer button')].flatMap((button) => {
        const box = button.getBoundingClientRect()
        return box.left < 0 || box.right > innerWidth || box.bottom > innerHeight ? ['footer action outside viewport'] : []
      }),
    ]
  })
  expect(issues).toEqual([])
  await footer.getByRole('button', { name: '保存复习范围', exact: true }).click({ trial: true })
  await footer.getByRole('button', { name: '取消', exact: true }).click({ trial: true })
})

test('CMemoryCards exposes edit actions on touch without hover', async ({ context, page, hasTouch }) => {
  test.skip(!hasTouch, '触屏入口使用移动设备项目验证')
  const { dialog } = await openMemoryManager(context, page)
  await page.setViewportSize({ width: 320, height: 844 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; document.documentElement.dataset.theme = 'dark' })
  const edit = dialog.getByRole('button', { name: '编辑第 3 项', exact: true })
  await expect(edit).toHaveCSS('opacity', '1')
  await expect.poll(() => edit.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(88)
  await edit.tap()
  await expect(edit).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByRole('textbox', { name: '正面', exact: true })).toHaveValue('正面 3')
})