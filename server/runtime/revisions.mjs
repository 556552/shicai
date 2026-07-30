export function expectedRevision(value) {
  if (value === undefined || value === null || value === '') return null
  const revision = Math.trunc(Number(value))
  if (!Number.isSafeInteger(revision) || revision <= 0) throw new Error('数据版本不正确')
  return revision
}

export function revisionConflict(target, currentRevision) {
  const error = new Error(`${target}已在其他设备更新，请刷新后确认修改`)
  error.statusCode = 409
  error.code = 'REVISION_CONFLICT'
  error.details = {
    target,
    currentRevision: Math.max(1, Math.trunc(Number(currentRevision) || 1)),
  }
  return error
}
