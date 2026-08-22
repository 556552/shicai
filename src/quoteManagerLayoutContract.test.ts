import { describe, expect, it } from 'vitest'
import dialogSource from './modules/quoteManagerDialog.tsx?raw'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const enhancementStyles = readFileSync(
  new URL('./styles/apple-quote-manager-enhancements.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

describe('quote manager keeps the item list visible', () => {
  it('opens the add panel from library metadata instead of the current page array', () => {
    expect(dialogSource).toContain('function quoteLibraryHasItems(')
    expect(dialogSource).toContain('group?.itemCount || items.length')
    expect(dialogSource).toContain('useState(() => !quoteLibraryHasItems(selectedGroup, quoteItemsForGroup))')
    expect(dialogSource).not.toContain('useState(() => !quoteItemsForGroup.length)')
  })

  it('reserves the leftover dialog height for the quote list', () => {
    expect(enhancementStyles).toContain('grid-template-rows: auto auto auto minmax(min(220px, 28dvh), 1fr)')
    expect(enhancementStyles).toContain('grid-template-rows: auto minmax(0, 1fr)')
    expect(enhancementStyles).toContain('min-height: min(220px, 28dvh)')
    expect(enhancementStyles).toContain('max-height: min(240px, 34dvh)')
    expect(enhancementStyles).toMatch(/\.quote-manager > \.quote-manager-body \{[\s\S]*overflow:\s*hidden/)
  })
})
