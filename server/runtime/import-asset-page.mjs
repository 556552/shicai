import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { IMPORT_ASSET_RESPONSE_MAX_BYTES } from './config.mjs'

export async function loadImportAssetPage(conn, sessionId, clientItemId, payload) {
  const offset = Math.max(0, Math.floor(Number(payload.offset) || 0))
  const limit = payload.limit === undefined ? MAX_ARRAY_LENGTH + 1 : Math.min(20, Math.max(1, Math.floor(Number(payload.limit) || 1)))
  const [rows] = await conn.query(
    `SELECT file_name, mime_type, file_size, content_hash, staging_file_path, asset_index,
            thumbnail_staging_file_path, thumbnail_mime_type, thumbnail_size
     FROM import_item_assets WHERE session_id = ? AND client_item_id = ?
     ORDER BY asset_index ASC, id ASC LIMIT ? OFFSET ?`, [sessionId, clientItemId, limit + 1, offset],
  )
  return { rows: rows.slice(0, limit), offset, hasMore: rows.length > limit }
}

export async function readImportAssetPage(page, variant, { readFile, resolvePath, maxBytes = IMPORT_ASSET_RESPONSE_MAX_BYTES }) {
  const assets = page.rows.map((row) => {
    const thumbnail = variant === 'thumbnail' && Boolean(row.thumbnail_staging_file_path)
    return {
      fileName: row.file_name,
      mimeType: thumbnail ? row.thumbnail_mime_type : row.mime_type,
      fileSize: Number((thumbnail ? row.thumbnail_size : row.file_size) ?? 0),
      contentHash: row.content_hash ?? '', assetIndex: Number(row.asset_index ?? 0),
      variant: thumbnail ? 'thumbnail' : 'original',
      path: thumbnail ? row.thumbnail_staging_file_path : row.staging_file_path,
    }
  })
  const budgetError = () => new Error('导入图片响应超过大小限制，请使用 limit 和 offset 分页或缩略图预览')
  // 读盘前用暂存元数据预算，随后再核对实际大小；旧客户端也不会一次生成无限 base64。
  let estimatedBytes = 1024
  for (const asset of assets) estimatedBytes += 4 * Math.ceil(asset.fileSize / 3) + Buffer.byteLength(JSON.stringify(asset)) + 64
  if (estimatedBytes > maxBytes) throw budgetError()
  let actualBytes = 1024
  const output = []
  for (const asset of assets) {
    const { path, ...metadata } = asset
    const data = await readFile(resolvePath(path))
    actualBytes += 4 * Math.ceil(data.length / 3) + Buffer.byteLength(JSON.stringify(asset)) + 64
    if (actualBytes > maxBytes) throw budgetError()
    output.push({ ...metadata, dataUrl: `data:${asset.mimeType};base64,${data.toString('base64')}` })
  }
  return { assets: output, offset: page.offset, hasMore: page.hasMore, nextOffset: page.hasMore ? page.offset + output.length : null }
}