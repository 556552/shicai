import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { resolvedCssLength } from './css-length'
import { mockFeedbackApp } from './feedback-fixture'

test.use({ reducedMotion: 'reduce' })

const importedEvent = {
  context: 'learning', createdAt: new Date().toISOString(), id: 'figma-archive-retry-event',
  label: '反馈训练 · 捕捉信号', loopId: 'figma-archive-retry-loop',
  meta: { goal: '就地更正归档密码', schemaVersion: 2, training: true, trainingStage: 'signal' },
  note: '保留导入内容', phase: 'intent', source: 'explicit', value: 'captured',
}

async function openArchive(page: Page) {
  await page.goto('/?feedback=1')
  const feedback = page.getByRole('dialog', { name: '反馈训练', exact: true })
  await feedback.getByRole('radio', { name: '更多', exact: true }).click()
  await feedback.getByRole('button', { name: /设置.*隐私、提醒和数据管理/ }).click()
  const archive = feedback.locator('details.feedback-data-management').filter({ hasText: '数据管理（高级）' })
  await archive.getByText('数据管理（高级）', { exact: true }).click()
  return archive
}

// 以独立的 Node AES-GCM 生成归档，验证浏览器真实解密和密码重试链路。
function encryptedArchive(password: string) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = pbkdf2Sync(password, salt, 210_000, 32, 'sha256')
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ events: [importedEvent], version: 2 })), cipher.final(), cipher.getAuthTag()])
  return JSON.stringify({ ciphertext: ciphertext.toString('base64'), format: 'shicai-feedback-encrypted-v1', iterations: 210_000, iv: iv.toString('base64'), kdf: 'PBKDF2-SHA-256', salt: salt.toString('base64') })
}

test('Figma archive choice edits the password and retries encrypted imports in the current dialog', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockFeedbackApp(context)
  const archive = await openArchive(page)
  await archive.locator('input[type="file"]').setInputFiles({ buffer: Buffer.from(encryptedArchive('归档密码123')), mimeType: 'application/json', name: 'encrypted-feedback.json' })
  const choice = page.getByRole('dialog', { name: '如何导入这份反馈归档？', exact: true })
  const password = choice.getByLabel('反馈归档密码（可选）', { exact: true })
  await expect(password).toBeVisible()
  await choice.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined)))
  })
  const geometry = await choice.locator('.feedback-archive-choice-sheet').evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const height = (selector: string) => element.querySelector(selector)!.getBoundingClientRect().height
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, header: height('.native-sheet-header'), footer: height('.native-sheet-footer') }
  })
  expect(geometry).toEqual({ x: 360, y: 275, width: 720, height: 450, header: 83, footer: Math.max(68, await resolvedCssLength(page, '--apple-control-height') + 32) })
  const appearance = await choice.locator('.feedback-archive-choice-sheet').evaluate((element, controlHeight) => {
    const sample = (selector: string) => {
      const node = element.querySelector(selector)!
      const rect = node.getBoundingClientRect()
      const style = getComputedStyle(node)
      return { width: rect.width, height: rect.height, controlHeight, font: style.fontSize, line: style.lineHeight, color: style.color, background: style.backgroundColor, radius: style.borderRadius, mask: style.maskImage }
    }
    return { close: sample('.native-asset-icon'), password: sample('.feedback-archive-password input'), label: sample('.feedback-archive-password > span'), notice: sample('.feedback-archive-notice'), buttons: [...element.querySelectorAll('.feedback-archive-choice-actions > button')].map((button) => ({ width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height, font: getComputedStyle(button).fontSize })) }
  }, await resolvedCssLength(page, '--apple-control-height'))
  expect(appearance.close.width).toBe(18)
  expect(appearance.close.height).toBe(18)
  expect(appearance.close.mask).not.toBe('none')
  expect(appearance.notice.background).toBe('rgb(245, 245, 247)')
  expect(appearance.password.height).toBe(appearance.password.controlHeight)
  expect(appearance.password.radius).toBe('6px')
  expect(appearance.label.font).toBe('13px')
  expect(appearance.buttons).toEqual([64, 80, 80].map((width) => ({ width, height: appearance.password.controlHeight, font: '13px' })))
  await testInfo.attach('B70-geometry', { body: JSON.stringify({ geometry, appearance }, null, 2), contentType: 'application/json' })
  await page.screenshot({ path: testInfo.outputPath('archive-choice-desktop.png') })
  await password.fill('密码')
  await expect(password).toHaveAttribute('aria-invalid', 'true')
  await expect(choice.getByRole('button', { name: '安全合并', exact: true })).toBeDisabled()
  await expect(choice.getByRole('alert')).toContainText('当前为 6 字节')
  await password.fill('wrong-password')
  await choice.getByRole('button', { name: '安全合并', exact: true }).click()
  await expect(choice.getByRole('alert')).toContainText('归档密码不正确')
  await expect(choice.getByRole('alert')).toBeInViewport()
  await expect(password).toHaveValue('wrong-password')
  await password.fill('归档密码123')
  await choice.getByRole('button', { name: '安全合并', exact: true }).click()
  await expect(choice).toBeHidden()
  await expect(archive.getByRole('status')).toContainText('归档合并完成：新增 1 条')
  await expect(archive.getByLabel('反馈归档密码', { exact: true })).toHaveValue('归档密码123')
})

for (const width of [320, 390]) {
test(`Figma archive import failures remain readable and clear for a new file at ${width}px`, async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width, height: 844 })
  await mockFeedbackApp(context)
  const archive = await openArchive(page)
  const file = archive.locator('input[type="file"]')
  await file.setInputFiles({ buffer: Buffer.from('{"version":2}'), mimeType: 'application/json', name: 'invalid-feedback.json' })
  const choice = page.getByRole('dialog', { name: '如何导入这份反馈归档？', exact: true })
  await choice.getByRole('button', { name: '安全合并', exact: true }).click()
  await expect(choice.getByRole('alert')).toContainText('反馈归档缺少事件记录')
  await expect(choice.getByRole('alert')).toBeInViewport()
  await expect(choice.getByRole('button', { name: '完全替换', exact: true })).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('archive-choice-error-mobile.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await choice.getByRole('button', { name: '取消', exact: true }).click()
  await file.setInputFiles({ buffer: Buffer.from(JSON.stringify({ events: [importedEvent], version: 2 })), mimeType: 'application/json', name: 'valid-feedback.json' })
  await expect(choice.getByRole('alert')).toHaveCount(0)
  await choice.getByRole('button', { name: '安全合并', exact: true }).click()
  await expect(choice).toBeHidden()
  await expect(archive.getByRole('status')).toContainText('归档合并完成：新增 1 条')
})
}

test('archive import keeps its full title and actions at large text sizes', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 320, height: 1000 })
  await mockFeedbackApp(context)
  const archive = await openArchive(page)
  await archive.locator('input[type="file"]').setInputFiles({ buffer: Buffer.from(JSON.stringify({ events: [importedEvent], version: 2 })), mimeType: 'application/json', name: 'large-text-feedback.json' })
  const choice = page.getByRole('dialog', { name: '如何导入这份反馈归档？', exact: true })
  await page.evaluate(() => document.documentElement.style.fontSize = '32px')
  const sheet = choice.locator('.feedback-archive-choice-sheet')
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme)
    await expect.poll(() => sheet.evaluate(element => {
      const header = element.querySelector('.native-sheet-header')!.getBoundingClientRect()
      const title = element.querySelector('.native-sheet-title')!.getBoundingClientRect()
      return title.top >= header.top && title.bottom <= header.bottom
    })).toBe(true)
    for (const action of await choice.locator('.native-sheet-footer button').all()) await expect(action).toBeInViewport()
    const password = choice.getByLabel('反馈归档密码（可选）', { exact: true })
    await password.scrollIntoViewIfNeeded()
    expect(await password.evaluate(element => {
      const style = getComputedStyle(element)
      return element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) >= parseFloat(style.lineHeight)
    })).toBe(true)
    expect(await sheet.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: info.outputPath(`archive-large-${theme}.png`) })
  }
  await choice.getByRole('button', { name: '安全合并', exact: true }).click()
  await expect(choice).toBeHidden()
  await expect(archive.getByRole('status')).toContainText('归档合并完成：新增 1 条')
})