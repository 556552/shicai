import path from 'node:path'

export function isPathInside(basePath, targetPath) {
  const relativePath = path.relative(path.resolve(basePath), path.resolve(targetPath))
  return !relativePath || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath))
}

export function safePathSegment(value, fallback = 'item', maxLength = 120) {
  return `${value ?? ''}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, maxLength) || fallback
}

export function safeZipPath(filePath) {
  const normalized = `${filePath ?? ''}`.replace(/\\/g, '/').replace(/^\/+/, '')
  if (
    !normalized ||
    normalized.includes('\0') ||
    normalized.split('/').some((part) => part === '..')
  ) {
    throw new Error(`备份包路径不安全：${filePath}`)
  }
  return normalized
}
