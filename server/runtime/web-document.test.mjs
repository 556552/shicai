import assert from 'node:assert/strict'
import test from 'node:test'
import { isPrivateNetworkAddress, normalizeWebDocumentUrl } from './web-document.mjs'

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
