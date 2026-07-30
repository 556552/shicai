import { isPlainObject } from './validation.mjs'

export function parseJsonObject(value) {
  if (!value) return null
  try {
    const parsed = typeof value === 'string' || Buffer.isBuffer(value) ? JSON.parse(value.toString()) : value
    return isPlainObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function jsonText(value) {
  if (value === undefined || value === null) return null
  return JSON.stringify(value)
}

export function parseJsonArray(value) {
  if (!value) return []
  try {
    const parsed = typeof value === 'string' || Buffer.isBuffer(value) ? JSON.parse(value.toString()) : value
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function parseJsonStringArray(value) {
  if (!value) return []
  try {
    const parsed = typeof value === 'string' || Buffer.isBuffer(value) ? JSON.parse(value.toString()) : value
    return Array.isArray(parsed)
      ? parsed.map((item) => `${item}`.trim().toLowerCase()).filter(Boolean)
      : []
  } catch {
    return []
  }
}
