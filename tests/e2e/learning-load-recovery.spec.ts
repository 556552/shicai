import { expect, test, type BrowserContext } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import type { ConfigTemplate } from '../../src/modules/configTemplateTypes'
import type { LearningOverview, LearningSession } from '../../src/modules/learningTypes'

const fixtureDate = '2026-10-27 10:00:00'
const customMethodName = '初载恢复自定义学习法'
const session: LearningSession = {
  id: 901, methodId: 'active-recall', methodVersion: 1,
  sourceType: 'manual', sourceId: null, sourceTitle: '保留正在学习的内容',
  goal: 'remember', durationMinutes: 15, status: 'active', currentStep: 0,
  steps: [{ key: 'recall', action: 'recall', title: '先回忆', prompt: '写下目前记得的内容。' }],
  startedAt: fixtureDate, completedAt: null, nextReviewAt: null,
  reviewIntervalDays: null, reviewedBySessionId: null, createdAt: fixtureDate, updatedAt: fixtureDate,
}
const overview: LearningOverview = {
  activeSession: session,
  dueReviews: [{ ...session, id: 902, sourceTitle: '保留到期学习复习', status: 'completed', nextReviewAt: fixtureDate, reviewIntervalDays: 2 }],
  recentSessions: [], skillStates: [],
  stats: { todayMinutes: 15, completedSessions: 2, attemptCount: 4, averageScore: 75, confidenceGap: 10, hintRate: 0, weakErrors: [] },
}
const customMethod: ConfigTemplate = {
  id: 903, templateType: 'learning', name: customMethodName,
  description: '验证加载失败时保留成功返回的自定义方法',
  config: {
    id: 'load-recovery-method', category: 'understanding', defaultGoal: 'understand',
    evidence: 'supporting', defaultMinutes: 15,
    steps: [{ key: 'explain', action: 'explain', title: '说明理解', prompt: '用自己的话解释。' }],
  },
  sourceGroupId: null, createdAt: fixtureDate, updatedAt: fixtureDate,
}

async function mockLearningLoads(context: BrowserContext, failedSource: 'overview' | 'templates') {
  await mockFeedbackApp(context)
  const state = { failing: true, overviewCalls: 0, templateCalls: 0 }
  // 覆盖真实后端命令，直到点击重试前都维持失败，兼容传输层自动重试。
  await context.route('**/api/load_learning_overview', async (route) => {
    state.overviewCalls += 1
    const failed = state.failing && failedSource === 'overview'
    await route.fulfill({
      status: failed ? 503 : 200, contentType: 'application/json',
      body: JSON.stringify(failed ? { error: '学习记录服务暂不可用' } : overview),
    })
  })
  await context.route('**/api/load_config_templates', async (route) => {
    state.templateCalls += 1
    const failed = state.failing && failedSource === 'templates'
    await route.fulfill({
      status: failed ? 503 : 200, contentType: 'application/json',
      body: JSON.stringify(failed ? { error: '学习方法服务暂不可用' } : [customMethod]),
    })
  })
  return state
}

test('learning templates failure preserves the active session and due reviews, then recovers', async ({ context, page }, testInfo) => {
  const state = await mockLearningLoads(context, 'templates')
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 15_000 })
  const navigation = await page.locator('.mobile-nav').isVisible()
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /学习/ }).click()
  const workspace = page.locator('.learning-workspace')
  await expect(workspace).toBeVisible()
  await expect(workspace.getByRole('heading', { name: '继续上次的进度', exact: true })).toBeVisible()
  await expect(workspace.getByText('保留到期学习复习', { exact: true })).toBeVisible()
  const alert = workspace.locator('.learning-notice[role="alert"]')
  await expect(alert).toContainText('学习方法加载失败')
  await expect(alert).toContainText('学习方法服务暂不可用')
  await workspace.getByRole('button', { name: '继续学习', exact: true }).click()
  await expect(workspace.getByRole('region', { name: '学习会话', exact: true })).toContainText(session.sourceTitle)
  await expect(workspace.getByRole('textbox', { name: session.steps[0].prompt, exact: true })).toBeVisible()

  const callsBeforeRetry = { overview: state.overviewCalls, templates: state.templateCalls }
  state.failing = false
  await workspace.getByRole('button', { name: '重试加载', exact: true }).click()
  await expect(alert).toHaveCount(0)
  expect(state.overviewCalls).toBe(callsBeforeRetry.overview)
  expect(state.templateCalls).toBeGreaterThan(callsBeforeRetry.templates)
  await expect(workspace.getByRole('region', { name: '学习会话', exact: true })).toContainText(session.sourceTitle)
  await workspace.getByRole('radio', { name: '方法', exact: true }).click()
  await workspace.getByRole('textbox', { name: '搜索学习方法', exact: true }).fill(customMethodName)
  await expect(workspace.getByText(customMethodName, { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('templates-recovered.png') })
})

test('learning overview failure preserves custom methods and retries without a false empty state', async ({ context, page }, testInfo) => {
  const state = await mockLearningLoads(context, 'overview')
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 15_000 })
  const navigation = await page.locator('.mobile-nav').isVisible()
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  await navigation.getByRole('button', { name: /学习/ }).click()
  const workspace = page.locator('.learning-workspace')
  await expect(workspace).toBeVisible()
  await workspace.getByRole('radio', { name: '方法', exact: true }).click()
  await workspace.getByRole('textbox', { name: '搜索学习方法', exact: true }).fill(customMethodName)
  await expect(workspace.getByText(customMethodName, { exact: true })).toBeVisible()
  const alert = workspace.locator('.learning-notice[role="alert"]')
  await expect(alert).toContainText('学习记录加载失败')
  await expect(alert).toContainText('学习记录服务暂不可用')
  await workspace.getByRole('radio', { name: '今天', exact: true }).click()
  await expect(workspace.getByRole('heading', { name: '学习记录暂不可用', exact: true })).toBeVisible()
  await expect(workspace.locator('.learning-primary-action')).toBeDisabled()
  await expect(workspace.getByText('还没有学习记录', { exact: true })).toHaveCount(0)
  await workspace.getByRole('radio', { name: '进展', exact: true }).click()
  await expect(workspace.getByText('学习记录暂不可用', { exact: true })).toBeVisible()
  await expect(workspace.getByText('还没有学习记录', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('overview-unavailable.png') })

  const callsBeforeRetry = { overview: state.overviewCalls, templates: state.templateCalls }
  state.failing = false
  await workspace.getByRole('button', { name: '重试加载', exact: true }).click()
  await expect(alert).toHaveCount(0)
  expect(state.templateCalls).toBe(callsBeforeRetry.templates)
  expect(state.overviewCalls).toBeGreaterThan(callsBeforeRetry.overview)
  await workspace.getByRole('radio', { name: '今天', exact: true }).click()
  await expect(workspace.getByRole('heading', { name: '继续上次的进度', exact: true })).toBeVisible()
  await expect(workspace.getByText('保留到期学习复习', { exact: true })).toBeVisible()
  await workspace.getByRole('radio', { name: '方法', exact: true }).click()
  await expect(workspace.getByText(customMethodName, { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('overview-recovered.png') })
})

test('learning overview is usable while method templates are still loading', async ({ context, page }) => {
  const state = await mockLearningLoads(context, 'templates')
  state.failing = false
  await page.goto('/')
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 15_000 })
  let release = () => {}
  const pending = new Promise<void>((resolve) => { release = resolve })
  await context.route('**/api/load_config_templates', async (route) => {
    await pending
    await route.fallback()
  })
  const navigation = await page.locator('.mobile-nav').isVisible()
    ? page.locator('.mobile-nav')
    : page.locator('.workspace-module-nav')
  try {
    await navigation.getByRole('button', { name: /学习/ }).click()
    const workspace = page.locator('.learning-workspace')
    await expect(workspace.getByRole('heading', { name: '继续上次的进度', exact: true })).toBeVisible()
    await expect(workspace.getByText('保留到期学习复习', { exact: true })).toBeVisible()
    await workspace.getByRole('button', { name: '继续学习', exact: true }).click()
    await expect(workspace.getByRole('region', { name: '学习会话', exact: true })).toContainText(session.sourceTitle)
  } finally { release() }
})