import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('feedback panel fits its content and preserves a readable responsive training form', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练' })
  await expect(feedback).toBeVisible()
  const panel = feedback.locator('.feedback-center-sheet')
  const tabs = feedback.getByRole('radiogroup', { name: '反馈训练区域' })
  expect((await panel.boundingBox())!.height).toBeLessThan(640)
  await page.screenshot({ path: testInfo.outputPath('feedback-today.png') })
  await feedback.getByRole('radio', { name: '训练', exact: true }).click()
  const signal = feedback.getByRole('textbox', { name: '捕捉到的信号', exact: true })
  expect((await signal.boundingBox())!.height).toBeGreaterThanOrEqual(72)
  await feedback.getByLabel('这次行动', { exact: true }).fill('完成报告提纲')
  await signal.fill('开始前没有确认完成标准\n需要先写下可观察结果')
  await page.screenshot({ path: testInfo.outputPath('feedback-training.png') })
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    await expect.poll(() => panel.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    expect((await tabs.boundingBox())!.height).toBeGreaterThanOrEqual(38)
    expect((await signal.boundingBox())!.height).toBeGreaterThanOrEqual(72)
    await expect(signal).toHaveValue('开始前没有确认完成标准\n需要先写下可观察结果')
    await page.screenshot({ path: testInfo.outputPath(`feedback-training-${width}.png`) })
  }
  await feedback.getByRole('button', { name: '继续写下预测', exact: true }).click()
  await expect(feedback.getByLabel('具体预测', { exact: true })).toBeVisible()
})

test('feedback archive choices, UTF-8 password and cross-tab clearing work without browser confirms', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练' })
  await expect(feedback).toBeVisible({ timeout: 15_000 })
  await feedback.getByRole('button', { name: '卡住', exact: true }).click()
  await expect(feedback.getByText('卡住已保存，可稍后补充')).toBeVisible()

  const secondPage = await context.newPage()
  await secondPage.goto('/?feedback=1')
  const secondFeedback = secondPage.getByRole('dialog', { name: '反馈训练' })
  await secondFeedback.getByRole('radio', { name: '历史', exact: true }).click()
  await expect(secondFeedback.getByRole('region', { name: '反馈训练历史记录' })).toBeVisible()

  await feedback.getByRole('radio', { name: '更多', exact: true }).click()
  await feedback.getByRole('button', { name: /设置.*隐私、提醒和数据管理/ }).click()
  const archiveDetails = feedback.locator('details.feedback-data-management')
  await expect(archiveDetails.getByRole('button', { name: '导出归档' })).not.toBeVisible()
  await archiveDetails.getByText('数据管理（高级）', { exact: true }).click()
  const password = archiveDetails.getByLabel('反馈归档密码')
  await password.fill('🔐🔐')
  await expect(archiveDetails.getByRole('button', { name: '导出归档' })).toBeEnabled()
  await password.fill('密码')
  await expect(archiveDetails.getByRole('alert')).toContainText('当前为 6 字节')
  await password.fill('')

  const importedEvent = {
    context: 'learning',
    createdAt: new Date().toISOString(),
    id: 'feedback-e2e-imported',
    label: '反馈训练 · 捕捉信号',
    loopId: 'feedback-e2e-imported-loop',
    meta: { goal: '导入记录', schemaVersion: 2, training: true, trainingStage: 'signal' },
    note: '导入记录',
    phase: 'intent',
    source: 'explicit',
    value: 'captured',
  }
  await archiveDetails.locator('input[type="file"]').setInputFiles({
    buffer: Buffer.from(JSON.stringify({ events: [importedEvent], version: 2 })),
    mimeType: 'application/json',
    name: 'feedback.json',
  })
  const importChoice = page.getByRole('dialog', { name: '如何导入这份反馈归档？' })
  await expect(importChoice).toBeVisible()
  await importChoice.getByRole('button', { name: '安全合并' }).click()
  await expect(feedback.getByText(/归档合并完成：新增 1 条，当前 2 条有效记录/)).toBeVisible()

  await archiveDetails.getByRole('button', { name: '清空记录' }).click()
  const confirmation = page.getByRole('dialog', { name: '反馈数据管理' })
  await expect(confirmation).toContainText('跨标签页和设备清除反馈事件')
  await confirmation.getByRole('button', { name: '确认清空反馈' }).click()
  await expect(secondFeedback.getByText('还没有反馈训练历史')).toBeVisible()
})

test('behavior mechanism library supports discovery, distinctions and a versioned training draft', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练' })
  await expect(feedback).toBeVisible({ timeout: 15_000 })
  await feedback.getByRole('radio', { name: '更多', exact: true }).click()
  await feedback.getByRole('button', { name: /机制.*匹配透明且可验证的影响方法/ }).click()

  await expect(feedback.getByText('通用机制库 · v4.0.0')).toBeVisible()
  await feedback.getByText('目录版本与安全边界', { exact: true }).click()
  await expect(feedback.getByText('78', { exact: true })).toBeVisible()
  await expect(feedback.getByText('93', { exact: true })).toBeVisible()
  await feedback.getByRole('radio', { name: '权威对齐', exact: true }).click()
  await feedback.getByText('来源与快照信息', { exact: true }).click()
  await expect(feedback.getByText('952 / 952', { exact: true })).toBeVisible()
  const firstTheory = feedback.locator('.behavior-alignment-results article').first()
  await firstTheory.locator('summary[aria-label="理论结构：32 个构念 · 63 条关系"]').click()
  await feedback.locator('.behavior-alignment-theory-graph summary').click()
  await expect(feedback.locator('.behavior-alignment-theory-graph ol > li')).toHaveCount(63)
  await feedback.getByRole('button', { name: '收起理论结构', exact: true }).click()
  await feedback.getByRole('searchbox', { name: '搜索权威对齐目录' }).fill('BCIO:050738')
  await expect(feedback.locator('.behavior-alignment-results article')).toHaveCount(1)
  await expect(feedback.getByText('positive reinforcement process', { exact: true })).toBeVisible()
  await feedback.getByRole('radio', { name: '核心机制', exact: true }).click()
  await feedback.getByRole('searchbox', { name: '搜索影响机制' }).fill('90%成功率')
  await expect(feedback.getByRole('list', { name: '匹配机制' }).getByText('框架效应', { exact: true })).toBeVisible()
  await feedback.getByRole('button', { name: '清除搜索' }).click()
  await feedback.getByLabel('机制范畴').selectOption('systems')
  await feedback.locator('.behavior-mechanism-card').filter({ hasText: '把行为结果与目标之间的差距' }).click()
  const feedbackDetail = feedback.locator('.behavior-mechanism-detail')
  await feedbackDetail.getByText('更多机制细节', { exact: true }).click()
  await expect(feedbackDetail.getByText('正反馈', { exact: true })).toBeVisible()
  await expect(feedbackDetail.getByText('负反馈', { exact: true })).toBeVisible()
  await expect(feedbackDetail.getByRole('link', { name: /The Power of Feedback/ })).toBeVisible()
  await feedbackDetail.locator('.behavior-mechanism-related').getByRole('button', { name: /元认知/ }).click()
  await expect(feedbackDetail.getByText('元认知', { exact: true }).first()).toBeVisible()

  await feedback.getByRole('radio', { name: '学科', exact: true }).click()
  await expect(feedback.locator('.behavior-discipline-directory article')).toHaveCount(18)
  await feedback.getByRole('radio', { name: '辨析', exact: true }).click()
  await expect(feedback.locator('.behavior-mechanism-distinction-list > article')).toHaveCount(23)
  await feedback.getByRole('searchbox', { name: '搜索易混概念' }).fill('负强化')
  await expect(feedback.locator('.behavior-mechanism-distinction-list > article')).toHaveCount(1)
  await feedback.locator('.behavior-mechanism-distinction-list > article summary').click()
  await feedback.locator('.behavior-mechanism-distinction-list').getByRole('button', { name: /强化与惩罚/ }).click()
  await feedback.getByRole('button', { name: '用于一次可验证训练', exact: true }).click()

  await feedback.getByLabel('想改善的具体行为').fill('下午两点开始十分钟写报告')
  await feedback.getByLabel('当前阻碍或触发信号（可选）').fill('下午容易被消息打断')
  await feedback.getByLabel('怎样算有效').fill('连续三天在两点前开始')
  await feedback.getByRole('button', { name: '生成训练草稿' }).click()
  await expect(feedback.getByLabel('这次行动')).toHaveValue('验证「强化与惩罚」：下午两点开始十分钟写报告')
  await expect(feedback.getByLabel('捕捉到的信号')).toHaveValue('下午容易被消息打断')
  await feedback.getByRole('button', { name: '继续写下预测' }).click()
  await expect(feedback.getByLabel('怎样才算达到标准')).toHaveValue('连续三天在两点前开始')
  await expect(feedback.getByLabel(/我有多确定/)).toHaveValue('65')
  await feedback.getByRole('button', { name: '保存标准与预测' }).click()
  await expect(feedback.getByText('已保存草稿')).toBeVisible()
  await feedback.getByRole('radio', { name: '历史', exact: true }).click()
  await feedback.getByText('更多记录信息与操作', { exact: true }).click()
  await expect(feedback.getByText(/训练机制 · 强化与惩罚/)).toBeVisible()
  await expect(feedback.getByText(/知识包 v4\.0\.0/)).toBeVisible()
})

test('first-run workflow prompt waits for the deep-linked feedback center to close', async ({ context, page }) => {
  await mockFeedbackApp(context, { workflowFirstRun: true })
  const workflowStateLoaded = page.waitForResponse((response) => response.url().endsWith('/api/load_workflow_launcher_state'))
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练' })
  const workflow = page.locator('.workflow-launcher-dialog')
  await expect(feedback).toBeVisible({ timeout: 15_000 })
  await workflowStateLoaded
  await page.waitForTimeout(100)
  await expect(workflow).toBeHidden()
  await expect(page.getByRole('dialog')).toHaveCount(1)

  await feedback.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(workflow).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
})


for (const width of [320, 390, 1280]) {
  test(`feedback prediction preserves long content and usable experiment fields at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 844 })
    await mockFeedbackApp(context)
    await page.goto('/?feedback=1')
    const feedback = page.getByRole('dialog', { name: '反馈训练' })
    await expect(feedback).toBeVisible()
    await feedback.getByRole('radio', { name: '训练', exact: true }).click()
    const source = 'LongTitleWithoutSeparators012345678901234567890123456789'
    await feedback.getByLabel('这次行动', { exact: true }).fill(source)
    await feedback.getByLabel('捕捉到的信号', { exact: true }).fill(source.repeat(2))
    await feedback.getByRole('button', { name: '继续写下预测', exact: true }).click()
    // 独立预测页不重复展示目标；返回捕捉仍保留完整草稿。
    await feedback.getByRole('button', { name: '上一步', exact: true }).click()
    await expect(feedback.getByLabel('这次行动', { exact: true })).toHaveValue(source)
    await expect(feedback.getByLabel('捕捉到的信号', { exact: true })).toHaveValue(source.repeat(2))
    await feedback.getByRole('button', { name: '继续写下预测', exact: true }).click()
    await feedback.getByText('个人 N-of-1 对照实验（可选）', { exact: true }).click()
    const fields = feedback.locator('details[open] .feedback-training-field-row')
    await expect(fields).toBeVisible()
    const geometry = await fields.evaluate((element) => ({
      fits: element.scrollWidth <= element.clientWidth + 1,
      widths: [...element.querySelectorAll('input:not([type="checkbox"]),select')].map((field) => (field.closest('.native-field-shell') ?? field).getBoundingClientRect().width),
    }))
    expect(geometry.fits).toBe(true)
    expect(geometry.widths.every((fieldWidth) => fieldWidth >= 150)).toBe(true)
  })
}
