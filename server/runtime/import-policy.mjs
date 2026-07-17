function optionalPositiveLimit(env, name) {
  const raw = env[name]
  if (raw === undefined || `${raw}`.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null
}

function positiveInteger(env, name, fallback, min, max) {
  const value = Number(env[name])
  if (!Number.isFinite(value) || value <= 0) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

// 容量默认不设上限；如果受控部署确有需要，只通过服务端运行时变量配置。
export function resolveDocumentImportPolicy(env = process.env) {
  return Object.freeze({
    maxFileBytes: optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_FILE_BYTES'),
    maxTotalBytes: optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_TOTAL_BYTES'),
    maxPreviewItems: optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_PREVIEW_ITEMS'),
    maxPreviewImageBytes: optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_PREVIEW_IMAGE_BYTES'),
    maxDirectSaveImageBytes: optionalPositiveLimit(env, 'DOCUMENT_IMPORT_MAX_DIRECT_SAVE_IMAGE_BYTES'),
    rangeChunkBytes: positiveInteger(env, 'DOCUMENT_IMPORT_RANGE_CHUNK_BYTES', 16 * 1024 * 1024, 64 * 1024, 16 * 1024 * 1024),
  })
}

export const DOCUMENT_IMPORT_POLICY = resolveDocumentImportPolicy()

export function publicDocumentImportPolicy() {
  return { ...DOCUMENT_IMPORT_POLICY }
}
