import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { after } from 'node:test'
import { zipSync, strToU8 } from 'fflate'

const directory = await mkdtemp(path.join(os.tmpdir(), 'library-files-test-'))
process.env.APP_DATA_DIR = directory
process.env.LIBRARY_FILE_DISK_WATERMARK_BYTES = '0'
process.env.LIBRARY_FILE_ARCHIVE_EXTERNAL = '0'
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { createLibraryFileReadSessionsSchema } = await import('./library-file-read-sessions.mjs')
const { createLibraryFilesSchema } = await import('./library-file-schema.mjs')
const { createLibraryFilesRepository, BINARY_LIBRARY_UPLOAD } = await import('../domain/libraryfiles.repository.mjs')
const { safeLibraryRelativePath, extractLibraryArchive } = await import('./library-file-archive.mjs')
const { markdownFileOutline } = await import('./library-file-outline.mjs')
const { docxReadingPreview } = await import('./library-file-docx.mjs')
const { copyLibraryFilesForGroup, removeUnreferencedLibraryFilePaths } = await import('./library-file-backup.mjs')
const { fetchLibraryExternalResource } = await import('./library-file-external.mjs')
const { libraryExternalLinks } = await import('./library-file-preview.mjs')
const { setLibraryFilePreviewChangeListener } = await import('./library-file-jobs.mjs')
const { libraryPreviewTicket, libraryTicketAllowsRequest, parseLibraryRange, resolveLibraryFilePath,
  rewriteLibrarySnapshot, serveLibraryFile } = await import('../media/library-files.mjs')
after(() => rm(directory, { recursive: true, force: true }))

test('ZIP keeps complete Unicode paths and file bytes, rejects traversal, symlinks and expansion overruns', async () => {
  const archivePath = path.join(directory, 'bundle.zip')
  const markdown = '# 文档\n![图](../../图片/示例.bin)\n'
  const binary = new Uint8Array([0, 255, 1, 129])
  await writeFile(archivePath, zipSync({ '文档/第一层/说明.md': strToU8(markdown), '图片/示例.bin': binary, '空目录/': new Uint8Array() }))
  const result = await extractLibraryArchive(archivePath, path.join(directory, 'extracted'))
  assert.deepEqual(result.directories, ['空目录'])
  assert.equal(result.files[0].relativePath, '文档/第一层/说明.md')
  assert.equal(await readFile(result.files[0].sourcePath, 'utf8'), markdown)
  assert.deepEqual(new Uint8Array(await readFile(result.files[1].sourcePath)), binary)
  await assert.rejects(extractLibraryArchive(archivePath, path.join(directory, 'oversized'), { maxBytes: 2 }), /容量预算/)
  for (const unsafe of ['../escape', '/absolute.txt', 'C:/file', 'safe/../escape', 'safe//file', 'a\u0000b']) assert.throws(() => safeLibraryRelativePath(unsafe), /路径无效/)
  const unsafeArchive = path.join(directory, 'unsafe.zip')
  await writeFile(unsafeArchive, zipSync({ '../escape.txt': strToU8('evil') }))
  await assert.rejects(extractLibraryArchive(unsafeArchive, path.join(directory, 'unsafe')), /路径无效/)
  const symlinkArchive = path.join(directory, 'symlink.zip')
  await writeFile(symlinkArchive, zipSync({ 'shortcut': [strToU8('../outside'), { os: 3, attrs: 0xa1ff0000 }] }))
  await assert.rejects(extractLibraryArchive(symlinkArchive, path.join(directory, 'symlink')), /符号链接/)
})

test('Markdown outline preserves full hierarchy and ignores code fences', () => {
  const outline = markdownFileOutline('# 根\n## 子\n#### 孙\n```md\n# 假标题\n```\n## 另一个\n正文\n===\n')
  assert.deepEqual(outline.map((item) => [item.title, item.level, item.parentId, item.target]), [
    ['根', 1, null, 'line:1'], ['子', 2, 'outline-1', 'line:2'], ['孙', 4, 'outline-2', 'line:3'],
    ['另一个', 2, 'outline-1', 'line:7'], ['正文', 1, null, 'line:8'],
  ])
})

test('DOCX reading fallback includes headings, paragraphs, tables and embedded images', async () => {
  const document = path.join(directory, 'document.xml')
  const relationships = path.join(directory, 'document.rels')
  const styles = path.join(directory, 'styles.xml')
  await writeFile(document, '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="CustomHeading"/></w:pPr><w:r><w:t>一级 &amp; 标题</w:t></w:r></w:p><w:p><w:r><w:t>全部正文</w:t></w:r><a:blip r:embed="rId1"/></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>表格正文</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>')
  await writeFile(styles, '<w:styles><w:style w:styleId="Heading1"><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:styleId="CustomHeading"><w:basedOn w:val="Heading1"/></w:style></w:styles>')
  await writeFile(relationships, '<Relationships><Relationship Id="rId1" Target="media/图片.png"/></Relationships>')
  const reading = await docxReadingPreview({ files: [
    { relativePath: 'word/document.xml', sourcePath: document, size: 700 },
    { relativePath: 'word/styles.xml', sourcePath: styles, size: 500 },
    { relativePath: 'word/_rels/document.xml.rels', sourcePath: relationships, size: 300 },
    { relativePath: 'word/media/图片.png', sourcePath: '/unused', size: 1 },
  ] })
  assert.match(reading.content, /# 一级 & 标题/)
  assert.match(reading.content, /全部正文/)
  assert.match(reading.content, /表格正文/)
  assert.match(reading.content, /!\[图片.png\]\(word\/media\/图片.png\)/)
  assert.equal(reading.outline[0].level, 1)
})

test('DOCX repeated headings point to their own serialized lines and preserve levels seven through nine', async () => {
  const document = path.join(directory, 'repeated-document.xml')
  const styles = path.join(directory, 'repeated-styles.xml')
  const heading = (level) => `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr><w:r><w:t>重复标题</w:t></w:r></w:p>`
  await writeFile(document, `<w:document><w:body><w:p><w:r><w:t>正文包含重复标题</w:t></w:r></w:p>${heading(1)}${heading(1)}${heading(7)}${heading(8)}${heading(9)}</w:body></w:document>`)
  await writeFile(styles, `<w:styles>${[1, 7, 8, 9].map((level) => `<w:style w:styleId="Heading${level}"><w:pPr><w:outlineLvl w:val="${level - 1}"/></w:pPr></w:style>`).join('')}</w:styles>`)
  const reading = await docxReadingPreview({ files: [
    { relativePath: 'word/document.xml', sourcePath: document, size: 2000 },
    { relativePath: 'word/styles.xml', sourcePath: styles, size: 1000 },
  ] })
  assert.deepEqual(reading.outline.map((entry) => [entry.level, entry.target]), [[1, 'line:3'], [1, 'line:5'], [7, 'line:7'], [8, 'line:9'], [9, 'line:11']])
})

test('external archive refuses private addresses before making an HTTP connection', async () => {
  await assert.rejects(fetchLibraryExternalResource('http://127.0.0.1/image.png'), /内网/)
  await assert.rejects(fetchLibraryExternalResource('http://[::1]/image.png'), /内网/)
})

test('external archive includes image variants, audio, video, posters, styles and file attachments without crawling pages', () => {
  const links = libraryExternalLinks('[网页](https://example.com/article)\n[PDF](https://example.com/a.pdf)\n[ZIP][附件]\n[附件]: https://example.com/all.zip\n![图](https://example.com/a.png)\n<img src="https://example.com/a.png" srcset="https://example.com/a@2x.png 2x">\n<video src="https://example.com/a.mp4" poster="https://example.com/poster.jpg"><source src="https://example.com/a.webm"></video>\n<audio src="https://example.com/a.mp3"></audio><link href="https://example.com/style.css"><style>body{background:url(https://example.com/background.png)}</style>')
  assert.deepEqual(links.sort(), ['a.pdf', 'all.zip', 'a.png', 'a@2x.png', 'a.mp4', 'poster.jpg', 'a.webm', 'a.mp3', 'style.css', 'background.png'].map((name) => `https://example.com/${name}`).sort())
})

test('short preview tickets are file scoped; HTML and nested CSS preserve inherited authorization', () => {
  const ticket = libraryPreviewTicket(9)
  assert.equal(libraryTicketAllowsRequest(new URL(`http://localhost/api/library-files/9/package/a.png?ticket=${ticket}`)), true)
  assert.equal(libraryTicketAllowsRequest(new URL(`http://localhost/api/library-files/10/package/a.png?ticket=${ticket}`)), false)
  assert.equal(libraryTicketAllowsRequest(new URL(`http://localhost/api/library-files/9/package/a.png?ticket=${ticket}bad`)), false)
  const url = new URL(`http://localhost/api/library-files/9/package/site/index.html?ticket=${ticket}`)
  const html = rewriteLibrarySnapshot('<link href="styles/theme.css"><img srcset="../图片/a.png 1x, ../图片/b.png 2x">', { file_id: 9, relative_path: 'site/index.html' }, url)
  assert.match(html, /package\/site\/styles\/theme.css\?ticket=/)
  assert.match(html, /%E5%9B%BE%E7%89%87\/a.png\?ticket=/)
  const css = rewriteLibrarySnapshot('@import "nested/colors.css";body{background:url(../../图片/a.png)}', { file_id: 9, relative_path: 'site/styles/theme.css' }, url, false)
  assert.match(css, /package\/site\/styles\/nested\/colors.css\?ticket=/)
  assert.match(css, /package\/%E5%9B%BE%E7%89%87\/a.png\?ticket=/)
  assert.deepEqual(parseLibraryRange('bytes=2-4', 10), { start: 2, end: 4 })
  assert.deepEqual(parseLibraryRange('bytes=-3', 10), { start: 7, end: 9 })
  assert.equal(parseLibraryRange('bytes=20-', 10), false)
  assert.equal(parseLibraryRange('bytes=0-2,4-5', 10), false)
})

test('original uploads, resources, stream Range/HEAD, soft deletion and recovery preserve exact binary bytes', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await conn.query('CREATE TABLE material_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, deleted_at TEXT, archived INTEGER DEFAULT 0, parent_group_id INTEGER, content_mode TEXT DEFAULT \'direct\')')
  await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['测试库'])
  await createLibraryFilesSchema(conn)
  await createLibraryFileReadSessionsSchema(conn)
  let sequence = Promise.resolve()
  const withConnection = (handler) => { const job = sequence.then(() => handler(conn)); sequence = job.catch(() => undefined); return job }
  const commands = createLibraryFilesRepository({ withConfiguredConn: withConnection, actorLabel: () => 'test', writeOperationJournal: async () => undefined })
  const input = path.join(directory, 'original.bin')
  const bytes = Buffer.from([0, 255, 129, 67, 12, 234, 1, 0])
  await writeFile(input, bytes)
  const request = { groupId: 1, name: '附件.bin', relativePath: '完整/目录/附件.bin', requestId: 'upload-test-12345', [BINARY_LIBRARY_UPLOAD]: input }
  const uploaded = await commands.upload_library_file(request, {})
  assert.equal(uploaded.file.sha256, createHash('sha256').update(bytes).digest('hex'))
  const duplicated = await commands.upload_library_file(request, {})
  assert.equal(duplicated.file.id, uploaded.file.id)
  const detail = await commands.get_library_file({ id: uploaded.file.id })
  const [[stored]] = await withConnection((connection) => connection.execute('SELECT file_path FROM library_files WHERE id = ?', [uploaded.file.id]))
  assert.deepEqual(await readFile(resolveLibraryFilePath(stored.file_path)), bytes)
  const server = createServer((req, res) => void serveLibraryFile(req, res, new URL(req.url, 'http://localhost'), {
    withConfiguredConn: withConnection, sendJson: (response, status, body) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)) },
  }).catch((error) => { res.writeHead(500); res.end(error.message) }))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  try {
    const partial = await fetch(`${origin}${detail.originalUrl}`, { headers: { range: 'bytes=2-4' } })
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('content-range'), 'bytes 2-4/8')
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(2, 5))
    const head = await fetch(`${origin}${detail.originalUrl}`, { method: 'HEAD' })
    assert.equal(head.headers.get('content-length'), '8')
    const invalid = await fetch(`${origin}${detail.originalUrl}`, { headers: { range: 'bytes=90-' } })
    assert.equal(invalid.status, 416)
    // 普通库的历史归档可读行为不变，模块的旧票据则立即服从父子可用状态。
    await withConnection((connection) => connection.execute('UPDATE material_groups SET archived = 1 WHERE id = 1'))
    assert.equal((await commands.get_library_file({ id: uploaded.file.id })).file.id, uploaded.file.id)
    assert.equal((await fetch(`${origin}${detail.originalUrl}`)).status, 200)
    await withConnection((connection) => connection.execute('UPDATE material_groups SET archived = 0 WHERE id = 1'))
    await withConnection((connection) => connection.query("INSERT INTO material_groups (id, name, content_mode, parent_group_id) VALUES (2, '模块父库', 'modules', NULL), (3, '叶子模块', 'direct', 2)"))
    await withConnection((connection) => connection.execute('UPDATE library_files SET group_id = 3 WHERE id = ?', [uploaded.file.id]))
    assert.equal((await fetch(`${origin}${detail.originalUrl}`)).status, 200)
    await withConnection((connection) => connection.execute('UPDATE material_groups SET archived = 1 WHERE id = 2'))
    await assert.rejects(commands.get_library_file({ id: uploaded.file.id }), /文件不存在/)
    await assert.rejects(commands.list_library_files({ groupId: 3 }), /素材库不存在/)
    assert.equal((await fetch(`${origin}${detail.originalUrl}`)).status, 404)
    assert.equal((await fetch(`${origin}${detail.originalUrl}`, { method: 'HEAD' })).status, 404)
    await withConnection((connection) => connection.execute('UPDATE material_groups SET archived = 0 WHERE id = 2'))
    await withConnection((connection) => connection.execute('UPDATE material_groups SET archived = 1 WHERE id = 3'))
    assert.equal((await fetch(`${origin}${detail.originalUrl}`)).status, 404)
    await withConnection((connection) => connection.execute('UPDATE material_groups SET archived = 0 WHERE id = 3'))
    assert.equal((await fetch(`${origin}${detail.originalUrl}`)).status, 200)
    await withConnection((connection) => connection.execute('UPDATE library_files SET group_id = 1 WHERE id = ?', [uploaded.file.id]))
    await commands.delete_library_file({ id: uploaded.file.id }, {})
    assert.equal((await fetch(`${origin}${detail.originalUrl}`)).status, 404)
    await commands.restore_library_file({ id: uploaded.file.id }, {})
    assert.deepEqual(Buffer.from(await (await fetch(`${origin}${detail.originalUrl}`)).arrayBuffer()), bytes)
    await assert.rejects(commands.upload_library_file({ ...request, parentFileId: uploaded.file.id, role: 'snapshot' }, {}), /PDF 或 HTML/)
    const empty = path.join(directory, 'empty.bin')
    await writeFile(empty, Buffer.alloc(0))
    const emptyResult = await commands.upload_library_file({ groupId: 1, name: 'empty.bin', relativePath: 'empty.bin', [BINARY_LIBRARY_UPLOAD]: empty }, {})
    assert.equal(emptyResult.file.size, 0)
  } finally { await new Promise((resolve) => server.close(resolve)); await sequence; await conn.end() }
})

test('concurrent original retries and resource request replays preserve revisions and safely reclaim replaced storage', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await conn.query('CREATE TABLE material_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, deleted_at TEXT, archived INTEGER DEFAULT 0, parent_group_id INTEGER, content_mode TEXT DEFAULT \'direct\')')
  await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['幂等测试库'])
  await createLibraryFilesSchema(conn)
  await createLibraryFileReadSessionsSchema(conn)
  let sequence = Promise.resolve()
  let journalCount = 0
  const withConnection = (handler) => { const job = sequence.then(() => handler(conn)); sequence = job.catch(() => undefined); return job }
  const commands = createLibraryFilesRepository({ withConfiguredConn: withConnection, actorLabel: () => 'test', writeOperationJournal: async () => { journalCount += 1 } })
  const waitReady = async (id) => {
    let readSession
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const detail = await commands.get_library_file({ id, readSession })
      readSession = detail.readSession
      if (!['pending', 'processing'].includes(detail.file.previewStatus)) return detail
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('测试预览没有完成')
  }
  const original = path.join(directory, 'idempotent-original.bin')
  const dependency = path.join(directory, 'idempotent-resource.bin')
  await writeFile(original, Buffer.from([0, 255, 3]))
  await writeFile(dependency, Buffer.from([1, 255, 4]))
  const originalRequest = { groupId: 1, name: '原件.bin', relativePath: '原件.bin', requestId: 'same-original-12345', [BINARY_LIBRARY_UPLOAD]: original }
  try {
    const [first, second] = await Promise.all([commands.upload_library_file(originalRequest, {}), commands.upload_library_file(originalRequest, {})])
    assert.equal(first.file.id, second.file.id)
    assert.equal(journalCount, 1)
    const id = first.file.id
    await waitReady(id)
    const resourceRequest = { groupId: 1, parentFileId: id, role: 'resource', name: '资源.bin', relativePath: '完整/资源.bin', requestId: 'same-resource-12345', [BINARY_LIBRARY_UPLOAD]: dependency }
    await commands.upload_library_file(resourceRequest, {})
    const ready = await waitReady(id)
    const [[old]] = await withConnection((connection) => connection.execute('SELECT * FROM library_file_resources WHERE file_id = ?', [id]))
    const currentJournal = journalCount
    await commands.upload_library_file(resourceRequest, {})
    await commands.upload_library_file({ ...resourceRequest, requestId: 'different-resource-12345' }, {})
    const repeated = await commands.get_library_file({ id })
    assert.equal(repeated.file.revision, ready.file.revision)
    assert.equal(journalCount, currentJournal)
    const [[same]] = await withConnection((connection) => connection.execute('SELECT * FROM library_file_resources WHERE file_id = ?', [id]))
    assert.equal(same.file_path, old.file_path)
    const changed = path.join(directory, 'idempotent-changed.bin')
    await writeFile(changed, Buffer.from([8, 255, 9]))
    await assert.rejects(commands.upload_library_file({ ...resourceRequest, [BINARY_LIBRARY_UPLOAD]: changed }, {}), /请求编号已用于不同/)

    await withConnection(async (connection) => {
      const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['持有共享资源的复制库'])
      await copyLibraryFilesForGroup(connection, 1, group.insertId)
    })
    await commands.upload_library_file({ ...resourceRequest, requestId: 'changed-resource-12345', [BINARY_LIBRARY_UPLOAD]: changed }, {})
    await waitReady(id)
    assert.deepEqual(await readFile(resolveLibraryFilePath(old.file_path)), Buffer.from([1, 255, 4]))
    const [[replacement]] = await withConnection((connection) => connection.execute('SELECT * FROM library_file_resources WHERE file_id = ?', [id]))
    // 重放老请求不得撤销已确认的新版本，也不生成新的预览任务。
    const newer = await commands.get_library_file({ id })
    await commands.upload_library_file(resourceRequest, {})
    assert.equal((await commands.get_library_file({ id })).file.revision, newer.file.revision)
    assert.deepEqual(await readFile(resolveLibraryFilePath(replacement.file_path)), Buffer.from([8, 255, 9]))
    await withConnection(async (connection) => {
      await connection.execute('DELETE FROM library_files WHERE id <> ?', [id])
      await removeUnreferencedLibraryFilePaths(connection, [old.file_path])
    })
    await assert.rejects(readFile(resolveLibraryFilePath(old.file_path)), { code: 'ENOENT' })
    await writeFile(changed, Buffer.from([10, 255, 11]))
    await commands.upload_library_file({ ...resourceRequest, requestId: 'final-resource-12345', [BINARY_LIBRARY_UPLOAD]: changed }, {})
    await waitReady(id)
    await assert.rejects(readFile(resolveLibraryFilePath(replacement.file_path)), { code: 'ENOENT' })
  } finally { await sequence; await conn.end() }
})

test('post-commit preview notification failure keeps published resources and exact snapshot-role downloads', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await conn.query('CREATE TABLE material_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, deleted_at TEXT, archived INTEGER DEFAULT 0, parent_group_id INTEGER, content_mode TEXT DEFAULT \'direct\')')
  await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['发布保护测试库'])
  await createLibraryFilesSchema(conn)
  await createLibraryFileReadSessionsSchema(conn)
  let sequence = Promise.resolve()
  let notified = false
  const withConnection = (handler) => { const job = sequence.then(() => handler(conn)); sequence = job.catch(() => undefined); return job }
  const commands = createLibraryFilesRepository({ withConfiguredConn: withConnection, actorLabel: () => 'test', writeOperationJournal: async () => undefined })
  const archive = path.join(directory, 'notification-bundle.zip')
  const markdown = '# 已发布\n完整正文'
  await writeFile(archive, zipSync({ '阅读/说明.md': strToU8(markdown) }))
  setLibraryFilePreviewChangeListener(() => { notified = true; throw new Error('测试发布后的通知失败') })
  let server
  try {
    const saved = await commands.upload_library_file({ groupId: 1, name: '通知测试.zip', relativePath: '通知测试.zip', [BINARY_LIBRARY_UPLOAD]: archive }, {})
    let detail
    for (let attempt = 0; attempt < 100; attempt += 1) {
      // 和真实阅读器一样续期同一会话，轮询不能每次占一个新阅读槽位。
      detail = await commands.get_library_file({ id: saved.file.id, readSession: detail?.readSession })
      if (notified && detail.file.previewStatus === 'ready') break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    assert.equal(detail.file.previewStatus, 'ready')
    assert.equal(notified, true)
    const [[resource]] = await withConnection((connection) => connection.execute('SELECT * FROM library_file_resources WHERE file_id = ?', [saved.file.id]))
    assert.equal(await readFile(resolveLibraryFilePath(resource.file_path), 'utf8'), markdown)
    setLibraryFilePreviewChangeListener(() => undefined)
    const snapshot = path.join(directory, 'notification-snapshot.html')
    const resourceHtml = path.join(directory, 'notification-resource.html')
    await writeFile(snapshot, '<h1>快照版</h1>')
    await writeFile(resourceHtml, '<h1>资源版</h1>')
    await commands.upload_library_file({ groupId: 1, parentFileId: saved.file.id, role: 'snapshot', name: '相同.html', relativePath: '相同.html', [BINARY_LIBRARY_UPLOAD]: snapshot }, {})
    await commands.upload_library_file({ groupId: 1, parentFileId: saved.file.id, role: 'resource', name: '相同.html', relativePath: '相同.html', [BINARY_LIBRARY_UPLOAD]: resourceHtml }, {})
    detail = await commands.get_library_file({ id: saved.file.id, readSession: detail?.readSession })
    server = createServer((req, res) => void serveLibraryFile(req, res, new URL(req.url, 'http://localhost'), {
      withConfiguredConn: withConnection, sendJson: (response, status, body) => { response.writeHead(status); response.end(JSON.stringify(body)) },
    }).catch((error) => { res.writeHead(500); res.end(error.message) }))
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${server.address().port}`
    for (const item of detail.resources.filter((entry) => entry.relativePath === '相同.html')) {
      const response = await fetch(`${origin}${item.url}&download=1`)
      assert.equal(await response.text(), item.role === 'snapshot' ? '<h1>快照版</h1>' : '<h1>资源版</h1>')
    }
    for (let attempt = 0; attempt < 100; attempt += 1) {
      detail = await commands.get_library_file({ id: saved.file.id, readSession: detail?.readSession })
      if (!['pending', 'processing'].includes(detail.file.previewStatus)) break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    assert.equal(detail.file.previewStatus, 'ready')
  } finally {
    setLibraryFilePreviewChangeListener(() => undefined)
    if (server) await new Promise((resolve) => server.close(resolve))
    await sequence; await conn.end()
  }
})