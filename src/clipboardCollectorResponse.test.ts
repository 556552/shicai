import { describe, expect, it } from 'vitest'
import { validateCommandResponse } from './responseContracts'

const device = { id: 'device', label: 'Mac', platform: 'macos', agentVersion: '0.1.0', status: 'active', lastSeenAt: '2026-10-11T00:00:00.000Z' }
describe('clipboard collector web response boundaries', () => {
  it('rejects malformed devices before rendering or revoking their identity', () => {
    const response = { protocolVersion: 1, scope: 'workspace', devices: [device] }
    expect(validateCommandResponse('list_clipboard_collector_devices', response)).toBe(response)
    for (const invalid of [null, { ...device, label: null }, { ...device, lastSeenAt: 'bad date' }, { ...device, status: 'unknown' }]) {
      expect(() => validateCommandResponse('list_clipboard_collector_devices', { ...response, devices: [invalid] })).toThrow('devices')
    }
    expect(() => validateCommandResponse('list_clipboard_collector_devices', { ...response, protocolVersion: 2 })).toThrow('protocolVersion')
  })
  it('checks pairing scope, validity and code before exporting credentials', () => {
    const response = { protocolVersion: 1, pairing: { id: 'pair', scope: 'workspace', expiresAt: device.lastSeenAt }, pairingCode: 'code' }
    expect(validateCommandResponse('create_clipboard_collector_pairing', response)).toBe(response)
    expect(() => validateCommandResponse('create_clipboard_collector_pairing', { ...response, pairing: { ...response.pairing, scope: '' } })).toThrow('pairing')
    expect(() => validateCommandResponse('create_clipboard_collector_pairing', { ...response, pairingCode: '' })).toThrow('pairingCode')
    expect(() => validateCommandResponse('create_clipboard_collector_pairing', { ...response, pairingCode: {} })).toThrow('pairingCode')
  })
  it('requires explicit revocation confirmation from the server', () => {
    expect(validateCommandResponse('revoke_clipboard_collector_device', { revoked: true, device })).toEqual({ revoked: true, device })
    expect(() => validateCommandResponse('revoke_clipboard_collector_device', { revoked: false, device })).toThrow('revoked')
  })
})