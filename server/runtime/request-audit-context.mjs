import { optionalLabel } from '../utils/names.mjs'
import { accessClientKey } from './access.mjs'

export function actorLabel(req, payload = {}) {
  const explicit = optionalLabel(payload.actorLabel)
  if (!req) return explicit || 'system'
  return `browser:${accessClientKey(req)}`.slice(0, 120)
}

export function sourceDeviceLabel(req, payload = {}) {
  const explicit = optionalLabel(payload.sourceDevice)
  if (explicit) return explicit.slice(0, 500)
  if (!req) return 'system'
  const userAgentHeader = req.headers?.['user-agent']
  const clientIdHeader = req.headers?.['x-client-id']
  const userAgent = `${Array.isArray(userAgentHeader) ? userAgentHeader[0] : userAgentHeader ?? ''}`.trim()
  const clientId = `${Array.isArray(clientIdHeader) ? clientIdHeader[0] : clientIdHeader ?? ''}`.trim()
  return [userAgent || '未知设备', clientId ? `客户端 ${clientId}` : ''].filter(Boolean).join(' · ').slice(0, 500)
}
