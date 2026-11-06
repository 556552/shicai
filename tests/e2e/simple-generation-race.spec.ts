import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('applying temporary candidates cancels an unfinished library draw before it can replace or save the new workspace', async ({ page }) => {
  const state = await openCategories(page)
  const item = { ...state.data.items[0], value: '迟到的普通素材库生成结果' }
  let releaseDraw = () => {}
  const held = new Promise<void>((resolve) => { releaseDraw = resolve })
  let drawStarted = false
  let drawSettled = false
  let historyWrites = 0
  await page.route('**/api/generate_random_selection', async (route) => {
    drawStarted = true
    await held
    try {
      await route.fulfill({ json: {
        selections: [{ id: item.id, groupId: item.groupId, uniqueKey: `item:${item.id}`, value: item.value, weight: 1, item, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 }],
        meta: { generatedAt: '2026-11-06T15:00:00Z', engine: 'server', candidateCount: 1, uniqueCandidateCount: 1, sourceGroupCount: 1 },
      } })
    } catch (error) {
      // 修复后浏览器会主动取消旧请求；仅容忍这一已终止请求的响应写回。
      if (!route.request().failure()) throw error
    } finally { drawSettled = true }
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/api/save_generation_history')) historyWrites += 1
  })
  await page.route('**/api/save_generation_history', (route) => route.fulfill({ json: { historyId: 91 } }))
  try {
    const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
    await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
    const dialog = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByTestId('generation-count').fill('1')
    await page.getByTestId('generation-submit').click()
    await expect.poll(() => drawStarted).toBe(true)

    // 在旧请求仍在等待响应时切入临时来源，覆盖真实用户可以执行的来源入口。
    const source = page.getByRole('button', { name: '选择生成范围', exact: true })
    await source.click()
    await dialog.getByRole('radio', { name: '简单生成', exact: true }).click()
    const editor = dialog.getByRole('region', { name: '简单生成', exact: true })
    await editor.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('新的临时来源素材')
    await editor.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await dialog.getByRole('button', { name: '使用临时素材', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(source).toContainText('临时素材 · 1 条')
    releaseDraw()
    await expect.poll(() => drawSettled).toBe(true)
    await expect(page.getByTestId('generation-submit')).toBeEnabled()
    const results = page.getByTestId('generation-results')
    await expect(results).not.toContainText(item.value)
    expect(historyWrites).toBe(0)

    await page.getByTestId('generation-submit').click()
    await expect(results).toContainText('新的临时来源素材')
    await expect(results).not.toContainText(item.value)
    expect(historyWrites).toBe(0)
  } finally { releaseDraw() }
})