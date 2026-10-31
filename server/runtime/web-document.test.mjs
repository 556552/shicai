import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { createGzip, constants } from 'node:zlib'
import iconv from 'iconv-lite'
import { fetchWebDocument, isPrivateNetworkAddress, normalizeWebDocumentUrl } from './web-document.mjs'

test('web document URL validation only accepts credential-free HTTP(S) URLs', () => {
  assert.equal(normalizeWebDocumentUrl('https://example.com/article#part').href, 'https://example.com/article')
  assert.throws(() => normalizeWebDocumentUrl('file:///tmp/article.html'), /只支持/)
  assert.throws(() => normalizeWebDocumentUrl('https://user:secret@example.com'), /只支持/)
  assert.throws(() => normalizeWebDocumentUrl('https://example.com:8443/article'), /端口/)
})

test('web document address validation blocks local, private and reserved ranges', () => {
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.1.1',
    '172.16.0.1',
    '192.168.1.1',
    '198.51.100.2',
    '::',
    '::1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '::ffff:127.0.0.1',
  ]) {
    assert.equal(isPrivateNetworkAddress(address), true, address)
  }
  assert.equal(isPrivateNetworkAddress('8.8.8.8'), false)
  assert.equal(isPrivateNetworkAddress('2606:4700:4700::1111'), false)
})


test('web document decoding respects BOM, HTTP and actual bounded HTML encoding declarations', async (t) => {
  const text = '中文资料：学习记录'
  const cases = [
    { name: 'HTML charset', source: `<head><meta charset="gbk"></head><body>${text}</body>`, encoding: 'gbk' },
    { name: 'legacy HTTP-equiv with attributes in any order', source: `<head><META content='text/html; charset=gb2312' HTTP-EQUIV='Content-Type'></head><body>${text}</body>`, encoding: 'gbk' },
    { name: 'HTTP charset takes precedence over meta', source: `<head><meta charset="utf-8"></head><body>${text}</body>`, encoding: 'gbk', contentType: 'text/html; charset="gbk"' },
    { name: 'UTF-8 BOM takes precedence over HTTP and meta', source: `<head><meta charset="gbk"></head><body>${text}</body>`, encoding: 'utf-8', bom: [0xef, 0xbb, 0xbf], contentType: 'text/html; charset=gbk' },
    { name: 'UTF-16LE BOM takes precedence over HTTP', source: `<head></head><body>${text}</body>`, encoding: 'utf-16le', bom: [0xff, 0xfe], contentType: 'text/html; charset=utf-8' },
    { name: 'UTF-16BE BOM takes precedence over HTTP', source: `<head></head><body>${text}</body>`, encoding: 'utf-16be', bom: [0xfe, 0xff], contentType: 'text/html; charset=utf-8' },
    { name: 'invalid charset falls through to a later valid meta', source: `<head><meta charset="not-an-encoding"><meta charset="gbk"></head><body>${text}</body>`, encoding: 'gbk', contentType: 'text/html; charset=invalid' },
    { name: 'meta UTF-16 labels mean UTF-8 without a BOM', source: `<head><meta charset="utf-16le"></head><body>${text}</body>`, encoding: 'utf-8' },
    { name: 'comments, scripts, attributes and templates are not declarations', source: `<head><!-- <meta charset="gbk"> --><script>const sample = '<meta charset="gbk">'</script><link title='<meta charset="gbk">'><template><meta charset="gbk"></template></head><body>${text}</body>`, encoding: 'utf-8' },
    { name: 'body content does not choose the document encoding', source: `<head></head><body><meta charset="gbk">${text}</body>`, encoding: 'utf-8' },
    { name: 'content without HTTP-equiv does not declare charset', source: `<head><meta content="text/html; charset=gbk"></head><body>${text}</body>`, encoding: 'utf-8' },
    { name: 'plain text is not parsed as HTML', source: `<meta charset="gbk">${text}`, encoding: 'utf-8', contentType: 'text/plain' },
    { name: 'only the first 1024 bytes are inspected', source: `<head>${' '.repeat(1024)}<meta charset="gbk"></head><body>${text}</body>`, encoding: 'utf-8' },
  ]
  const server = createServer((req, res) => {
    const entry = cases[Number(req.url.slice(1))]
    res.writeHead(200, { 'content-type': entry.contentType || 'text/html' })
    res.end(Buffer.concat([Buffer.from(entry.bom || []), iconv.encode(entry.source, entry.encoding)]))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const options = {
      lookupHost: async () => [{ address: '8.8.8.8', family: 4 }],
      request: (url, init, callback) => request(`http://127.0.0.1:${server.address().port}${url.pathname}`, { ...init, lookup: undefined }, callback),
    }
    for (const [index, entry] of cases.entries()) await t.test(entry.name, async () => {
      const result = await fetchWebDocument(`http://example.com/${index}`, options)
      assert.equal(result.html, entry.source)
    })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('the total web fetch deadline includes DNS and never starts a late request', async () => {
  let requests = 0
  const pending = fetchWebDocument('https://example.com/article', {
    timeoutMs: 15,
    lookupHost: async () => { await delay(60); return [{ address: '8.8.8.8', family: 4 }] },
    request: () => { requests += 1; throw new Error('must not send') },
  })
  await assert.rejects(pending, (error) => error.statusCode === 504)
  await delay(75)
  assert.equal(requests, 0)
})

test('redirects and continuously trickling compressed bodies cannot extend the total deadline', async () => {
  const server = createServer((req, res) => {
    if (req.url.startsWith('/redirect')) {
      const timer = setTimeout(() => { res.writeHead(302, { location: '/redirect-next' }); res.end() }, 30)
      res.once('close', () => clearTimeout(timer))
      return
    }
    res.writeHead(200, { 'content-type': 'text/html', ...(req.url === '/gzip' ? { 'content-encoding': 'gzip' } : {}) })
    const gzip = req.url === '/gzip' ? createGzip({ flush: constants.Z_SYNC_FLUSH }) : null
    if (gzip) gzip.pipe(res)
    const timer = setInterval(() => (gzip ?? res).write('x'), 5)
    res.once('close', () => { clearInterval(timer); gzip?.destroy() })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const options = {
      timeoutMs: 65, maxRedirects: 10,
      lookupHost: async () => [{ address: '8.8.8.8', family: 4 }],
      // 测试传输只连接专用回环服务器，生产仍使用通过公网地址校验的固定 DNS 结果。
      request: (url, init, callback) => request(`http://127.0.0.1:${server.address().port}${url.pathname}`, { ...init, lookup: undefined }, callback),
    }
    for (const pathname of ['/redirect', '/plain', '/gzip']) {
      const started = Date.now()
      await assert.rejects(fetchWebDocument(`http://example.com${pathname}`, options), (error) => error.statusCode === 504)
      assert.ok(Date.now() - started < 500)
    }
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
