import { describe, expect, it } from 'vitest'
import appSource from './App.tsx?raw'
import memoryActionsSource from './modules/useMemoryActions.ts?raw'

describe('memory actions contract', () => {
  it('keeps memory review mutations outside the application shell', () => {
    expect(appSource).toContain('useMemoryActions({')
    expect(appSource).not.toContain('async function rateMemoryReview')
    expect(appSource).not.toContain('async function saveMemoryCardSelection')
  })

  it('keeps retry review state before the ordinary close path', () => {
    const ratingIndex = memoryActionsSource.indexOf("if (rating === 'again' && result.nextReviewId)")
    const retryDetailIndex = memoryActionsSource.indexOf('await backend.loadMemoryCardDetail(retry.id)', ratingIndex)
    const retryReturnIndex = memoryActionsSource.indexOf('return', retryDetailIndex)
    const closeIndex = memoryActionsSource.indexOf('closeMemoryReview(false)', retryReturnIndex)

    expect(ratingIndex).toBeGreaterThan(-1)
    expect(retryDetailIndex).toBeGreaterThan(ratingIndex)
    expect(retryReturnIndex).toBeGreaterThan(retryDetailIndex)
    expect(closeIndex).toBeGreaterThan(retryReturnIndex)
  })

  it('preserves browser and desktop notification disable paths', () => {
    expect(memoryActionsSource).toContain('await unsubscribeBrowserWebPush()')
    expect(memoryActionsSource).toContain('await backend.unregisterWebPushSubscription(endpoint)')
    expect(memoryActionsSource).toContain('await persistSettings({ memoryDesktopNotificationsEnabled: false })')
  })
})
