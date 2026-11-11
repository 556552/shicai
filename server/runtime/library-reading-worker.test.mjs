import { materialFileGroupSql } from './material-hierarchy.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Writable } from 'node:stream'
import test from 'node:test'
import { renderLibraryReading } from './library-reading-worker-client.mjs'
import { libraryMarkdownHtml, libraryNativeDocument, libraryReadingUrlResolver } from './library-file-reading.mjs'
import { transformLibraryHtml, transformLibraryCss } from './library-file-html.mjs'

const context = { row: { file_id: 7, relative_path: 'docs/readme.md', resource_links: {} },
  resources: [{ id: 9, relative_path: 'images/example.png', role: 'resource' }], ticket: 'test-ticket', local: false }

test('reading worker preserves native nodes, offsets, URL rewriting and HTML/CSS sanitization', async () => {
  const samples = [
    ['text/markdown', '# 标题\n\n**正文** [图片](../images/example.png)\n\n<script>alert(1)</script>\n\n```js\nconst a = 1\n```'],
    ['text/html', '<h2>标题</h2><img src="../images/example.png" onerror="bad()"><iframe src="https://bad.invalid"></iframe><style>a{background:url(../images/example.png)}</style>'],
    ['text/css', '@import "../style.css";a{background:url(../images/example.png)}'],
  ]
  for (const [mimeType, source] of samples) for (const local of [false, true]) {
    const payload = { ...context, source, mimeType, local }
    const resolver = libraryReadingUrlResolver(context.row, context.resources, context.ticket, local)
    if (mimeType !== 'text/css') assert.deepEqual(await renderLibraryReading({ ...payload, mode: 'native' }), libraryNativeDocument(source, mimeType, resolver))
    const mode = mimeType === 'text/css' ? 'css' : 'html'
    const expected = mode === 'css' ? transformLibraryCss(source, resolver)
      : transformLibraryHtml(mimeType === 'text/markdown' ? libraryMarkdownHtml(source) : source, resolver)
    assert.equal(await renderLibraryReading({ ...payload, mode }), expected)
  }
})

test('large document parsing yields the server loop and cancellation leaves subsequent reads usable', async () => {
  let ticked = false
  setImmediate(() => { ticked = true })
  const payload = { ...context, source: '# 标题\n\n正文 **粗体**\n\n'.repeat(8000), mimeType: 'text/markdown', mode: 'native' }
  const first = renderLibraryReading(payload)
  await first
  assert.equal(ticked, true)
  const controller = new AbortController()
  const cancelled = renderLibraryReading(payload, { signal: controller.signal })
  controller.abort(new Error('cancel reading'))
  await assert.rejects(cancelled, /cancel reading/)
  assert.ok((await renderLibraryReading({ ...payload, source: '# 恢复' })).outline.length > 0)
})

test('desktop resource manifests include both reading and random workers', async () => {
  const files = await Promise.all(['../../scripts/bundle-local-service.mjs', '../../src-tauri/tauri.conf.json', '../../apple-client/project.yml']
    .map((name) => readFile(new URL(name, import.meta.url), 'utf8')))
  for (const name of ['library-reading-worker.mjs', 'random-worker.mjs']) for (const file of files) assert.ok(file.includes(name))
})

test('library reading route preserves metadata outline and local HTML through the worker', async () => {
  const code = await readFile(new URL('../media/library-files.mjs', import.meta.url), 'utf8')
  const body = code.slice(code.indexOf('export async function serveLibraryFile(')).replace('export async function', 'async function')
  const source = '# 标题\n\n![图片](../images/example.png)'
  const metadata = { readingRelativePath: 'docs/readme.md', documentOutline: [{ id: 'imported', text: '原目录', level: 1 }] }
  const file = { id: 7, file_id: 7, file_name: 'readme.md', relative_path: 'docs/readme.md', file_path: '/fake', mime_type: 'text/markdown', content_hash: 'abc', metadata_json: JSON.stringify(metadata) }
  const conn = {
    execute: async (sql) => [[sql.includes('SELECT metadata_json') ? { metadata_json: JSON.stringify(metadata) } : file]],
    query: async () => [context.resources],
  }
  const deps = { materialFileGroupSql, resolveLibraryFilePath: (value) => value, stat: async () => ({ size: source.length, mtime: new Date(0), isFile: () => true }),
    readLibraryText: async () => source, renderLibraryReading, libraryPreviewTicket: () => context.ticket,
    LIBRARY_FILE_TEXT_ENCODING: 'utf-8', LIBRARY_FILE_TEXT_MAX_BYTES: 8 * 1024 * 1024 }
  const serve = new Function(...Object.keys(deps), `${body}; return serveLibraryFile`)(...Object.values(deps))
  for (const format of ['native', 'local']) {
    const chunks = []
    const res = new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done() } })
    let status, json
    res.writeHead = (value) => { status = value; return res }
    await serve({ method: 'GET', headers: {} }, res,
      new URL(`http://local/api/library-files/7/${format === 'native' ? 'reading' : 'original?reading=local'}`), {
        withConfiguredConn: (callback) => callback(conn), sendJson(_res, value, result) { status = value; json = result },
      })
    assert.equal(status, 200)
    const resolver = libraryReadingUrlResolver({ ...file, resource_links: {} }, context.resources, context.ticket, format === 'local')
    if (format === 'native') assert.deepEqual(json, { ...libraryNativeDocument(source, file.mime_type, resolver),
      outline: metadata.documentOutline, resourcePath: file.relative_path, textEncoding: 'utf-8', textMaxBytes: 8 * 1024 * 1024 })
    else assert.equal(Buffer.concat(chunks).toString(), transformLibraryHtml(libraryMarkdownHtml(source), resolver))
  }
})