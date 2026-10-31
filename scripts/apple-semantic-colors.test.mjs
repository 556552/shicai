import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultSemanticColorPair } from './apple-semantic-colors.mjs'

test('reads direct semantic colors and preserves the first default declaration', () => {
  assert.deepEqual(defaultSemanticColorPair('--semantic-warning: light-dark(#AABBCC, #123456);\n--semantic-warning: light-dark(#000000, #FFFFFF);', 'warning'), ['aabbcc', '123456'])
})

test('reads configurable and nested fallback colors without treating the override as a default', () => {
  for (const value of [
    'var(--user-appearance-action, light-dark(#123456, #ABCDEF))',
    'VAR(--user-appearance-action, LIGHT-DARK(#123456, #ABCDEF))',
    'var(--user-appearance-action, var(--theme-action, light-dark(#123456, #ABCDEF)))',
  ]) {
    assert.deepEqual(defaultSemanticColorPair(`--semantic-action-primary: ${value};`, 'action-primary'), ['123456', 'abcdef'])
  }
})

test('rejects missing roles, aliases without fallbacks, malformed colors and unbalanced wrappers', () => {
  for (const value of ['', 'var(--other)', 'light-dark(red, #123456)', 'var(--other, light-dark(#123456, #abcdef)']) {
    assert.throws(() => defaultSemanticColorPair(`--semantic-action-primary: ${value};`, 'action-primary'), /缺少有效默认双色/)
  }
  assert.throws(() => defaultSemanticColorPair('--semantic-warning: light-dark(#123456, #abcdef);', 'action-primary'), /缺少有效默认双色/)
})