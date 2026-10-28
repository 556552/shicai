import { IMPORT_LIBRARY_QUOTA_BYTES } from './config.mjs'

// Symbol 不能从 JSON 命令伪造，仅允许经过受限二进制上传路由传入临时文件。
export const BINARY_IMPORT_FILES = Symbol('binary-import-files')

// 批量预检许可只能由服务内部产生，外部 JSON 无法伪造。
export const BINARY_IMPORT_BATCH = Symbol('binary-import-batch')
let quotaTail = Promise.resolve()
export async function withImportQuotaLock(action) {
  if (!IMPORT_LIBRARY_QUOTA_BYTES) return action()
  const previous = quotaTail
  let release
  quotaTail = new Promise((resolve) => { release = resolve })
  await previous
  try { return await action() } finally { release() }
}