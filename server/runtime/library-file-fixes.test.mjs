import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import test, { after } from 'node:test'
import { zipSync, strToU8 } from 'fflate'
import iconv from 'iconv-lite'

const directory = await mkdtemp(path.join(os.tmpdir(), 'library-file-fixes-'))
process.env.APP_DATA_DIR = directory
process.env.LIBRARY_FILE_DISK_WATERMARK_BYTES = '0'
process.env.LIBRARY_FILE_ARCHIVE_EXTERNAL = '1'
process.env.LIBRARY_FILE_TEXT_MAX_BYTES = '4096'
process.env.LIBRARY_FILE_MAX_RESOURCES = '10'
process.env.LIBRARY_FILE_BUNDLE_MAX_BYTES = '1024'
process.env.LIBRARY_FILE_EXTERNAL_ARCHIVE_TIMEOUT_MS = '1000'
process.env.LIBRARY_FILE_EXTERNAL_CONCURRENCY = '4'
const { extractLibraryArchive, safeLibraryRelativePath } = await import('./library-file-archive.mjs')
const { markdownFileOutline } = await import('./library-file-outline.mjs')
const { readLibraryText, decodeLibraryText } = await import('./library-file-text.mjs')
const { docxReadingPreview } = await import('./library-file-docx.mjs')
const { libraryNativeDocument, libraryReadingUrlResolver } = await import('./library-file-reading.mjs')
const { buildLibraryFilePreview, libraryExternalLinks } = await import('./library-file-preview.mjs')
const { rewriteLibrarySnapshot, libraryPreviewTicket, libraryTicketAllowsRequest, resolveLibraryFilePath } = await import('../media/library-files.mjs')
after(() => rm(directory, { recursive: true, force: true }))
const digest = (value) => createHash('sha256').update(value).digest('hex')
async function object(name, bytes) {
  const filePath = `uploads/library-files/fixture/${name}`
  await mkdir(path.dirname(path.join(directory, filePath)), { recursive: true })
  await writeFile(path.join(directory, filePath), bytes)
  return { file_name: name, relative_path: name, file_path: filePath, file_size: Buffer.byteLength(bytes), content_hash: digest(bytes) }
}
function namedZip(name, content, unicodeName) {
  const bytes = Buffer.from(content), checksum = crc32(bytes)
  const extra = unicodeName ? Buffer.concat([Buffer.from([0x75, 0x70]), Buffer.alloc(2), Buffer.from([1]), Buffer.alloc(4), Buffer.from(unicodeName)]) : Buffer.alloc(0)
  if (extra.length) { extra.writeUInt16LE(extra.length - 4, 2); extra.writeUInt32LE(crc32(name), 5) }
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(checksum, 14); local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22)
  local.writeUInt16LE(name.length, 26); local.writeUInt16LE(extra.length, 28)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(checksum, 16); central.writeUInt32LE(bytes.length, 20); central.writeUInt32LE(bytes.length, 24)
  central.writeUInt16LE(name.length, 28); central.writeUInt16LE(extra.length, 30)
  const beforeDirectory = Buffer.concat([local, name, extra, bytes]), directoryBytes = Buffer.concat([central, name, extra]), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(directoryBytes.length, 12); end.writeUInt32LE(beforeDirectory.length, 16)
  return Buffer.concat([beforeDirectory, directoryBytes, end])
}

test('legacy ZIP names, Unicode Path extra, CP437 and harmless dot paths keep directory identity', async () => {
  const expected = '资料/说明.md'
  for (const [index, encoding, extra] of [[0, 'gbk', false], [1, 'gbk', true], [2, 'cp437', false]]) {
    const name = encoding === 'cp437' ? 'café/README.md' : expected
    const archive = path.join(directory, `legacy-${index}.zip`)
    await writeFile(archive, namedZip(iconv.encode(name, encoding), '# bytes unchanged', extra ? name : null))
    const result = await extractLibraryArchive(archive, path.join(directory, `legacy-${index}`), { encoding: extra ? 'cp437' : encoding })
    assert.equal(result.files[0].relativePath, name)
    assert.equal(await readFile(result.files[0].sourcePath, 'utf8'), '# bytes unchanged')
  }
  assert.equal(safeLibraryRelativePath('./docs/./README.md'), 'docs/README.md')
  for (const unsafe of ['./../secret', 'docs/../secret', '/secret', 'C:/secret']) assert.throws(() => safeLibraryRelativePath(unsafe), /路径/)
})

test('text reading honors UTF16 BOM and configurable legacy encoding without rewriting source bytes', async () => {
  const content = '# 中文\n正文'
  for (const encoding of ['utf-16le', 'utf-16be']) {
    const bytes = iconv.encode(content, encoding, { addBOM: true }), file = await object(`bom-${encoding}.md`, bytes)
    assert.equal(await readLibraryText(resolveLibraryFilePath(file.file_path)), content)
    assert.deepEqual(await readFile(resolveLibraryFilePath(file.file_path)), bytes)
  }
  assert.equal(decodeLibraryText(iconv.encode(content, 'gbk'), 'gbk'), content)
  assert.throws(() => decodeLibraryText(Buffer.from([0xff]), 'utf8'), /UTF-8/)
  const large = await object('large.txt', 'a'.repeat(4097))
  await assert.rejects(readLibraryText(resolveLibraryFilePath(large.file_path)), (error) => error.statusCode === 413)
})

test('AST outlines include nested and HTML headings, match fence lengths and strip inline markup', () => {
  const source = '> ## **引用** `code`\n\n- ### *列表*\n\n<h2\n id=x><em>HTML</em></h2>\n\n````md\n# hidden\n```\n# still hidden\n````\n\nVisible\n======='
  assert.deepEqual(markdownFileOutline(source).map((entry) => [entry.title, entry.level, entry.target]), [['引用 code', 2, 'line:1'], ['列表', 3, 'line:3'], ['HTML', 2, 'line:5'], ['Visible', 1, 'line:14']])
  assert.deepEqual(libraryExternalLinks('```html\n<img src=https://example.com/fake.png>\n```\n![real][p]\n[p]: https://example.com/real.png'), ['https://example.com/real.png'])
})

test('DOCX multiple table headings retain actual row positions and deep levels', async () => {
  const heading = (title, level) => `<w:p><w:pPr><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:r><w:t>${title}</w:t></w:r></w:p>`
  const xml = `<w:document><w:body>${heading('Above', 1)}<w:tbl><w:tr><w:tc>${heading('Same', 2)}${heading('Same', 3)}</w:tc><w:tc>${heading('Cell', 7)}</w:tc></w:tr><w:tr><w:tc>${heading('Row two', 9)}</w:tc></w:tr></w:tbl>${heading('Below', 1)}</w:body></w:document>`
  const document = path.join(directory, 'table-headings.xml'); await writeFile(document, xml)
  const result = await docxReadingPreview({ files: [{ relativePath: 'word/document.xml', sourcePath: document, size: Buffer.byteLength(xml) }] })
  assert.deepEqual(result.outline.map((entry) => [entry.title, entry.level, entry.target]), [['Above', 1, 'line:1'], ['Same', 2, 'line:3'], ['Same', 3, 'line:3'], ['Cell', 7, 'line:3'], ['Row two', 9, 'line:5'], ['Below', 1, 'line:7']])
})

test('HTML/CSS rewrite parses unquoted attributes, entities and quoted spaces and removes active local content', () => {
  const url = new URL(`http://localhost/api/library-files/9/preview?ticket=${libraryPreviewTicket(9)}`)
  const row = { file_id: 9, relative_path: 'site/index.html' }
  const html = rewriteLibrarySnapshot('<script>bad()</script><h2 id=existing>Title</h2><link href=styles/main.css><img src="images/a&amp;b.png" onerror=bad()><div style=\'background:url("images/a b.png")\'>text</div>', row, url)
  assert.match(html, /package\/site\/styles\/main.css\?ticket=/)
  assert.match(html, /package\/site\/images\/a%26b.png\?ticket=/)
  assert.match(html, /package\/site\/images\/a%20b.png\?ticket=/)
  assert.doesNotMatch(html, /script|onerror/)
  assert.match(html, /id="existing"/)
  const local = rewriteLibrarySnapshot('@import "nested/a b.css";p{background:url("../images/a b.png");src:url(file:///etc/passwd)}', { file_id: 9, relative_path: 'site/styles/main.css' }, url, false, true)
  assert.match(local, /nested\/a%20b.css/); assert.match(local, /\.\.\/images\/a%20b.png/); assert.doesNotMatch(local, /file:\/\/\//)
})

test('native document keeps Markdown table/list/code/math/inline HTML and resolves images to exact resource IDs', () => {
  const resources = [{ id: 31, relative_path: 'docs/image.png', role: 'resource' }]
  const resolve = libraryReadingUrlResolver({ file_id: 9, relative_path: 'docs/README.md' }, resources, 'session.test')
  const result = libraryNativeDocument('> # **Title**\n\n- item\n\n| A | B |\n|---|---|\n| x | y |\n\n```js\nlet x=1\n```\n\n$E=mc^2$\n\n![Image](image.png)\n\n<strong>inline HTML</strong><script>bad()</script>\n\n<video><source src=movie.mp4></video>', 'text/markdown', resolve)
  const nodes = []; const visit = (node) => { nodes.push(node); for (const child of node.children || []) visit(child) }; result.nodes.forEach(visit)
  for (const type of ['heading', 'strong', 'blockquote', 'list', 'table', 'tableRow', 'tableCell', 'code', 'inlineMath', 'image']) assert.ok(nodes.some((node) => node.type === type), type)
  assert.equal(nodes.find((node) => node.type === 'image').url, '/api/library-files/9/resources/31?ticket=session.test')
  assert.equal(nodes.find((node) => node.type === 'code').lang, 'js')
  assert.match(nodes.find((node) => node.type === 'media').url, /package\/docs\/movie\.mp4\?ticket=session\.test/)
  assert.deepEqual(result.outline.map((entry) => [entry.title, entry.target]), [['Title', 'line:1']])
  assert.doesNotMatch(JSON.stringify(result), /bad\(\)/)
})

test('full Markdown/HTML package archives secondary dependencies and cached CSS retry fills missing fonts', async () => {
  const bundle = zipSync({ 'README.md': strToU8('# Main\n[Chapter](docs/chapter.md)'), 'docs/chapter.md': strToU8('# Chapter\n![Remote](https://example.com/chapter.png)'), 'site/index.html': strToU8('<link href=https://example.com/main.css>'), 'empty/deep/': new Uint8Array() })
  const original = await object('book.zip', bundle), calls = []
  const css = Buffer.from('@font-face{src:url(font.woff2)}')
  const fakeFetch = async (url) => { calls.push(url); if (url.endsWith('.woff2')) throw new Error('temporary font failure'); return { buffer: url.endsWith('.css') ? css : Buffer.from('image bytes'), mimeType: url.endsWith('.css') ? 'text/css' : 'image/png', finalUrl: url } }
  const first = await buildLibraryFilePreview({ ...original, mime_type: 'application/zip', metadata_json: '{"archiveExternal":true}' }, [], { fetchExternal: fakeFetch })
  assert.ok(first.metadata.resourceLinks['https://example.com/chapter.png'])
  assert.equal(first.metadata.archiveWarnings.length, 1)
  assert.ok(first.metadata.directories.includes('empty/deep')); assert.ok(first.metadata.directories.includes('docs'))
  calls.length = 0
  const second = await buildLibraryFilePreview({ ...original, mime_type: 'application/zip', metadata_json: JSON.stringify(first.metadata) }, first.resources, { fetchExternal: async (url) => { calls.push(url); return { buffer: Buffer.from('font bytes'), mimeType: 'font/woff2', finalUrl: url } } })
  assert.deepEqual(calls, ['https://example.com/font.woff2'])
  assert.ok(second.metadata.resourceLinks['https://example.com/font.woff2'])
  assert.deepEqual(second.metadata.archiveWarnings, [])
})

test('already cached external links at unique resource limit need no new objects or resource quota', async () => {
  const first = await object('cached-a.png', 'a'), second = await object('cached-b.png', 'b')
  const resources = [first, second, ...await Promise.all(Array.from({ length: 8 }, (_, index) => object(`dummy-${index}.bin`, 'd')))].map((resource) => ({ ...resource, role: 'resource', mime_type: 'image/png' }))
  const file = await object('cached.md', '![A](https://example.com/a.png)\n![B](https://example.com/b.png)')
  const result = await buildLibraryFilePreview({ ...file, mime_type: 'text/markdown', metadata_json: JSON.stringify({ archiveExternal: true, resourceLinks: { 'https://example.com/a.png': first.relative_path, 'https://example.com/b.png': second.relative_path } }) }, resources, { fetchExternal: async () => { throw new Error('must reuse cached bytes') } })
  assert.deepEqual(result.resources, []); assert.deepEqual(result.metadata.archiveWarnings, [])
})

test('external downloads run with bounded concurrency and preserve partial results at deadline', async () => {
  const source = Array.from({ length: 7 }, (_, index) => `![${index}](https://example.com/concurrent-${index}.png)`).join('\n')
  const file = await object('concurrent.md', source)
  let active = 0, peak = 0
  const fetched = []
  const result = await buildLibraryFilePreview({ ...file, mime_type: 'text/markdown', metadata_json: '{"archiveExternal":true}' }, [], {
    fetchExternal: async (url) => {
      active += 1; peak = Math.max(peak, active); fetched.push(url)
      try { await new Promise((resolve) => setTimeout(resolve, 10)) } finally { active -= 1 }
      return { buffer: Buffer.from(url), mimeType: 'image/png', finalUrl: url }
    },
  })
  assert.equal(peak, 4)
  assert.equal(fetched.length, 7)
  assert.equal(result.resources.length, 7)
  assert.deepEqual(result.metadata.archiveWarnings, [])

  const timeoutFile = await object('timeout.md', Array.from({ length: 6 }, (_, index) => `![${index}](https://example.com/timeout-${index}.png)`).join('\n'))
  const calls = [], aborted = []
  const started = Date.now()
  const partial = await buildLibraryFilePreview({ ...timeoutFile, mime_type: 'text/markdown', metadata_json: '{"archiveExternal":true}' }, [], {
    fetchExternal: (url, { signal }) => {
      calls.push(url)
      if (url.endsWith('0.png')) return Promise.resolve({ buffer: Buffer.from('ok'), mimeType: 'image/png', finalUrl: url })
      return new Promise((_, reject) => signal.addEventListener('abort', () => { aborted.push(url); reject(new Error('aborted')) }, { once: true }))
    },
  })
  assert.ok(Date.now() - started < 2500, '外链整体期限未生效')
  assert.equal(calls.length, 4)
  assert.equal(aborted.length, 3)
  assert.equal(partial.resources.length, 1)
  assert.equal(partial.metadata.archiveWarnings.length, 5)
  assert.ok(partial.metadata.resourceLinks['https://example.com/timeout-0.png'])
})

test('parallel downloads enforce the resource budget in discovery order', async () => {
  const resources = await Promise.all(Array.from({ length: 9 }, (_, index) => object(`budget-${index}.bin`, 'x')))
  const existing = resources.map((resource) => ({ ...resource, role: 'resource', mime_type: 'application/octet-stream' }))
  const file = await object('budget.md', '![first](https://example.com/first.png)\n![second](https://example.com/second.png)')
  const completed = []
  const result = await buildLibraryFilePreview({ ...file, mime_type: 'text/markdown', metadata_json: '{"archiveExternal":true}' }, existing, {
    fetchExternal: async (url) => {
      await new Promise((resolve) => setTimeout(resolve, url.endsWith('first.png') ? 30 : 1))
      completed.push(url)
      return { buffer: Buffer.from(url), mimeType: 'image/png', finalUrl: url }
    },
  })
  assert.ok(completed[0].endsWith('second.png'))
  assert.equal(result.resources.length, 1)
  assert.ok(result.metadata.resourceLinks['https://example.com/first.png'])
  assert.equal(result.metadata.resourceLinks['https://example.com/second.png'], undefined)
  assert.equal(result.metadata.archiveWarnings.length, 1)
  assert.match(result.metadata.archiveWarnings[0], /数量预算/)
})

test('parallel downloads enforce the total byte budget in discovery order', async () => {
  const file = await object('bytes.md', '![first](https://example.com/bytes-first.png)\n![second](https://example.com/bytes-second.png)')
  const result = await buildLibraryFilePreview({ ...file, mime_type: 'text/markdown', metadata_json: '{"archiveExternal":true}' }, [], {
    fetchExternal: async (url) => {
      await new Promise((resolve) => setTimeout(resolve, url.endsWith('first.png') ? 30 : 1))
      return { buffer: Buffer.alloc(700), mimeType: 'image/png', finalUrl: url }
    },
  })
  assert.equal(result.resources.length, 1)
  assert.ok(result.metadata.resourceLinks['https://example.com/bytes-first.png'])
  assert.equal(result.metadata.resourceLinks['https://example.com/bytes-second.png'], undefined)
  assert.equal(result.metadata.archiveWarnings.length, 1)
  assert.match(result.metadata.archiveWarnings[0], /容量预算/)
})

test('persistent legacy signing secret survives independent processes and server restarts', async () => {
  const run = promisify(execFile)
  const script = "import {libraryPreviewTicket,libraryTicketAllowsRequest} from './server/media/library-files.mjs';const ticket=process.env.AUDIT_TICKET||libraryPreviewTicket(9);console.log(JSON.stringify({ticket,valid:libraryTicketAllowsRequest(new URL('http://localhost/api/library-files/9/original?ticket='+ticket))}))"
  const initial = JSON.parse((await run(process.execPath, ['--input-type=module', '-e', script], { cwd: path.resolve(import.meta.dirname, '../..'), env: { ...process.env, APP_DATA_DIR: directory } })).stdout)
  assert.equal(libraryTicketAllowsRequest(new URL(`http://localhost/api/library-files/9/original?ticket=${initial.ticket}`)), true)
  const another = JSON.parse((await run(process.execPath, ['--input-type=module', '-e', script], { cwd: path.resolve(import.meta.dirname, '../..'), env: { ...process.env, APP_DATA_DIR: directory, AUDIT_TICKET: initial.ticket } })).stdout)
  assert.equal(another.valid, true)
})