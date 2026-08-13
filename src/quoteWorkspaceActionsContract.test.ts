import { describe, expect, it } from 'vitest'
import appSource from './App.tsx?raw'
import actionsSource from './modules/useQuoteWorkspaceActions.ts?raw'

describe('quote workspace actions contract', () => {
  it('keeps quote mutations outside the application shell', () => {
    expect(appSource).toContain('useQuoteWorkspaceActions({')
    expect(appSource).not.toContain('async function recordCurrentQuoteClick')
    expect(appSource).not.toContain('async function addQuotes')
    expect(appSource).not.toContain('async function updateQuoteItem')
  })

  it('preserves optimistic click updates and failure rollback ordering', () => {
    const optimisticIndex = actionsSource.indexOf('bumpQuoteClickState(id)')
    const requestIndex = actionsSource.indexOf('await backend.recordQuoteClick(id)', optimisticIndex)
    const rollbackIndex = actionsSource.indexOf('rollbackQuoteClickState(id)', requestIndex)

    expect(optimisticIndex).toBeGreaterThan(-1)
    expect(requestIndex).toBeGreaterThan(optimisticIndex)
    expect(rollbackIndex).toBeGreaterThan(requestIndex)
    expect(actionsSource).toContain('clickCount: Math.max(0, (item.clickCount ?? 0) + delta)')
  })

  it('keeps online writes paired with offline queue fallbacks', () => {
    expect(actionsSource).toContain('await offlineEdits.runQueueableSave(async (requestId) => {')
    expect(actionsSource).toContain('await offlineEdits.enqueue({')
    expect(actionsSource).toContain('await offlineEdits.runMutation({')
    expect(actionsSource).toContain('patchOfflineQuoteItem(quote.id, nextQuote)')
  })
})
