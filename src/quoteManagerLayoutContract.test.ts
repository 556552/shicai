import { describe, expect, it } from 'vitest'
import dialogSource from './modules/quoteManagerDialog.tsx?raw'
import resourceControllerSource from './modules/useWorkspaceResourceController.ts?raw'
import dataControllerSource from './modules/useAppDataController.ts?raw'
import { QUOTE_VIRTUAL_ROW_HEIGHT } from './modules/appRuntimeConstants'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const enhancementStyles = readFileSync(
  new URL('./styles/apple-quote-manager-enhancements.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')
const appDataSource = readFileSync(
  new URL('../server/runtime/app-data.mjs', import.meta.url),
  'utf8',
)

describe('quote manager keeps the item list visible', () => {
  it('opens the add panel from library metadata instead of the current page array', () => {
    expect(dialogSource).toContain('function quoteLibraryHasItems(')
    expect(dialogSource).toContain('group?.itemCount || items.length')
    expect(dialogSource).toContain('useState(() => !quoteLibraryHasItems(selectedGroup, quoteItemsForGroup))')
    expect(dialogSource).not.toContain('useState(() => !quoteItemsForGroup.length)')
    expect(dialogSource).toContain('catalogLoading')
    expect(dialogSource).toContain('正在载入语录库')
    expect(dialogSource).toContain('pageReady')
    expect(dialogSource).toContain('awaitingQuoteItems')
    expect(dialogSource).toContain('语录分页载入失败')
    expect(dialogSource).toContain('onClick={retryPage}')
  })

  it('keeps virtual quote rows measurable while an item is being edited', () => {
    expect(QUOTE_VIRTUAL_ROW_HEIGHT).toBe(112)
    expect(dialogSource).not.toContain('virtualizationEnabled={!editingQuoteId}')
    expect(enhancementStyles).toMatch(/\.quote-item-list\.virtualized \.quote-item-row \{[\s\S]*height:\s*104px/)
  })

  it('reserves the leftover dialog height for the quote list', () => {
    expect(enhancementStyles).toMatch(/\.quote-editor-panel \{[^}]*display: flex;[^}]*flex-direction: column;/)
    expect(enhancementStyles).toMatch(/\.quote-editor-panel > \* \{[^}]*flex: 0 0 auto;/)
    expect(enhancementStyles).toMatch(/\.quote-editor-panel > \.quote-item-list \{[^}]*flex: 1 1 0;[^}]*min-height: min\(200px, 26dvh\);/)
    expect(enhancementStyles).toMatch(/\.quote-manager > \.quote-manager-body \{[\s\S]*overflow:\s*hidden/)
  })

  it('lays out the four mobile import and export controls as a stable two-column grid', () => {
    expect(enhancementStyles).toMatch(/\.quote-add-content \.button-row \{[\s\S]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/)
  })

  it('loads quote groups on deferred cold start and does not drop them when switching material groups', () => {
    const deferBlock = appDataSource.slice(
      appDataSource.indexOf('if (options.deferResources)'),
      appDataSource.indexOf('// 中文注释：聚合块保持并行'),
    )
    expect(deferBlock).toContain('loadQuoteGroups')
    expect(deferBlock).not.toContain('quoteGroups: []')
    expect(resourceControllerSource).toContain('applyDeferredAppResourcePatches')
    expect(resourceControllerSource).not.toContain('requestId !== dataLoadRequestRef.current')
    expect(dataControllerSource).toContain("!next.deferredResources?.includes('quotes')")
  })
})

describe('quote manager keeps the item list visible', () => {
  it('opens the add panel from library metadata instead of the current page array', () => {
    expect(dialogSource).toContain('function quoteLibraryHasItems(')
    expect(dialogSource).toContain('group?.itemCount || items.length')
    expect(dialogSource).toContain('useState(() => !quoteLibraryHasItems(selectedGroup, quoteItemsForGroup))')
    expect(dialogSource).not.toContain('useState(() => !quoteItemsForGroup.length)')
    expect(dialogSource).toContain('catalogLoading')
    expect(dialogSource).toContain('正在载入语录库')
  })

  it('keeps expanded controls and the quote list reachable on narrow screens', () => {
    expect(enhancementStyles).toMatch(/\.quote-add-disclosure\[open\] \{[^}]*max-height: min\(340px, 46dvh\);[^}]*overflow: auto;/)
    expect(enhancementStyles).toContain('grid-template-rows: auto minmax(0, 1fr)')
    expect(enhancementStyles).toMatch(/@media \(max-width: 1023px\) \{\s*\.quote-manager > \.quote-manager-body \{[^}]*overflow: auto;/)
    expect(enhancementStyles).toMatch(/\.quote-manager > \.quote-manager-body \{[\s\S]*overflow:\s*hidden/)
  })
})
