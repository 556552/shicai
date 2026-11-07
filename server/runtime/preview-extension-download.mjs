import { SECURITY_HEADERS } from './config.mjs'
import { sendJson } from './http.mjs'
import { packagePreviewExtension } from './preview-extension-package.mjs'

/** 扩展没有用户凭据和站点预设；每个服务进程仅首次下载时生成通用 ZIP。 */
export function createPreviewExtensionDownloadService({ directory } = {}) {
  let packaged
  return {
    async serve(req, res, url, requireAccess) {
      if (url.pathname !== '/api/preview-extension/download') return false
      if (!['GET', 'HEAD'].includes(req.method)) { sendJson(res, 405, { error: '请使用 GET 下载扩展' }); return true }
      if (!requireAccess(req, res, 'load_app_data')) return true
      try {
        packaged ??= packagePreviewExtension(directory).catch((error) => { packaged = null; throw error })
        const { archive, fileName } = await packaged
        if (res.destroyed || res.writableEnded) return true
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'application/zip', 'cache-control': 'no-store',
          'content-disposition': `attachment; filename="${fileName}"`, 'content-length': archive.length,
          ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
          ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
          'access-control-expose-headers': 'content-disposition, x-request-id',
          ...(res.requestId ? { 'x-request-id': res.requestId } : {}) })
        res.end(req.method === 'HEAD' ? undefined : archive)
      } catch {
        sendJson(res, 503, { error: '浏览器扩展暂时无法下载，请稍后重试' })
      }
      return true
    },
  }
}