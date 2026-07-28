import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeResultDisplayMode } from '../db/settings.mjs'
import { normalizeGroupDisplayConfig } from './app-data.mjs'

test('continuous reading mode and code preferences survive server normalization', () => {
  assert.equal(normalizeResultDisplayMode('document'), 'document')
  const config = normalizeGroupDisplayConfig({
    defaultMode: 'document',
    markdown: {
      highlightCode: false,
      showLineNumbers: false,
      showCodeHeader: false,
      maxHighlightChars: 1200,
    },
  })
  assert.equal(config.defaultMode, 'document')
  assert.equal(config.markdown.highlightCode, false)
  assert.equal(config.markdown.showLineNumbers, false)
  assert.equal(config.markdown.showCodeHeader, false)
  assert.equal(config.markdown.maxHighlightChars, 1200)
})
