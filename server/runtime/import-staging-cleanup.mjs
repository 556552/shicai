import { readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { readNumberEnv } from '../utils/numbers.mjs'

const cleanupConcurrency = readNumberEnv('IMPORT_STAGING_CLEANUP_CONCURRENCY', 2, { integer: true, min: 1, max: 8 })

async function hasRecentPath(targetPath, deadline) {
  const info = await stat(targetPath)
  // 中文注释：只需判定是否过期；目录或任一子节点仍新鲜时，无需扫描剩余子树。
  if (info.mtimeMs >= deadline) return true
  if (!info.isDirectory()) return false
  const children = await readdir(targetPath, { withFileTypes: true })
  for (const entry of children) {
    if (await hasRecentPath(path.join(targetPath, entry.name), deadline)) return true
  }
  return false
}

export async function cleanupStagingDirectories({ directory, protectedSessionDirs, deadline, cleanupPending }) {
  const entries = await readdir(directory, { withFileTypes: true })
  let nextIndex = 0
  // 中文注释：会话共用固定数量 worker，子树逐项读取，限制磁盘任务与活动会话的数据库排队量。
  await Promise.all(Array.from({ length: Math.min(cleanupConcurrency, entries.length) }, async () => {
    while (nextIndex < entries.length) {
      const entry = entries[nextIndex++]
      if (!entry.isDirectory()) continue
      const fullPath = path.join(directory, entry.name)
      try {
        if (protectedSessionDirs.has(entry.name)) await cleanupPending(fullPath, deadline, entry.name)
        else if (!await hasRecentPath(fullPath, deadline)) await rm(fullPath, { recursive: true, force: true })
      } catch {
        // 与原有 allSettled 一致：保留无法核实的目录，单个会话失败不阻断其余清理。
      }
    }
  }))
}