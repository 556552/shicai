import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { mimeTypes } from './config.mjs'
import { acceptedEncodingQuality, compressedFileVariant, shouldFallbackMissingStaticToSpa, staticFileAliases } from './http.mjs'

test('content encoding negotiation respects explicit and wildcard quality values', () => {
  assert.equal(acceptedEncodingQuality('gzip, br;q=0.8', 'gzip'), 1)
  assert.equal(acceptedEncodingQuality('gzip;q=0, *;q=0.5', 'gzip'), 0)
  assert.equal(acceptedEncodingQuality('gzip;q=0.4, *;q=0.7', 'br'), 0.7)
  assert.equal(acceptedEncodingQuality('', 'br'), 0)
})

test('precompressed static assets select the highest accepted quality', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-http-'))
  const filePath = path.join(directory, 'asset.js')
  try {
    await Promise.all([writeFile(filePath, ''), writeFile(`${filePath}.br`, ''), writeFile(`${filePath}.gz`, '')])
    const selected = await compressedFileVariant({ headers: { 'accept-encoding': 'br;q=0.4, gzip;q=0.9' } }, filePath)
    assert.equal(selected.encoding, 'gzip')
    assert.equal(selected.filePath, `${filePath}.gz`)
    assert.equal(selected.fileStat.isFile(), true)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('static serving never substitutes a different hashed build asset', async () => {
  const source = await readFile(new URL('./http.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /resolveHashedAssetFallback|readdir\(assetsDir/)
  assert.match(source, /x-app-build-mismatch/)
})

test('well-known static names do not fall back to the SPA shell', () => {
  assert.equal(shouldFallbackMissingStaticToSpa('robots.txt'), false)
  assert.equal(shouldFallbackMissingStaticToSpa('favicon.ico'), false)
  assert.equal(shouldFallbackMissingStaticToSpa('manifest.webmanifest'), false)
  assert.equal(shouldFallbackMissingStaticToSpa('missing-page'), true)
  assert.deepEqual(staticFileAliases('favicon.ico'), ['brand-mark.svg', 'favicon.svg', 'pwa-256.png', 'pwa-192.png'])
  assert.equal(mimeTypes.get('.txt'), 'text/plain;charset=utf-8')
  assert.equal(mimeTypes.get('.webmanifest'), 'application/manifest+json')
})
