import { allowedValue, emptyPayload, optionalBoolean, optionalClientRequestId, optionalString, plainObject, positiveInteger, requiredString, validateLimitOffset } from './commandSchemaUtils.mjs'

function fileId(payload) {
  const source = plainObject(payload)
  const id = positiveInteger(source.id, '文件 ID')
  if (!id) throw new Error('文件 ID 不能为空')
  return { id }
}

/** 原生系统浏览器只接收服务签发的文件下载地址，不允许任意协议或用户凭据 URL。 */
export function validateLibraryFileDownloadUrl(value) {
  const source = requiredString(value, '文件下载地址', 8192)
  if ([...source].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127 || character === '\\')) throw new Error('文件下载地址包含非法字符')
  let url
  try { url = new URL(source) } catch { throw new Error('文件下载地址无效') }
  const authority = source.split('://')[1]?.split(/[/?#]/)[0] || ''
  const tickets = url.searchParams.getAll('ticket'), downloads = url.searchParams.getAll('download')
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || authority.includes('@')
    || !url.pathname.startsWith('/api/library-files/') || tickets.length !== 1 || !tickets[0].trim()
    || downloads.length !== 1 || downloads[0] !== '1') throw new Error('仅支持带短期票据的文件下载地址')
  return url.href
}

export const LIBRARY_FILE_COMMAND_PAYLOAD_SCHEMAS = {
  open_library_file_download: (payload) => ({ url: validateLibraryFileDownloadUrl(plainObject(payload).url) }),
  upload_library_file: emptyPayload,
  list_library_files: (payload) => {
    const source = plainObject(payload)
    const groupId = positiveInteger(source.groupId, '素材库 ID')
    if (!groupId) throw new Error('素材库 ID 不能为空')
    return { groupId, query: optionalString(source.query, '文件搜索', 200) || '',
      status: allowedValue(source.status, new Set(['active', 'deleted', 'all']), '文件状态', 'active'),
      ...validateLimitOffset(source, { defaultLimit: 50, maxLimit: 200, maxOffset: 100_000 }) }
  },
  get_library_file: (payload) => {
    const source = plainObject(payload)
    const readSession = optionalString(source.readSession, '文件阅读连接', 43)
    if (readSession && !/^[A-Za-z0-9_-]{43}$/.test(readSession)) throw new Error('文件阅读连接无效')
    return { ...fileId(source), ...(readSession ? { readSession } : {}) }
  },
  update_library_file_directories: (payload) => {
    const source = plainObject(payload)
    if (!Array.isArray(source.directories) || source.directories.length > 50_000 || source.directories.some((value) => typeof value !== 'string' || value.length > 1024)) throw new Error('文件目录元数据无效')
    return { ...fileId(source), directories: source.directories }
  },
  delete_library_file: fileId,
  restore_library_file: fileId,
  retry_library_file_preview: fileId,
  move_library_file: (payload) => {
    const source = plainObject(payload)
    const groupId = positiveInteger(source.groupId, '素材库 ID')
    if (!groupId) throw new Error('素材库 ID 不能为空')
    return { ...fileId(source), groupId }
  },
  clear_library_files: (payload) => {
    const source = plainObject(payload)
    const groupId = positiveInteger(source.groupId, '素材库 ID')
    if (!groupId) throw new Error('素材库 ID 不能为空')
    return { groupId }
  },
  load_library_file_capabilities: emptyPayload,
  archive_library_file_resources: (payload) => {
    const source = plainObject(payload)
    return { ...fileId(source), enabled: optionalBoolean(source.enabled, '外链资源归档') ?? true }
  },
}

export function validateLibraryUploadMetadata(source) {
  const groupId = positiveInteger(source.groupId, '素材库 ID')
  const name = optionalString(source.name, '原文件名称', 255)
  if (!groupId || !name || /[/\\]/.test(name) || [...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) throw new Error('上传文件元数据无效')
  return { groupId, name, relativePath: optionalString(source.path, '文件相对路径', 1024) || name,
    requestId: optionalClientRequestId(source.requestId), parentFileId: positiveInteger(source.parentFileId, '所属文件 ID'),
    role: allowedValue(source.role, new Set(['resource', 'snapshot']), '资源角色', 'resource'),
    archiveExternal: optionalBoolean(source.archiveExternal, '归档外链资源') }
}