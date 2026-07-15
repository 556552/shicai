import { describe, expect, it } from 'vitest'
import lanServerSource from '../server/lan-server.mjs?raw'
import packageJsonSource from '../package.json?raw'
import {
  accessCookieSecureAttribute,
  generateAccessPairingCode,
  requestHostOrigin,
  requestIsSecure,
  responseCorsOrigin,
} from '../server/runtime/access.mjs'
import { normalizePublicOrigin } from '../server/runtime/config.mjs'

function request(origin = 'https://studio.example.com') {
  return {
    headers: { host: 'app:4174', origin },
    socket: { encrypted: false },
  }
}

describe('mobile access security', () => {
  it('uses the configured HTTPS public origin behind a reverse proxy', () => {
    const req = request()
    const options = { publicOrigin: 'https://studio.example.com' }
    expect(requestHostOrigin(req, options)).toBe('https://studio.example.com')
    expect(responseCorsOrigin(req, options)).toBe('https://studio.example.com')
    expect(requestIsSecure(req, options)).toBe(true)
    expect(accessCookieSecureAttribute(req, { ...options, secureMode: 'auto' })).toBe('; Secure')
  })

  it('accepts trusted Caddy forwarding without requiring a hardcoded domain', () => {
    const req = request()
    req.headers['x-forwarded-proto'] = 'https'
    req.headers['x-forwarded-host'] = 'studio.example.com'
    const options = { publicOrigin: '', trustProxyHeaders: true }
    expect(requestHostOrigin(req, options)).toBe('https://studio.example.com')
    expect(responseCorsOrigin(req, options)).toBe('https://studio.example.com')
    expect(requestIsSecure(req, options)).toBe(true)
  })

  it('validates canonical public origins', () => {
    expect(normalizePublicOrigin('https://studio.example.com/')).toBe('https://studio.example.com')
    expect(() => normalizePublicOrigin('https://studio.example.com/path')).toThrow(/只能包含/)
    expect(() => normalizePublicOrigin('file:///tmp/app')).toThrow(/只能包含/)
  })

  it('requires an explicit password for non-interactive startup and provides a rotation command', () => {
    expect(lanServerSource).toContain('allowGeneratedPassword: Boolean(process.stdout.isTTY) || resetGeneratedAccess')
    expect(lanServerSource).toContain('consumeGeneratedAccessPassword()')
    expect(packageJsonSource).toContain('mobile:reset-access')
    expect(generateAccessPairingCode()).toMatch(/^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){3}$/)
  })
})
