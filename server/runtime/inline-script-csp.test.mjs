import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  applyInlineScriptHashes,
  extractInlineScriptHashes,
  resolveConfiguredCsp,
  sha256SourceToken,
} from './inline-script-csp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_CSP = "default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'"

describe('inline-script-csp', () => {
  it('treats an empty env value as the default policy, not as “disable CSP”', () => {
    assert.equal(resolveConfiguredCsp('', DEFAULT_CSP), DEFAULT_CSP)
    assert.equal(resolveConfiguredCsp('   ', DEFAULT_CSP), DEFAULT_CSP)
    assert.equal(resolveConfiguredCsp(undefined, DEFAULT_CSP), DEFAULT_CSP)
    assert.equal(resolveConfiguredCsp("script-src 'none'", DEFAULT_CSP), "script-src 'none'")
  })

  it('adds sha256 tokens for the first-paint theme script in index.html', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const hashes = extractInlineScriptHashes(html)
    assert.equal(hashes.length, 1)
    assert.match(hashes[0], /^'sha256-[A-Za-z0-9+/=]+'$/)
    const resolved = applyInlineScriptHashes(DEFAULT_CSP, hashes)
    assert.match(resolved, /script-src 'self' 'sha256-/)
    assert.ok(resolved.includes(hashes[0]))
  })

  it('does not add hashes when script-src already allows unsafe-inline', () => {
    const csp = "script-src 'self' 'unsafe-inline'"
    assert.equal(applyInlineScriptHashes(csp, ["'sha256-abc'"]), csp)
  })

  it('hashes the exact script body Chrome would hash', () => {
    const source = 'document.documentElement.setAttribute("data-theme","dark")'
    assert.equal(sha256SourceToken(source), sha256SourceToken(source))
    assert.notEqual(sha256SourceToken(source), sha256SourceToken(`${source} `))
  })
})
