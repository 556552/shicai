import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { zipSync, strToU8 } from 'fflate'
import { createMysqlConnection } from '../db/connection.mjs'

const projectRoot = path.resolve(import.meta.dirname, '../..')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close((error) => error ? reject(error) : resolve(port))
    })
  })
}

async function stopService(service) {
  if (service.child && service.child.exitCode === null) {
    const exited = new Promise((resolve) => service.child.once('exit', resolve))
    service.child.kill('SIGTERM')
    await Promise.race([exited, sleep(3000)])
    if (service.child.exitCode === null) { service.child.kill('SIGKILL'); await exited }
  }
  try { if (service.admin) await service.admin.query(`DROP DATABASE IF EXISTS ${service.database}`) }
  finally { await service.admin?.end(); await rm(service.root, { recursive: true, force: true }) }
}

async function startService(overrides = {}) {
  // 只建立临时数据库与目录；凭据必须由测试环境显式提供，不读取任何产品配置。
  const root = await mkdtemp(path.join(os.tmpdir(), 'shicai-file-http-'))
  const database = `shicai_file_http_${process.pid}_${Date.now()}`
  const service = { root, database, output: '' }
  const password = randomBytes(32).toString('hex')
  const config = { driver: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database }
  try {
    service.admin = await createMysqlConnection(config, false)
    await service.admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    const port = await availablePort()
    service.baseUrl = `http://127.0.0.1:${port}`
    service.child = spawn(process.execPath, [path.join(projectRoot, 'server/lan-server.mjs')], {
      cwd: projectRoot,
      env: { ...process.env, LOCAL_DESKTOP: '1', DESKTOP_ACCESS_PASSWORD: password,
        MOBILE_HOST: '127.0.0.1', MOBILE_PORT: String(port), MOBILE_ACCESS_PASSWORD: password,
        DB_DRIVER: 'mysql', DB_HOST: config.host, DB_PORT: String(config.port), DB_NAME: database,
        DB_USER: config.user, DB_PASSWORD: config.password, DB_PASSWORD_FILE: '', APP_DATA_DIR: root,
        BACKUP_DIR: path.join(root, 'backups'), SEARCH_EMBEDDING_PROVIDER: 'disabled', SEARCH_RERANK_PROVIDER: 'disabled',
        LIBRARY_FILE_DISK_WATERMARK_BYTES: '0', LIBRARY_FILE_ARCHIVE_EXTERNAL: '0', LIBRARY_FILE_PREVIEW_POLL_MS: '250',
        LIBRARY_FILE_OFFICE_EXECUTABLE: path.join(root, 'intentionally-unavailable-office'), ...overrides,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const append = (chunk) => { service.output = `${service.output}${chunk}`.slice(-40_000) }
    service.child.stdout.on('data', append); service.child.stderr.on('data', append)
    let healthy = false
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (service.child.exitCode !== null) throw new Error(`测试服务提前退出：${service.output}`)
      try { if ((await fetch(`${service.baseUrl}/api/health`, { signal: AbortSignal.timeout(1000) })).ok) { healthy = true; break } } catch {
        // 服务尚在建库或监听初始化阶段，等待下一次健康检查。
      }
      await sleep(100)
    }
    if (!healthy) throw new Error(`测试服务启动超时：${service.output}`)
    service.request = async (url, options = {}) => {
      return fetch(`${service.baseUrl}${url}`, { signal: AbortSignal.timeout(20_000), ...options })
    }
    service.call = async (command, payload = {}, status = 200, authenticated = true) => {
      const response = await service.request(`/api/${command}`, { method: 'POST',
        headers: { 'content-type': 'application/json', ...(authenticated ? service.headers : {}) }, body: JSON.stringify(payload) })
      const result = await response.json()
      assert.equal(response.status, status, `${command}: ${JSON.stringify(result)}\n${service.output}`)
      return result
    }
    const login = await service.call('verify_access', { password }, 200, false)
    service.headers = { 'x-access-token': login.token }
    service.upload = async (metadata, bytes, status = 200, headers = service.headers) => {
      const query = new URLSearchParams(Object.entries({ ...metadata, size: bytes.length }).map(([key, value]) => [key, String(value)]))
      const response = await service.request(`/api/library-files/upload?${query}`, { method: 'POST',
        headers: { 'content-type': 'application/octet-stream', ...headers }, body: bytes })
      const result = await response.json()
      assert.equal(response.status, status, `upload: ${JSON.stringify(result)}\n${service.output}`)
      return result
    }
    service.ready = async (id, expectedStatus = 'ready') => {
      let detail
      for (let attempt = 0; attempt < 100; attempt += 1) {
        detail = await service.call('get_library_file', { id })
        if (!['pending', 'processing'].includes(detail.file.previewStatus)) {
          assert.equal(detail.file.previewStatus, expectedStatus, JSON.stringify(detail))
          return detail
        }
        await sleep(50)
      }
      throw new Error(`预览未完成：${JSON.stringify(detail)}\n${service.output}`)
    }
    service.bytes = async (url, options = {}) => {
      const response = await service.request(url, options)
      assert.equal(response.status, 200)
      return Buffer.from(await response.arrayBuffer())
    }
    return service
  } catch (error) { await stopService(service); throw error }
}

test('MySQL HTTP file library preserves originals and authorization through previews and recycling', {
  skip: !process.env.MYSQL_TEST_PORT && '需要显式 MYSQL_TEST_PORT；不会连接默认或产品数据库', timeout: 60_000,
}, async (t) => {
  const service = await startService()
  t.after(() => stopService(service))
  const group = await service.call('create_group', { name: 'HTTP 文件库' })
  const groupId = Number(group.data.activeGroupId)
  await service.call('add_items', { groupId, rawText: '现有文本素材', autoDeduplicate: true, requestId: 'file-http-material-12345' })
  const markdown = Buffer.from('\ufeff# 完整文档\r\n\r\n![图](../图片/示例.bin)\r\n## 子目录\r\n原始字节、空格和换行全部保留。  \r\n')
  const dependency = Buffer.from([0, 255, 128, 67, 42])
  let fileId
  let detail

  await t.test('stream upload requires authentication and preserves empty files and idempotent originals', async () => {
    const request = { groupId, name: '说明.md', path: '文档/说明.md', requestId: 'file-http-original-12345', archiveExternal: false }
    await service.upload(request, markdown, 401, {})
    await service.upload(request, markdown, 403, { ...service.headers, origin: 'https://untrusted.invalid' })
    await service.upload({ ...request, path: '../escape.md' }, markdown, 400)
    await service.call('upload_library_file', { filePath: '/etc/passwd', groupId, name: 'bad.md' }, 400)
    const [saved, simultaneous] = await Promise.all([service.upload(request, markdown), service.upload(request, markdown)])
    assert.equal(simultaneous.file.id, saved.file.id)
    fileId = saved.file.id
    assert.equal(saved.file.sha256, sha256(markdown)); assert.equal(saved.file.size, markdown.length)
    assert.equal(saved.file.relativePath, '文档/说明.md')
    assert.equal((await service.upload(request, markdown)).file.id, fileId)
    const invalidation = await service.upload(request, markdown, 200, { ...service.headers, 'x-response-mode': 'invalidation' })
    assert.equal(invalidation.file.id, fileId, 'stream responses retain the uploaded file alongside invalidation metadata')
    assert.equal(invalidation.response?.mode, 'invalidation')
    assert.ok(invalidation.response.change.resources.some((resource) => resource.name === 'materials' && resource.version > 0))
    await service.upload(request, Buffer.from('different content'), 409)
    detail = await service.ready(fileId)
    assert.deepEqual(await service.bytes(detail.originalUrl), markdown)
    assert.deepEqual(detail.outline.map((entry) => [entry.title, entry.level]), [['完整文档', 1], ['子目录', 2]])
    const empty = await service.upload({ groupId, name: '空文件.bin', path: '任意/空文件.bin' }, Buffer.alloc(0))
    const emptyDetail = await service.ready(empty.file.id, 'unsupported')
    assert.equal(empty.file.size, 0)
    assert.deepEqual(await service.bytes(emptyDetail.originalUrl), Buffer.alloc(0))
    const head = await service.request(emptyDetail.originalUrl, { method: 'HEAD' })
    assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), '0')
    assert.equal((await service.call('list_library_files', { groupId })).total, 2)
  })

  await t.test('Unicode resources, scoped preview tickets, HEAD, Range and conditional reads use real HTTP routes', async () => {
    const request = { groupId, name: '示例.bin', path: '图片/示例.bin', parentFileId: fileId, role: 'resource', requestId: 'file-http-resource-12345' }
    await service.upload(request, dependency)
    detail = await service.ready(fileId)
    const resource = detail.resources.find((entry) => entry.relativePath === '图片/示例.bin')
    assert.equal(resource.sha256, sha256(dependency)); assert.deepEqual(await service.bytes(resource.url), dependency)
    const duplicate = await service.upload(request, dependency)
    assert.equal(duplicate.file.revision, detail.file.revision)
    const unchanged = await service.call('get_library_file', { id: fileId })
    assert.equal(unchanged.resources.find((entry) => entry.relativePath === resource.relativePath).id, resource.id)
    assert.equal(unchanged.resources.find((entry) => entry.relativePath === resource.relativePath).sha256, resource.sha256)
    await service.upload(request, Buffer.from('conflicting request'), 409)
    assert.deepEqual(await service.bytes(detail.originalUrl), markdown)
    const plainOriginal = `/api/library-files/${fileId}/original`
    assert.equal((await service.request(plainOriginal)).status, 401)
    assert.deepEqual(await service.bytes(plainOriginal, { headers: service.headers }), markdown)
    assert.equal((await service.request(`${plainOriginal}?ticket=invalid`)).status, 401)
    const ticket = new URL(detail.originalUrl, service.baseUrl).searchParams.get('ticket')
    const other = (await service.call('list_library_files', { groupId })).items.find((entry) => entry.id !== fileId)
    assert.equal((await service.request(`/api/library-files/${other.id}/original?ticket=${ticket}`)).status, 401)
    assert.equal((await service.request(resource.url, { headers: { origin: 'https://untrusted.invalid' } })).status, 403)
    const head = await service.request(detail.originalUrl, { method: 'HEAD' })
    assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), String(markdown.length))
    assert.equal((await head.arrayBuffer()).byteLength, 0)
    const partial = await service.request(detail.originalUrl, { headers: { range: 'bytes=2-8' } })
    assert.equal(partial.status, 206); assert.equal(partial.headers.get('content-range'), `bytes 2-8/${markdown.length}`)
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), markdown.subarray(2, 9))
    const suffix = await service.request(resource.url, { headers: { range: 'bytes=-2' } })
    assert.equal(suffix.status, 206); assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), dependency.subarray(-2))
    assert.equal((await service.request(detail.originalUrl, { headers: { range: 'bytes=999999-' } })).status, 416)
    assert.equal((await service.request(detail.originalUrl, { headers: { 'if-none-match': head.headers.get('etag') } })).status, 304)
    const download = await service.request(`${resource.url}&download=1`)
    assert.match(download.headers.get('content-disposition'), /^attachment;/)
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), dependency)
  })

  await t.test('ZIP Markdown packages preserve Chinese hierarchy, empty directories, dependencies and original ZIP bytes', async () => {
    const packageMarkdown = Buffer.from('# 包目录\n## 子章节\n![图](../../图片/示例.bin)\n')
    const archive = Buffer.from(zipSync({ '文档/第一层/说明.md': packageMarkdown, '图片/示例.bin': dependency, '空目录/': new Uint8Array() }))
    const saved = await service.upload({ groupId, name: '完整资源包.zip' }, archive)
    const bundle = await service.ready(saved.file.id)
    assert.deepEqual(await service.bytes(bundle.originalUrl), archive)
    assert.equal(bundle.preview.kind, 'markdown'); assert.equal(bundle.metadata.primaryRelativePath, '文档/第一层/说明.md')
    assert.deepEqual(bundle.metadata.directories, ['空目录', '文档', '文档/第一层', '图片'].sort())
    assert.deepEqual(bundle.resources.map((entry) => entry.relativePath).sort(), ['图片/示例.bin', '文档/第一层/说明.md'].sort())
    for (const resource of bundle.resources) assert.deepEqual(await service.bytes(resource.url), resource.relativePath.endsWith('.md') ? packageMarkdown : dependency)
    assert.deepEqual(await service.bytes(bundle.previewUrl), packageMarkdown)
    const unsafe = Buffer.from(zipSync({ '../escape.md': strToU8('# 无效包') }))
    const invalid = await service.upload({ groupId, name: '无效资源包.zip' }, unsafe)
    const failed = await service.ready(invalid.file.id, 'failed')
    assert.match(failed.preview.error, /路径无效/); assert.deepEqual(await service.bytes(failed.originalUrl), unsafe)
  })

  await t.test('HTML layout snapshots inherit resource access in a script-free sandbox while originals remain unchanged', async () => {
    const html = Buffer.from('<!doctype html><html><body><h1>版式快照</h1><img src="../图片/示例.bin"><script>window.evil=1</script></body></html>')
    await service.upload({ groupId, name: 'index.html', path: 'site/index.html', parentFileId: fileId, role: 'snapshot' }, html)
    detail = await service.ready(fileId)
    assert.equal(detail.preview.kind, 'html'); assert.deepEqual(await service.bytes(detail.originalUrl), markdown)
    const response = await service.request(detail.previewUrl)
    assert.equal(response.status, 200); assert.match(response.headers.get('content-security-policy'), /sandbox allow-same-origin/)
    assert.match(response.headers.get('content-security-policy'), /script-src 'none'/)
    const transformed = await response.text()
    const image = /<img src="([^"]+)"/.exec(transformed)[1]
    assert.match(image, /resources\/\d+\?ticket=/); assert.deepEqual(await service.bytes(image), dependency)
    const snapshot = detail.resources.find((entry) => entry.role === 'snapshot')
    assert.deepEqual(await service.bytes(`${snapshot.url}&download=1`), html)
    await service.upload({ groupId, name: 'wrong.bin', parentFileId: fileId, role: 'snapshot' }, dependency, 415)
  })

  await t.test('Office conversion failure keeps DOC originals and DOCX reading fallback preserves content', async () => {
    const bytes = Buffer.from([0, 255, 208, 207, 17, 224, 33, 42])
    const saved = await service.upload({ groupId, name: '不可转换.doc' }, bytes)
    const failed = await service.ready(saved.file.id, 'failed')
    assert.match(failed.preview.error, /Office|原文件已保留/); assert.deepEqual(await service.bytes(failed.originalUrl), bytes)
    const docx = Buffer.from(zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>DOCX 标题</w:t></w:r></w:p><w:p><w:r><w:t>完整文档正文</w:t></w:r></w:p></w:body></w:document>') }))
    const document = await service.upload({ groupId, name: '阅读副本.docx' }, docx)
    const reading = await service.ready(document.file.id)
    assert.equal(reading.preview.kind, 'markdown'); assert.match(reading.content, /DOCX 标题/); assert.match(reading.content, /完整文档正文/)
    assert.match(reading.preview.error, /复杂版式/); assert.deepEqual(await service.bytes(reading.originalUrl), docx)
  })

  await t.test('file and owner-group recycling revoke existing tickets and restore resources without affecting materials', async () => {
    const imageUrl = detail.resources.find((entry) => entry.relativePath === '图片/示例.bin').url
    await service.call('delete_library_file', { id: fileId })
    assert.equal((await service.request(detail.originalUrl)).status, 404)
    assert.equal((await service.request(imageUrl)).status, 404)
    await service.call('get_library_file', { id: fileId }, 404)
    const recycled = await service.call('list_library_files', { groupId, status: 'deleted' })
    assert.equal(recycled.total, 1); assert.equal(recycled.items[0].id, fileId)
    await service.call('restore_library_file', { id: fileId })
    assert.deepEqual(await service.bytes(detail.originalUrl), markdown); assert.deepEqual(await service.bytes(imageUrl), dependency)
    await service.call('delete_group', { id: groupId })
    assert.equal((await service.request(detail.originalUrl)).status, 404)
    await service.call('list_library_files', { groupId }, 404)
    await service.call('restore_recycle_entry', { targetType: 'material_group', targetId: groupId, groupId })
    assert.deepEqual(await service.bytes(detail.originalUrl), markdown); assert.deepEqual(await service.bytes(imageUrl), dependency)
    const data = await service.call('load_app_data', { groupId })
    assert.deepEqual(data.items.map((entry) => entry.value), ['现有文本素材'])
    const generated = await service.call('generate_random_selection', { groupId, groupIds: [],
      rule: { count: 1, allowRepeat: false, seed: 'file-http-existing', filters: { tags: [], itemTypes: [], groupIds: [] } },
      previous: { selectedItemIds: [], selectedUniqueKeys: [] } })
    assert.deepEqual(generated.values, ['现有文本素材'])
  })
})

test('HTTP capacity validation rejects forged length before staging and permits idempotent writes at full quota', {
  skip: !process.env.MYSQL_TEST_PORT && '需要显式 MYSQL_TEST_PORT；不会连接默认或产品数据库', timeout: 60_000,
}, async (t) => {
  const service = await startService({ LIBRARY_FILE_QUOTA_BYTES: '8' })
  t.after(() => stopService(service))
  const groupId = Number((await service.call('create_group', { name: '容量与幂等' })).data.activeGroupId)
  const query = new URLSearchParams({ groupId: String(groupId), name: 'forged.bin', size: '0' })
  const response = await service.request(`/api/library-files/upload?${query}`, { method: 'POST', headers: service.headers, body: Buffer.alloc(16_384) })
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /声明长度/)
  const staged = await readdir(path.join(service.root, 'tmp', 'library-files')).catch((error) => { if (error.code === 'ENOENT') return []; throw error })
  assert.deepEqual(staged, [])
  const originalRequest = { groupId, name: 'original.bin', requestId: 'capacity-original-12345' }
  const original = await service.upload(originalRequest, Buffer.from('orig'))
  const resourceRequest = { groupId, name: 'resource.bin', parentFileId: original.file.id, role: 'resource', requestId: 'capacity-resource-12345' }
  await service.upload(resourceRequest, Buffer.from('res1'))
  const ready = await service.ready(original.file.id, 'unsupported')
  assert.equal((await service.upload(originalRequest, Buffer.from('orig'))).file.id, original.file.id)
  assert.equal((await service.upload(resourceRequest, Buffer.from('res1'))).file.revision, ready.file.revision)
  await service.upload({ ...resourceRequest, requestId: 'capacity-replace-12345' }, Buffer.from('res2'))
  await service.upload({ groupId, name: 'over-quota.bin' }, Buffer.from('x'), 413)
  assert.deepEqual(await service.bytes(ready.originalUrl), Buffer.from('orig'))
})

test('HTTP native/local reading, decoded text, directory merge and authenticated session renewal share safe routes', {
  skip: !process.env.MYSQL_TEST_PORT && '需要显式 MYSQL_TEST_PORT；不会连接默认或产品数据库', timeout: 60_000,
}, async (t) => {
  const service = await startService({ LIBRARY_FILE_TEXT_MAX_BYTES: '4096' })
  t.after(() => stopService(service))
  const groupId = Number((await service.call('create_group', { name: '原生安全阅读' })).data.activeGroupId)
  const source = '# 原生标题\n\n| A | B |\n|---|---|\n| x | y |\n\n![Image](images/p.png)\n\n```js\nlet x=1\n```'
  const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(source, 'utf16le')])
  const saved = await service.upload({ groupId, name: 'README.md' }, bytes)
  await service.upload({ groupId, name: 'p.png', path: 'images/p.png', parentFileId: saved.file.id }, Buffer.from('image-bytes'))
  let detail = await service.ready(saved.file.id)
  assert.equal(detail.content, source); assert.deepEqual(await service.bytes(detail.originalUrl), bytes)
  await service.call('update_library_file_directories', { id: saved.file.id, directories: ['空目录/深层', 'existing/empty'] })
  detail = await service.call('get_library_file', { id: saved.file.id, readSession: detail.readSession })
  assert.ok(detail.metadata.directories.includes('空目录/深层'))
  const revision = detail.file.revision
  await service.call('update_library_file_directories', { id: saved.file.id, directories: ['空目录/深层', 'existing/empty'] })
  assert.equal((await service.call('get_library_file', { id: saved.file.id, readSession: detail.readSession })).file.revision, revision)
  await service.call('update_library_file_directories', { id: saved.file.id, directories: ['../escape'] }, 400)
  const ticket = new URL(detail.originalUrl, service.baseUrl).searchParams.get('ticket')
  const readingUrl = `/api/library-files/${saved.file.id}/reading?format=native&ticket=${encodeURIComponent(ticket)}`
  const document = await (await service.request(readingUrl)).json()
  const nodes = []; const visit = (node) => { nodes.push(node); for (const child of node.children || []) visit(child) }; document.nodes.forEach(visit)
  assert.ok(nodes.some((node) => node.type === 'table')); assert.ok(nodes.some((node) => node.type === 'code'))
  assert.match(nodes.find((node) => node.type === 'image').url, /resources\/\d+\?ticket=session\./)
  assert.deepEqual(document.outline.map((entry) => [entry.title, entry.target]), [['原生标题', 'line:1']])
  assert.equal(await (await service.request(`${detail.originalUrl}&reading=text`)).text(), source)
  const tokenHash = sha256(Buffer.from(detail.readSession))
  await service.admin.execute(`UPDATE ${service.database}.library_file_read_sessions SET expires_at = '2000-01-01' WHERE token_hash = ?`, [tokenHash])
  assert.equal((await service.request(readingUrl)).status, 401)
  const renewed = await service.call('get_library_file', { id: saved.file.id, readSession: detail.readSession })
  assert.equal(renewed.readSession, detail.readSession); assert.equal(renewed.originalUrl, detail.originalUrl)
  assert.equal((await service.request(readingUrl)).status, 200)
  await service.admin.execute(`DELETE FROM ${service.database}.library_file_read_sessions WHERE token_hash = ?`, [tokenHash])
  const recreated = await service.call('get_library_file', { id: saved.file.id, readSession: detail.readSession })
  assert.equal(recreated.readSession, detail.readSession); assert.equal(recreated.originalUrl, detail.originalUrl)
  const html = Buffer.from('<html><head><link href=styles/main.css></head><body><h1 id=heading>HTML</h1><img src="images/a b.png" onerror=bad()><script>bad()</script></body></html>')
  const layout = await service.upload({ groupId, name: 'index.html', path: 'site/index.html' }, html)
  await service.upload({ groupId, name: 'main.css', path: 'site/styles/main.css', parentFileId: layout.file.id }, Buffer.from('p{background:url("../images/a b.png")}'))
  await service.upload({ groupId, name: 'a b.png', path: 'site/images/a b.png', parentFileId: layout.file.id }, Buffer.from('image'))
  const page = await service.ready(layout.file.id)
  assert.equal(page.preview.kind, 'html'); assert.deepEqual(await service.bytes(page.originalUrl), html)
  assert.match((await service.request(page.originalUrl)).headers.get('content-disposition'), /^attachment;/)
  const local = await service.request(`${page.originalUrl}&reading=local`), localSource = await local.text()
  assert.equal(local.status, 200); assert.match(localSource, /styles\/main.css/); assert.match(localSource, /images\/a%20b.png/); assert.doesNotMatch(localSource, /script|onerror|bad\(\)/)
  const css = page.resources.find((resource) => resource.mimeType === 'text/css')
  assert.match(await (await service.request(`${css.url}&local=1`)).text(), /\.\.\/images\/a%20b.png/)
  const text = await service.upload({ groupId, name: 'large.txt' }, Buffer.alloc(4097, 65))
  const oversized = await service.ready(text.file.id, 'failed')
  assert.equal((await service.request(`${oversized.originalUrl}&reading=text`)).status, 413)
  assert.deepEqual(await service.bytes(oversized.originalUrl), Buffer.alloc(4097, 65))
})