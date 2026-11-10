import { expect, test } from '@playwright/test'
import type { ReliableDraw, ReliableInput, ReliableSession } from '../../src/modules/reliableRandomClient'
import { openCategories } from './material-category-fixture'

test('reliable draw retries retain identity across switching and replay never consumes another round', async ({ page, isMobile }) => {
  await openCategories(page, { settings: { generationSourceScope: { kind: 'group', categoryId: 1, groupId: 1 } } })
  const initial: ReliableInput = { name: '已有会话', candidates: [{ id: '1', uniqueKey: '1', value: '已有候选' }], count: 1,
    allowRepeat: false, keyMode: 'id', maxWinsPerKey: 0, guarantee: { enabled: false, afterMisses: 10, targetKeys: [] } }
  const sessions: ReliableSession[] = [{ id: 1, name: initial.name, config: initial, closed: false, round: 0 }]
  const draws: ReliableDraw[] = []
  const createRequests: Array<{ requestId: string; input: ReliableInput }> = []
  const drawRequests: Array<{ sessionId: number; requestId: string }> = []
  const completed = new Map<string, ReliableDraw>()
  let listReads = 0
  let failedDraw = false
  await page.route('**/api/*reliable_random*', async route => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    const payload = route.request().postDataJSON() as Record<string, unknown>
    let response: unknown = {}
    if (command === 'list_reliable_random_sessions') { listReads += 1; response = { items: sessions, hasMore: false } }
    if (command === 'get_reliable_random_session') response = sessions.find(item => item.id === payload.id)
    if (command === 'create_reliable_random_session') {
      const request = payload as { requestId: string; input: ReliableInput }
      createRequests.push(request)
      if (createRequests.length === 1) {
        sessions.unshift({ id: 2, name: request.input.name, config: request.input, closed: false, round: 0 })
        return route.fulfill({ status: 503, json: { error: '创建响应丢失' } })
      }
      response = sessions[0]
    }
    if (command === 'draw_reliable_random') {
      const request = payload as { sessionId: number; requestId: string }
      drawRequests.push(request)
      let draw = completed.get(request.requestId)
      if (!draw) {
        const session = sessions.find(item => item.id === request.sessionId)!
        session.round += 1
        draw = { id: draws.length + 1, sessionId: session.id, round: session.round, guaranteed: true,
          createdAt: '2026-11-10T10:00:00Z', snapshotHash: 'fixture-hash', itemIds: ['1'], values: [`第${session.round}轮中奖`], selections: [session.config.candidates[0]] }
        completed.set(request.requestId, draw); draws.unshift(draw)
      }
      if (!failedDraw) { failedDraw = true; return route.fulfill({ status: 503, json: { error: '抽取响应丢失' } }) }
      response = draw
    }
    if (command === 'list_reliable_random_draws') response = { items: draws.filter(item => item.sessionId === payload.sessionId)
      .map(({ id, sessionId, round, guaranteed, createdAt, snapshotHash }) => ({ id, sessionId, round, guaranteed, createdAt, snapshotHash })), hasMore: false }
    if (command === 'replay_reliable_random_draw') response = { verified: true, draw: draws.find(item => item.id === payload.id) }
    if (command === 'close_reliable_random_session') { const session = sessions.find(item => item.id === payload.id)!; session.closed = true; response = session }
    await route.fulfill({ json: response })
  })
  const navigation = page.locator(isMobile ? '.mobile-nav [data-mobile-tab-value="generator"]' : '[data-workspace-module="generator"]')
  await navigation.click()
  await page.getByRole('dialog', { name: '选择生成范围', exact: true }).getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '更多规则', exact: true }).filter({ visible: true }).first().click()
  await page.getByTestId('generation-advanced-toggle').filter({ visible: true }).click()
  expect(listReads).toBe(0)
  const toggle = page.getByRole('button', { name: '严格抽奖与历史重演', exact: true }).filter({ visible: true })
  await toggle.click()
  const panel = page.getByRole('region', { name: '严格抽奖与历史重演', exact: true }).filter({ visible: true })
  await panel.getByRole('textbox', { name: '抽奖名称', exact: true }).fill('公共产品配置')
  await panel.getByRole('textbox', { name: '候选名单', exact: true }).fill('奖项 A\n奖项 B')
  await panel.getByRole('spinbutton', { name: '每个身份总命中上限', exact: true }).fill('0')
  await panel.getByRole('checkbox', { name: '启用强制必中', exact: true }).check()
  await panel.getByRole('spinbutton', { name: '必中轮数', exact: true }).fill('2')
  await panel.getByRole('textbox', { name: '必中目标身份', exact: true }).fill('1')
  await panel.getByRole('button', { name: '创建抽奖会话', exact: true }).click()
  await expect(panel.getByRole('alert')).toContainText('创建响应丢失')
  await toggle.click(); await toggle.click()
  await panel.getByRole('button', { name: '重试创建会话', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('会话已创建')
  expect(createRequests).toHaveLength(2)
  expect(createRequests[1]).toEqual(createRequests[0])
  expect(createRequests[0].input).toMatchObject({ maxWinsPerKey: 0, guarantee: { enabled: true, afterMisses: 2, targetKeys: ['1'] } })
  await panel.getByRole('button', { name: '抽取下一轮', exact: true }).click()
  await expect(panel.getByRole('alert')).toContainText('抽取响应丢失')
  const picker = panel.getByRole('combobox', { name: '选择抽奖会话', exact: true })
  await picker.selectOption('1')
  await expect(panel.locator('strong').filter({ hasText: '已有会话' })).toBeVisible()
  await picker.selectOption('2')
  await panel.getByRole('button', { name: '重试本次抽取', exact: true }).click()
  await expect(panel.getByRole('textbox', { name: '完整中奖结果', exact: true })).toHaveValue('第1轮中奖')
  expect(drawRequests[1]).toEqual(drawRequests[0])
  expect(draws).toHaveLength(1)
  await panel.getByRole('button', { name: '抽取下一轮', exact: true }).click()
  await expect(panel.getByText(/已完成 2 轮/)).toBeVisible()
  expect(drawRequests[2].requestId).not.toBe(drawRequests[0].requestId)
  await panel.getByRole('button', { name: '查看并重演第 1 轮', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('第 1 轮重演一致')
  await expect(panel.getByText(/已完成 2 轮/)).toBeVisible()
  await expect(panel.getByRole('textbox', { name: '完整中奖结果', exact: true })).toHaveValue('第1轮中奖')
  expect(drawRequests).toHaveLength(3)
  await panel.getByRole('button', { name: '关闭抽奖会话', exact: true }).click()
  await expect(panel.getByText(/已完成 2 轮.*已关闭/)).toBeVisible()
  await panel.getByRole('button', { name: '查看并重演第 1 轮', exact: true }).click()
  await expect(panel.getByRole('status')).toContainText('第 1 轮重演一致')
  expect(draws).toHaveLength(2)
})