import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { createGzip, constants } from 'node:zlib'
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
