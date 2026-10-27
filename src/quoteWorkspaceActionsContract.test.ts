import { describe, expect, it } from 'vitest'
import backendHooksSource from './modules/backendHooks.ts?raw'
import quoteControllerSource from './modules/useQuoteDomainController.ts?raw'
import actionsSource from './modules/useQuoteWorkspaceActions.ts?raw'
import { quoteExportFileName } from './modules/useQuoteWorkspaceActions'

describe('quote workspace actions contract', () => {
  it('keeps quote mutations outside the application shell', () => {
    expect(quoteControllerSource).toContain('useQuoteWorkspaceActions({')
    expect(quoteControllerSource).not.toContain('async function recordCurrentQuoteClick')
    expect(quoteControllerSource).not.toContain('async function addQuotes')
    expect(quoteControllerSource).not.toContain('async function updateQuoteItem')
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
    expect(actionsSource).toContain('const saved = await offlineEdits.runQueueableSave(async (requestId) => {')
    expect(actionsSource).toContain('await offlineEdits.enqueue({')
    expect(actionsSource).toContain("if (saved) setQuoteInput((current) => current === quoteInput ? '' : current)")
    expect(actionsSource).toContain('return offlineEdits.runMutation({')
    expect(actionsSource).toContain('patchOfflineQuoteItem(quote.id, nextQuote)')
    expect(actionsSource).toContain('offlineQuoteEdits: offlineEdits.queue')
  })

  it('keeps failed edits open and exports the complete server-side group', () => {
    expect(actionsSource).toContain('const saved = await updateQuoteItem(quote, {')
    expect(actionsSource).toContain('if (!saved) return')
    expect(actionsSource).toContain('await backend.exportQuoteGroup(selectedQuoteGroup.id, format)')
    expect(actionsSource).not.toContain('const content = quoteItemsForGroup')
    expect(actionsSource).toContain('Array.isArray(result.insertedValues)')
  })

  it('deletes a quote against the revision shown to the user', () => {
    expect(actionsSource).toContain('backend.deleteQuote(quote.id, selectedMaterialGroupId, quote.revision)')
    const deleteQuoteSource = backendHooksSource.slice(
      backendHooksSource.indexOf('deleteQuote:'),
      backendHooksSource.indexOf('deleteQuoteGroup:'),
    )
    expect(deleteQuoteSource).toContain('expectedRevision')
    expect(deleteQuoteSource).toContain('requestId: randomId()')
  })

  it('exports portable TXT or JSON file names for arbitrary group names', () => {
    expect(quoteExportFileName('../非法:库*', '2026-08-30', 'json')).toBe('quotes-..-非法-库--2026-08-30.json')
    expect(quoteExportFileName('... ', '2026-08-30', 'txt')).toBe('quotes-quote-library-2026-08-30.txt')
  })
})
