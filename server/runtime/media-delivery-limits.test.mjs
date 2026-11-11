import { materialFileGroupSql } from './material-hierarchy.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'

async function source(name) {
  return process.env.PERF_TEST_BASELINE
    ? execFileSync('git', ['show', `HEAD:server/${name}`], { encoding: 'utf8' })
    : readFile(new URL(`../${name}`, import.meta.url), 'utf8')
}
const response = () => {
  const res = new Writable({ write(_chunk, _encoding, callback) { callback() } })
  res.writeHead = () => res
  return res
}

test('download cancelled while stat is pending finishes without opening a source stream', async () => {
  const code = await source('runtime/http.mjs')
  const body = code.slice(code.indexOf('async function sendFile('), code.indexOf('function pipeFileResponse('))
  let release, opened = 0, input
  const gate = new Promise((resolve) => { release = resolve })
  const send = new Function('stat', 'createReadStream', 'SECURITY_HEADERS', `${body}; return sendFile`)(
    async () => { await gate; return { isFile: () => true, size: 1024 * 1024 } },
    () => { opened++; return input = new Readable({ read() { this.push(Buffer.alloc(65536)) } }) }, {},
  )
  const res = response()
  let completed = false
  const pending = send(res, 200, '/fake').then(() => { completed = true })
  res.destroy(); await once(res, 'close'); release()
  await new Promise((resolve) => setImmediate(resolve))
  try { assert.equal(opened, 0); assert.equal(completed, true) }
  finally { input?.destroy(); res.emit('close'); await pending }
})

test('media cancelled during metadata or stat lookup never starts file delivery', async () => {
  const code = await source('media/assets.mjs')
  const body = code.slice(code.indexOf('export async function serveMediaAsset(')).replace('export async function', 'async function')
  for (const stage of ['metadata', 'stat']) {
    let release, delivered = 0
    const gate = new Promise((resolve) => { release = resolve })
    const res = response()
    const serve = new Function('deps', `const { mediaMissingCacheKey, hasCachedMissingMedia, cachedMediaAssetRow,
      resolveMaterialAssetPath, stat, MEDIA_CACHE_SECONDS, pipeMediaFileResponse } = deps; ${body}; return serveMediaAsset`)({
      mediaMissingCacheKey: () => 'key', hasCachedMissingMedia: () => false,
      cachedMediaAssetRow: async () => { if (stage === 'metadata') await gate; return { file_path: '/fake', mime_type: 'image/png' } },
      resolveMaterialAssetPath: (value) => value,
      stat: async () => { if (stage === 'stat') await gate; return { size: 1024, mtimeMs: 0, isFile: () => true } },
      MEDIA_CACHE_SECONDS: 300, pipeMediaFileResponse: () => { delivered++ },
    })
    const pending = serve({ method: 'GET', headers: {} }, res, new URL('http://local/api/media/material/1/original'), {
      withConfiguredConn: (callback) => callback({}), sendJson() {},
    })
    await Promise.resolve(); res.destroy(); await once(res, 'close'); release(); await pending
    assert.equal(delivered, 0)
  }
})

test('binary library resources do not query or parse unrelated upload metadata', async () => {
  const code = await source('media/library-files.mjs')
  const body = code.slice(code.indexOf('export async function serveLibraryFile(')).replace('export async function', 'async function')
  const range = code.slice(code.indexOf('export function parseLibraryRange('), code.indexOf('export function rewriteLibrarySnapshot(')).replace('export function', 'function')
  let fullRows = 0, metadataReads = 0
  const file = { id: 1, file_name: 'document.html', mime_type: 'text/html', preview_path: null }
  Object.defineProperty(file, 'metadata_json', { get() { metadataReads++; return '{}' } })
  const conn = { execute: async (sql) => {
    if (sql.includes('FROM library_files f')) { if (/SELECT f\.\*/.test(sql)) fullRows++; return [[file]] }
    assert.ok(!sql.includes('metadata_json'))
    return [[{ id: 2, file_id: 1, file_path: '/fake', mime_type: 'image/png', content_hash: 'abc' }]]
  } }
  const serve = new Function('materialFileGroupSql', 'resolveLibraryFilePath', 'stat', `${range}; ${body}; return serveLibraryFile`)(
    materialFileGroupSql, (value) => value, async () => ({ size: 1024, mtime: new Date(0), mtimeMs: 0, isFile: () => true }),
  )
  for (let index = 0; index < 100; index++) await serve({ method: 'HEAD', headers: {} }, response(),
    new URL('http://local/api/library-files/1/resources/2'), { withConfiguredConn: (handler) => handler(conn), sendJson() {} })
  assert.equal(fullRows, 0)
  assert.equal(metadataReads, 0)
})