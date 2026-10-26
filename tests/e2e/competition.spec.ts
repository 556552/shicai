import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { generateCompetition, summarizeCompetition, type CompetitionInput, type CompetitionReport } from '../../shared/competition.mjs'

import { advanceCompetition, normalizeEvolutionConfig, type EvolutionConfig } from '../../shared/competitionEvolution.mjs'
import type { TrendRound } from '../../shared/competitionTrend.mjs'

const FIXTURE_DATE = '2026-10-24 10:00:00'
type Run = { id: number; createdAt: string; report: CompetitionReport }

function appData() {
  const item = { assetCount: 0, contentHash: 'competition-e2e', createdAt: FIXTURE_DATE, enabled: true, groupId: 1, id: 1, itemType: 'text', tags: [], title: null, updatedAt: FIXTURE_DATE, value: '竞争模拟测试素材', weight: 1 }
  return {
    activeGroupId: 1,
    categories: [{ createdAt: FIXTURE_DATE, groupCount: 1, id: 1, itemCount: 1, name: 'E2E', parentId: null, sortOrder: 0, updatedAt: FIXTURE_DATE }],
    dbConfig: { database: 'fixture', driver: 'sqlite', host: '', password: '', path: '/tmp/competition-e2e.sqlite3', port: 0, user: '' },
    groups: [{ categoryId: 1, createdAt: FIXTURE_DATE, displayConfig: null, enabledCount: 1, id: 1, itemCount: 1, name: 'E2E 素材库', sortOrder: 0, updatedAt: FIXTURE_DATE }],
    history: [], historyPage: { hasMore: false, limit: 100, offset: 0, total: 0 }, items: [item],
    materialPage: { hasMore: false, limit: 120, offset: 0, total: 1 },
    memory: { dayCounts: [], dueReviews: [], upcomingReviews: [], summary: { completionRate: 0, dueCount: 0, leechCount: 0, notificationDate: '', notificationText: '', overdueCount: 0, pendingCount: 0, recallRate: 0, reviewedCount: 0, shouldNotify: false, todayDueCount: 0, totalPlans: 0, totalReviews: 0 } },
    presets: [], quoteGroups: [{ createdAt: FIXTURE_DATE, id: 1, itemCount: 0, name: '默认语录库', updatedAt: FIXTURE_DATE }], quoteItems: [],
    settings: { autoDeduplicate: true, defaultAllowRepeat: true, defaultGroupId: 1, defaultOutputFormat: 'lines', includeIndex: true, language: 'zh-CN', memoryAutoAddHistory: false, memoryDesiredRetention: 0.9, memoryEnabled: true, memoryMaxDailyReviews: 50, memoryNotifyTime: '19:00', resultDensity: 'standard', resultDisplayMode: 'auto', theme: 'light' },
    status: { message: 'competition e2e fixture', ok: true }, tagStats: [],
  }
}

async function mockCompetitionApp(context: BrowserContext, trendPageSize = 30) {
  const data = appData()
  const runs = new Map<number, Run>()
  const receipts = new Map<string, number>()
  const cohortByRun = new Map<number, string>()
  const cohorts = new Map<string, { cohortId: string; latestRunId: number; revision: number; round: number; config: EvolutionConfig }>()
  let nextId = 1
  await context.route('**/api/*', async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()
    let body: unknown = {}
    if (command === 'access_status') body = { authenticated: true, required: false }
    if (command === 'load_app_data' || command === 'save_app_settings') body = data
    if (command === 'load_material_page') body = { ...data.materialPage, items: data.items }
    if (command === 'load_items_for_groups') body = data.items
    if (command === 'load_history_page') body = { ...data.historyPage, items: [] }
    if (['list_import_sessions', 'load_config_templates', 'list_auto_tag_rules'].includes(command ?? '')) body = []
    if (command === 'list_background_assets') body = { hasMore: false, items: [], limit: 80, offset: 0, summary: { disabledCount: 0, enabledCount: 0, total: 0, totalWeight: 0 }, total: 0 }
    if (command === 'load_feedback_state') body = { clearedAt: null, cursor: 0, events: [], hasMore: false, reset: false, settings: {}, settingsConfigured: false, version: 1 }
    if (command === 'load_learning_overview') body = { activeSession: null, dueReviews: [], recentSessions: [], skillStates: [], stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] } }
    if (command === 'load_tag_center') body = { tags: [], total: 0 }
    if (command === 'load_open_capabilities') body = { settings: { webhook: { enabled: false, events: [], secret: '', url: '' } } }
    if (command === 'load_workflow_launcher_state') body = { completedAt: null, dismissedAt: null, eligibleForFirstRun: false, instances: [], mode: 'first-run', onboardingVersion: 1 }
    if (command === 'list_competition_runs') {
      const payload = route.request().postDataJSON() as { limit?: number; beforeId?: number }
      const sorted = [...runs.values()].filter((run) => !payload.beforeId || run.id < payload.beforeId).sort((left, right) => right.id - left.id)
      body = { hasMore: sorted.length > (payload.limit ?? 20), items: sorted.slice(0, payload.limit ?? 20).map(({ id, createdAt, report }) => ({ id, createdAt, title: report.input.title, populationSize: report.populationSize, userTotal: report.userTotal, maxTotal: report.maxTotal, userRank: report.userRank, exact: report.exact })) }
    }
    if (command === 'create_competition_run') {
      const payload = route.request().postDataJSON() as { input: CompetitionInput; requestId: string }
      const previousId = receipts.get(payload.requestId)
      if (previousId) body = runs.get(previousId)
      else {
        const run = { id: nextId++, createdAt: '2026-10-24T02:00:00.000Z', report: generateCompetition(payload.input) }
        runs.set(run.id, run)
        receipts.set(payload.requestId, run.id)
        body = run
      }
    }
    if (command === 'load_competition_cohort') {
      const { runId } = route.request().postDataJSON() as { runId: number }
      const cohortId = cohortByRun.get(runId)
      body = cohortId ? cohorts.get(cohortId) : { cohortId: null, latestRunId: runId, revision: 1, round: 1, config: null }
    }
    if (command === 'load_competition_trend') {
      const payload = route.request().postDataJSON() as { runId: number; opponentId?: string; beforeRound?: number; limit?: number }
      const anchor = runs.get(payload.runId)!
      const cohortId = cohortByRun.get(anchor.id)
      const canonical = new Map<number, Run>()
      for (const run of runs.values()) if (run.id <= anchor.id && (cohortId ? cohortByRun.get(run.id) === cohortId : run.id === anchor.id)) canonical.set(run.report.evolution?.round ?? 1, run)
      const sorted = [...canonical.values()].sort((left, right) => (left.report.evolution?.round ?? 1) - (right.report.evolution?.round ?? 1))
      const project = ({ id, createdAt, report }: Run): TrendRound => ({
        runId: id, round: report.evolution?.round ?? 1, title: report.input.title, createdAt,
        userTotal: report.userTotal, userRank: report.userRank, rankInterval: report.rankInterval,
        maxTotal: report.maxTotal, exact: report.exact, populationSize: report.populationSize, sampleSize: report.sampleSize,
        sections: report.input.sections.map(({ id, name, maxScore, score }) => ({ id, name, maxScore, score })),
        ...(payload.opponentId ? { opponent: report.opponents.find((person) => person.id === payload.opponentId) } : {}),
      })
      const eligible = sorted.filter((run) => !payload.beforeRound || (run.report.evolution?.round ?? 1) < payload.beforeRound)
      const chosen = eligible.slice(-Math.min(payload.limit ?? 30, trendPageSize))
      body = { cohortId: cohortId ?? null, anchorRunId: anchor.id, latestRunId: cohortId ? cohorts.get(cohortId)?.latestRunId ?? null : anchor.id,
        rounds: chosen.map(project), hasMore: eligible.length > chosen.length, nextBeforeRound: chosen[0]?.report.evolution?.round ?? 1,
        totalRounds: sorted.length, baselineAvailable: !sorted[0]?.report.evolution, baseline: sorted[0] ? project(sorted[0]) : null }
    }
    if (command === 'advance_competition_round' || command === 'compare_competition_run') {
      const payload = route.request().postDataJSON() as { previousRunId?: number; sourceRunId?: number; requestId: string; input: CompetitionInput; intervalDays: number; config: EvolutionConfig }
      const sourceId = payload.previousRunId ?? payload.sourceRunId!
      const source = runs.get(sourceId)!
      const existing = receipts.get(payload.requestId)
      if (existing) body = runs.get(existing)
      else {
        const previousCohortId = cohortByRun.get(sourceId)
        const previousCohort = previousCohortId ? cohorts.get(previousCohortId) : undefined
        const cohortId = previousCohortId ?? `browser-cohort-${sourceId}`
        if (previousCohort && previousCohort.latestRunId !== sourceId) {
          await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: '本群体已有新一轮，请打开最新记录' }) })
          return
        }
        const report = command === 'advance_competition_round'
          ? advanceCompetition(source.report, payload.input, { cohortId, round: (source.report.evolution?.round ?? 1) + 1, intervalDays: payload.intervalDays, config: previousCohort?.config ?? payload.config })
          : summarizeCompetition(payload.input, structuredClone(source.report.opponents), { exact: source.report.exact, modelVersion: source.report.modelVersion })
        if (command === 'compare_competition_run' && source.report.evolution) {
          report.evolution = { ...structuredClone(source.report.evolution), operation: 'compare', userDelta: Number((report.userTotal - source.report.evolution.previousUserTotal).toFixed(3)), userRankDelta: source.report.evolution.previousUserRank - report.userRank }
          for (const opponent of report.opponents) if (opponent.evolution) opponent.evolution.rankDelta = opponent.evolution.previousRank - opponent.rank
        }
        const run = { id: nextId++, createdAt: '2026-10-24T02:00:00.000Z', report }
        runs.set(run.id, run)
        receipts.set(payload.requestId, run.id)
        if (command === 'advance_competition_round' || previousCohort) {
          cohorts.set(cohortId, { cohortId, latestRunId: run.id, revision: (previousCohort?.revision ?? 1) + 1, round: report.evolution?.round ?? 1, config: normalizeEvolutionConfig(report.evolution?.config ?? payload.config) })
          cohortByRun.set(sourceId, cohortId)
          cohortByRun.set(run.id, cohortId)
        }
        body = run
      }
    }
    if (command === 'get_competition_run') body = runs.get((route.request().postDataJSON() as { id: number }).id)
    if (command === 'delete_competition_run') body = { deleted: runs.delete((route.request().postDataJSON() as { id: number }).id) }
    await route.fulfill({ body: JSON.stringify(body), contentType: 'application/json' })
  })
  return runs
}

async function openCompetition(page: Page) {
  await page.goto('/?workspace=competition', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: '模拟排行榜', exact: true })).toBeVisible()
}

function performance(report: CompetitionReport) {
  return [...report.opponents].sort((left, right) => left.id.localeCompare(right.id))
    .map(({ id, total, sectionScores }) => ({ id, total, sectionScores }))
}

test('class competition generates profiles, compares fixed opponents and preserves history', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const runs = await mockCompetitionApp(context)
  await openCompetition(page)
  await page.getByLabel('试卷或考试名称').fill('班级竞争测试')
  await page.getByLabel('最小年龄', { exact: true }).fill('17')
  await page.getByLabel('最大年龄', { exact: true }).fill('17')
  await page.getByLabel('女性比例（%）', { exact: true }).fill('100')
  await page.getByText('姓名库与固定种子', { exact: true }).click()
  await page.getByLabel('固定种子', { exact: true }).fill('competition-browser-class')
  await page.getByRole('button', { name: '生成排行榜并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '班级竞争测试', exact: true })).toBeVisible()
  await expect(page.locator('.competition-report')).toContainText('已完整生成 59 名对手')
  await expect(page.getByRole('heading', { name: '分部表现与差距', exact: true })).toBeVisible()
  await expect(page.locator('.competition-diagnostics article')).toHaveCount(3)
  await expect(page.locator('.competition-table tbody tr')).toHaveCount(31)
  // 中文注释：窄桌面仍是原来的四列，横向滚动只发生在指标区，不能推动整张工作区。
  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    const metrics = page.locator('.competition-metrics-scroll')
    const geometry = await metrics.evaluate((node) => {
      const cells = [...node.querySelectorAll('.competition-metrics > div')].map((cell) => cell.getBoundingClientRect())
      return { tops: cells.map((cell) => Math.round(cell.top)), viewport: node.clientWidth, content: node.scrollWidth, page: document.documentElement.scrollWidth, window: window.innerWidth }
    })
    expect(new Set(geometry.tops).size).toBe(1)
    expect(geometry.page).toBeLessThanOrEqual(geometry.window + 1)
    if (width === 1024) expect(geometry.content).toBeGreaterThan(geometry.viewport)
  }
  await page.locator('.competition-report > .competition-card').first().screenshot({ path: testInfo.outputPath('competition-desktop-1024-report.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({ path: testInfo.outputPath('competition-desktop-1440-report.png') })
  await expect(page.locator('.competition-person').first()).toContainText('女 · 17 岁 · 学生')
  await page.locator('.competition-person summary').first().click()
  await expect(page.locator('.competition-person').first()).toContainText('对手')
  const first = runs.get(1)!.report
  expect(first.opponents).toHaveLength(59)
  await page.getByRole('combobox', { name: '按得分排序', exact: true }).selectOption(first.input.sections[1].id)
  const sectionRank = 1 + first.opponents.filter((opponent) => opponent.sectionScores[first.input.sections[1].id] > first.input.sections[1].score).length
  await expect(page.locator('.competition-user-row td').first()).toHaveText(String(sectionRank))

  await page.getByRole('button', { name: '固定对手重新比较', exact: true }).click()
  await page.getByLabel('本轮考试名称').fill('班级竞争提分')
  await page.getByLabel('第二部分得分（满分 30）', { exact: true }).fill('25')
  await page.getByRole('button', { name: '保存本轮成绩修正', exact: true }).click()
  await expect(page.getByRole('heading', { name: '班级竞争提分', exact: true })).toBeVisible()
  const improved = runs.get(2)!.report
  expect(improved.userTotal).toBe(77)
  expect(performance(improved)).toEqual(performance(first))
  expect(improved.userRank).toBeLessThanOrEqual(first.userRank)

  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await expect(page.locator('.competition-history-list > li')).toHaveCount(2)
  await page.locator('.competition-history-open').filter({ hasText: '班级竞争测试' }).click()
  await expect(page.getByRole('heading', { name: '班级竞争测试', exact: true })).toBeVisible()
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await page.getByRole('button', { name: '删除模拟记录：班级竞争测试', exact: true }).click()
  await page.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(page.locator('.competition-history-list > li')).toHaveCount(1)
  expect(runs.has(1)).toBe(false)
})

test('mobile total-only nationwide report clearly labels representative estimates and reopens saved results', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const runs = await mockCompetitionApp(context)
  await openCompetition(page)
  await page.getByLabel('试卷或考试名称').fill('全国总分模拟')
  await page.getByRole('checkbox', { name: '只有总分，不生成分部诊断', exact: true }).check()
  await expect(page.locator('.competition-section-editor')).toHaveCount(1)
  await page.getByRole('combobox', { name: '榜单场景', exact: true }).selectOption('national')
  await page.getByRole('button', { name: '生成排行榜并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '全国总分模拟', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '代表对手样本', exact: true })).toBeVisible()
  await expect(page.locator('.competition-report')).toContainText('本次只有总分，不生成分部强弱或知识点诊断')
  await expect(page.locator('.competition-report')).toContainText('使用 4,000 名代表对手估算')
  await expect(page.getByRole('columnheader', { name: '样本名次', exact: true })).toBeVisible()
  await expect(page.locator('.competition-diagnostics')).toHaveCount(0)
  expect(runs.get(1)!.report.exact).toBe(false)
  expect(runs.get(1)!.report.populationSize).toBe(5_000_000)
  const geometry = await page.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }))
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1)
  await page.locator('.competition-report > .competition-card').first().screenshot({ path: testInfo.outputPath('competition-mobile-report.png') })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await expect(page.locator('.competition-history-list > li')).toHaveCount(1)
  await page.locator('.competition-history-open').click()
  await expect(page.getByRole('heading', { name: '全国总分模拟', exact: true })).toBeVisible()
  expect(runs.size).toBe(1)
  await page.getByRole('button', { name: '查看多轮趋势', exact: true }).click()
  await page.getByRole('combobox', { name: '追踪固定对手', exact: true }).selectOption(runs.get(1)!.report.opponents[0].id)
  await expect(page.getByRole('img', { name: '我的总分估算排名曲线', exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: '固定对手样本内排名曲线', exact: true })).toBeVisible()
  await expect(page.locator('.competition-trend')).toContainText('至少需要两轮')
})

test('continuous rounds preserve opponents, explain actual changes, compare without advancing and keep old reports', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const runs = await mockCompetitionApp(context)
  await openCompetition(page)
  await page.getByLabel('试卷或考试名称').fill('连续竞争第一轮')
  await page.getByRole('button', { name: '生成排行榜并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '连续竞争第一轮', exact: true })).toBeVisible()
  const baseline = structuredClone(runs.get(1)!.report)
  await page.getByRole('button', { name: '录入下一轮成绩', exact: true }).click()
  await page.getByLabel('本轮考试名称').fill('连续竞争第二轮')
  await page.getByLabel('第二部分得分（满分 30）', { exact: true }).fill('22')
  await page.getByText('配置这批对手的演化规则', { exact: true }).click()
  await page.getByLabel('特殊事件概率（%）', { exact: true }).fill('100')
  await page.getByLabel('最小分部影响（%）', { exact: true }).fill('10')
  await page.getByLabel('最大分部影响（%）', { exact: true }).fill('10')
  await page.getByLabel('普通发挥波动（%）', { exact: true }).fill('0')
  await page.getByRole('button', { name: '生成下一轮并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '第 2 轮变化反馈', exact: true })).toBeVisible()
  const second = structuredClone(runs.get(2)!.report)
  expect(second.evolution?.round).toBe(2)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '原因词库（5,000 组）', exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('模拟竞争原因词库-v2.csv')
  const catalogCsv = readFileSync((await download.path())!, 'utf8')
  expect(catalogCsv.split('\r\n')).toHaveLength(5001)
  expect(catalogCsv).toContain('持续练习（正向持续）')
  expect(catalogCsv).toContain('作答过程中的细节衔接')
  expect(second.opponents.map((person) => person.id).sort()).toEqual(baseline.opponents.map((person) => person.id).sort())
  expect(runs.get(1)!.report).toEqual(baseline)
  const button = page.getByRole('button', { name: /查看.+的进退原因/ }).first()
  await button.hover()
  const details = page.locator('.competition-change-detail')
  await expect(details).toContainText('本轮模拟影响因素')
  await expect(details).toContainText('本轮实际')
  await expect(details).toContainText('状态延续与恢复')
  await button.focus()
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await button.click()
  await expect(details).toBeVisible()
  await page.getByRole('heading', { name: '连续竞争第二轮', exact: true }).click()
  await expect(details).toHaveCount(0)
  await page.getByRole('combobox', { name: '查看变化', exact: true }).selectOption('events')
  expect(second.opponents.every((person) => person.evolution?.events.length === 1)).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await page.locator('.competition-history-open').filter({ hasText: '连续竞争第二轮' }).click()
  await page.getByRole('button', { name: /查看.+的进退原因/ }).first().click()
  await expect(details).toBeVisible()
  const rect = await details.boundingBox()
  expect(rect).not.toBeNull()
  expect(rect!.x).toBeGreaterThanOrEqual(0)
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(391)
  const contentSize = await details.locator('..').evaluate((element) => ({ width: element.clientWidth, scrollWidth: element.scrollWidth }))
  expect(contentSize.scrollWidth).toBeLessThanOrEqual(contentSize.width + 1)
  await details.screenshot({ path: testInfo.outputPath('competition-evolution-mobile.png') })
  await page.getByRole('button', { name: '关闭变化详情', exact: true }).click()
  await page.getByRole('button', { name: '固定对手重新比较', exact: true }).click()
  await page.getByLabel('本轮考试名称').fill('连续竞争第二轮修正')
  await page.getByLabel('第二部分得分（满分 30）', { exact: true }).fill('23')
  await page.getByRole('button', { name: '保存本轮成绩修正', exact: true }).click()
  await expect(page.getByRole('heading', { name: '连续竞争第二轮修正', exact: true })).toBeVisible()
  expect(runs.get(3)!.report.evolution?.round).toBe(2)
  expect(performance(runs.get(3)!.report)).toEqual(performance(second))
  expect(runs.get(2)!.report).toEqual(second)
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await page.locator('.competition-history-open').filter({ hasText: '连续竞争第一轮' }).click()
  await expect(page.getByRole('button', { name: '录入下一轮成绩', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '查看最新一轮', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '查看最新一轮', exact: true }).click()
  await expect(page.getByRole('heading', { name: '连续竞争第二轮修正', exact: true })).toBeVisible()
})

test('multi-round trends deduplicate corrections and track the same opponent on desktop and mobile', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const runs = await mockCompetitionApp(context, 2)
  await openCompetition(page)
  await page.getByLabel('试卷或考试名称').fill('趋势第一轮')
  await page.getByRole('button', { name: '生成排行榜并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '趋势第一轮', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '录入下一轮成绩', exact: true }).click()
  await page.getByLabel('本轮考试名称').fill('趋势第二轮原始')
  await page.getByLabel('第二部分得分（满分 30）', { exact: true }).fill('22')
  await page.getByRole('button', { name: '生成下一轮并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '趋势第二轮原始', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '固定对手重新比较', exact: true }).click()
  await page.getByLabel('本轮考试名称').fill('趋势第二轮修正')
  await page.getByLabel('第二部分得分（满分 30）', { exact: true }).fill('23')
  await page.getByRole('button', { name: '保存本轮成绩修正', exact: true }).click()
  await expect(page.getByRole('heading', { name: '趋势第二轮修正', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '录入下一轮成绩', exact: true }).click()
  await page.getByLabel('本轮考试名称').fill('趋势第三轮')
  await page.getByLabel('第二部分得分（满分 30）', { exact: true }).fill('25')
  await page.getByRole('button', { name: '生成下一轮并保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '趋势第三轮', exact: true })).toBeVisible()
  const person = runs.get(4)!.report.opponents[0]
  await page.locator('.competition-person summary').first().click()
  await page.getByRole('button', { name: '追踪这位对手', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: '多轮趋势分析', exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '追踪固定对手', exact: true })).toHaveValue(person.id)
  await expect(page.getByRole('img', { name: '总分成绩曲线', exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: '总分排名曲线', exact: true })).toBeVisible()
  await expect(page.locator('.competition-trend-records tbody tr')).toHaveCount(2)
  await expect(page.locator('.competition-trend-records')).toContainText('趋势第二轮修正')
  await expect(page.locator('.competition-trend-records')).not.toContainText('趋势第二轮原始')
  const mine = page.locator('.competition-trend-statistics').filter({ has: page.getByRole('heading', { name: '我的累计进步与稳定性', exact: true }) })
  await expect(mine).toContainText('+7 分')
  await page.getByRole('button', { name: '加载更早轮次', exact: true }).click()
  await expect(page.locator('.competition-trend-records tbody tr')).toHaveCount(3)
  await page.getByRole('combobox', { name: '趋势成绩部分', exact: true }).selectOption('section-2')
  await expect(page.getByRole('img', { name: '第二部分成绩曲线', exact: true })).toBeVisible()
  await expect(mine).toContainText('2.9 分')
  await expect(page.getByRole('heading', { name: `${person.name}的累计进步与稳定性`, exact: true })).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
  await page.locator('.competition-history-open').filter({ hasText: '趋势第三轮' }).click()
  await page.getByRole('button', { name: '查看多轮趋势', exact: true }).click()
  await expect(page.getByRole('img', { name: '总分成绩曲线', exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '追踪固定对手', exact: true }).selectOption(person.id)
  await expect(page.getByRole('heading', { name: `${person.name}的累计进步与稳定性`, exact: true })).toBeVisible()
  const geometry = await page.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }))
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1)
  await page.getByRole('img', { name: '总分排名曲线', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('competition-trend-mobile.png') })
})

for (const width of [1440, 390]) {
  test(`Figma competition history error retries into an actionable empty state at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await mockCompetitionApp(context)
    let failed = false
    await page.route('**/api/list_competition_runs', async (route) => {
      await route.fulfill({ status: failed ? 503 : 200, contentType: 'application/json', body: JSON.stringify(failed ? { error: '模拟记录暂不可用' } : { hasMore: false, items: [] }) })
    })
    await openCompetition(page)
    await page.getByRole('radio', { name: '模拟历史', exact: true }).click()
    const history = page.locator('.competition-card').first()
    await page.waitForLoadState('networkidle')
    failed = true
    await history.getByRole('button', { name: '刷新', exact: true }).click()
    await expect(history.getByRole('alert')).toContainText('模拟记录暂不可用')
    failed = false
    await history.getByRole('button', { name: '重试读取模拟记录', exact: true }).click()
    await expect(history.getByRole('alert')).toHaveCount(0)
    await expect(history.getByRole('heading', { name: '还没有模拟记录', exact: true })).toBeVisible()
    await history.getByRole('button', { name: '录入成绩', exact: true }).click()
    await expect(page.getByRole('radio', { name: '录入与配置', exact: true })).toBeChecked()
    await expect(page.getByRole('button', { name: '生成排行榜并保存', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
  })
}