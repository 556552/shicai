import path from 'node:path'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { PUBLIC_ORIGIN, SECURITY_HEADERS, projectRoot } from './config.mjs'
import { sendJson } from './http.mjs'

const MANIFEST_MAX_BYTES = 32 * 1024
const ARCHIVE_MAX_BYTES = 128 * 1024 * 1024
const verifiedArchives = new Map()
const fileStamp = (stat) => `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`
const failure = (reason) => Object.assign(new Error(reason), { releaseReason: reason })
const configuredServer = () => process.env.CLIPBOARD_HELPER_SERVER_URL || PUBLIC_ORIGIN

function normalizedServer(value) {
  if (typeof value !== 'string' || !value.trim()) throw failure('安装包尚未配置预填服务地址')
  let url
  try { url = new URL(value.trim()) } catch { throw failure('安装包预填服务地址无效') }
  if (url.username || url.password || url.search || url.hash || !url.hostname
    || url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw failure('安装包预填服务地址无效')
  const pathname = url.pathname.replace(/^\/+|\/+$/g, '')
  return `${url.origin}${pathname ? `/${pathname}` : ''}`
}

function releaseMetadata(source, serverURL) {
  if (!source || typeof source !== 'object' || Array.isArray(source) || source.protocolVersion !== 1
    || typeof source.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(source.version)
    || typeof source.fileName !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,230}\.zip$/.test(source.fileName)
    || !Number.isSafeInteger(source.byteLength) || source.byteLength <= 0 || source.byteLength > ARCHIVE_MAX_BYTES
    || typeof source.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(source.sha256)
    || typeof source.minimumMacOS !== 'string' || !/^\d+\.\d+(?:\.\d+)?$/.test(source.minimumMacOS)
    || !Array.isArray(source.architectures) || !source.architectures.length || source.architectures.length > 2
    || source.architectures.some((architecture) => !['arm64', 'x86_64'].includes(architecture))
    || new Set(source.architectures).size !== source.architectures.length
    || !['notarized', 'development'].includes(source.distribution)) throw failure('安装包发布信息校验未通过，请重新发布')
  const preset = normalizedServer(source.serverURL)
  if (serverURL && preset !== normalizedServer(serverURL)) throw failure('安装包预填地址与本站配置不一致，请重新发布')
  return { protocolVersion: 1, version: source.version, fileName: source.fileName, byteLength: source.byteLength,
    sha256: source.sha256, serverURL: preset, minimumMacOS: source.minimumMacOS,
    architectures: [...source.architectures], distribution: source.distribution }
}

async function readMetadata(filePath) {
  const stat = await lstat(filePath)
  if (!stat.isFile() || stat.size > MANIFEST_MAX_BYTES) throw failure('安装包发布信息校验未通过，请重新发布')
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const chunks = []
    let bytes = 0
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += chunk.length
      if (bytes > MANIFEST_MAX_BYTES) throw failure('安装包发布信息超过容量上限')
      chunks.push(chunk)
    }
    if (fileStamp(stat) !== fileStamp(await handle.stat())) throw failure('安装包发布信息正在更新，请稍后重试')
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } finally { await handle.close() }
}

async function verifyArchive(filePath, release) {
  const stat = await lstat(filePath)
  if (!stat.isFile() || stat.size !== release.byteLength || stat.size > ARCHIVE_MAX_BYTES) throw failure('安装包文件或长度校验未通过，请重新发布')
  const stamp = fileStamp(stat)
  const key = `${filePath}:${stamp}:${release.sha256}`
  let verificationPromise = verifiedArchives.get(key)
  if (!verificationPromise) {
    verificationPromise = (async () => {
      const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
      try {
        if (fileStamp(await handle.stat()) !== stamp) throw failure('安装包正在更新，请稍后重试')
        const digest = createHash('sha256')
        let bytes = 0
        let prefix = Buffer.alloc(0)
        for await (const chunk of handle.createReadStream({ autoClose: false })) {
          bytes += chunk.length
          if (bytes > ARCHIVE_MAX_BYTES || bytes > release.byteLength) throw failure('安装包文件超过容量上限')
          if (prefix.length < 4) prefix = Buffer.concat([prefix, chunk.subarray(0, 4 - prefix.length)])
          digest.update(chunk)
        }
        if (bytes !== release.byteLength || digest.digest('hex') !== release.sha256 || !prefix.equals(Buffer.from([0x50, 0x4b, 3, 4]))) throw failure('安装包完整性校验未通过，请重新发布')
        if (fileStamp(await handle.stat()) !== stamp || fileStamp(await lstat(filePath)) !== stamp) throw failure('安装包正在更新，请稍后重试')
      } finally { await handle.close() }
    })().catch((error) => { verifiedArchives.delete(key); throw error })
    verifiedArchives.set(key, verificationPromise)
    // HTTP 重复状态查询复用流式校验；目录变更由 stat 指纹失效，不累计无限缓存。
    while (verifiedArchives.size > 16) verifiedArchives.delete(verifiedArchives.keys().next().value)
  }
  await verificationPromise
  return stamp
}

const unavailableStatus = (error) => ({ available: false, reason: error?.releaseReason ?? (error?.code === 'ENOENT' ? '尚未发布 Mac 助手安装包' : '安装包校验未通过，请联系维护者重新发布') })
async function inspectRelease(directory, serverURL) {
  if (typeof directory !== 'string' || !directory) throw failure('尚未发布 Mac 助手安装包')
  const root = await realpath(path.resolve(directory))
  const release = releaseMetadata(await readMetadata(path.join(root, 'release-metadata.json')), serverURL)
  const archivePath = path.join(root, release.fileName)
  const archiveStamp = await verifyArchive(archivePath, release)
  return { status: { available: true, release }, archivePath, archiveStamp }
}

/** 仅返回可公开发布信息；部署脚本与 HTTP 共用相同的路径、摘要及预填地址校验。 */
export async function loadClipboardHelperRelease(directory, { serverURL = configuredServer() } = {}) {
  try { return (await inspectRelease(directory, serverURL)).status }
  catch (error) { return unavailableStatus(error) }
}

export function createClipboardHelperReleaseService({ directory = process.env.CLIPBOARD_HELPER_RELEASE_DIR || path.join(projectRoot, 'clipboard-helper-release'), serverURL = configuredServer() } = {}) {
  return {
    async serve(req, res, url, requireAccess) {
      if (!['GET', 'HEAD'].includes(req.method) || !['/api/clipboard-helper/release', '/api/clipboard-helper/download'].includes(url.pathname)) return false
      if (!requireAccess(req, res, 'list_clipboard_collector_devices')) return true
      const inspected = await inspectRelease(directory, serverURL).catch((error) => ({ status: unavailableStatus(error) }))
      const status = inspected.status
      if (url.pathname.endsWith('/release')) {
        if (req.method === 'HEAD') {
          const body = JSON.stringify({ ...status, requestId: res.requestId })
          res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body), ...(res.requestId ? { 'x-request-id': res.requestId } : {}), ...(res.extraHeaders ?? {}) })
          res.end()
        } else sendJson(res, 200, status)
        return true
      }
      if (!status.available) { sendJson(res, 404, { error: status.reason }); return true }
      const release = status.release
      const headers = { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${release.fileName}"`, 'cache-control': 'no-store', etag: `"${release.sha256}"` }
      let handle
      try {
        // 校验后只打开真实目录中的同一文件，核对 inode/stat 并使用同一 FD 输出，避免路径替换竞态。
        handle = await open(inspected.archivePath, constants.O_RDONLY | constants.O_NOFOLLOW)
        const stat = await handle.stat()
        if (!stat.isFile() || fileStamp(stat) !== inspected.archiveStamp) throw failure('安装包正在更新，请稍后重试')
        res.writeHead(200, { ...SECURITY_HEADERS, ...headers, 'content-length': release.byteLength, ...(res.requestId ? { 'x-request-id': res.requestId } : {}), ...(res.extraHeaders ?? {}) })
        if (req.method === 'HEAD') res.end()
        else await pipeline(handle.createReadStream({ autoClose: false }), res)
      } catch (error) {
        if (!res.headersSent) sendJson(res, 404, { error: unavailableStatus(error).reason })
        else if (!res.destroyed) res.destroy()
      } finally { if (handle) await handle.close() }
      return true
    },
  }
}