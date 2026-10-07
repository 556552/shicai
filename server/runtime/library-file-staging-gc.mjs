import { lstat, opendir, realpath, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { LIBRARY_FILE_STAGING_ROOT } from './library-file-config.mjs'

/** 暂存路径不进入数据库；逐项检查安全年龄，不跟随链接，近期写入与非空目录一律保留。 */
export async function* staleLibraryStagingEntries(minimumAge) {
  async function* visit(directory) {
    if (!(await lstat(directory)).isDirectory() || await realpath(directory) !== directory) return
    const entries = await opendir(directory)
    for await (const entry of entries) {
      const target = path.join(directory, entry.name)
      yield null
      if (entry.isDirectory()) yield* visit(target)
      else if (entry.isFile()) {
        const info = await lstat(target).catch((error) => { if (error.code !== 'ENOENT') throw error })
        if (info?.isFile() && await realpath(target) === target && Date.now() - info.mtimeMs >= minimumAge) await unlink(target).catch((error) => { if (error.code !== 'ENOENT') throw error })
      }
    }
    await rmdir(directory).catch((error) => { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error })
  }
  try {
    const root = await lstat(LIBRARY_FILE_STAGING_ROOT)
    if (!root.isDirectory()) return
    const canonicalRoot = await realpath(LIBRARY_FILE_STAGING_ROOT)
    const entries = await opendir(canonicalRoot)
    for await (const entry of entries) {
      yield null
      if (!entry.isDirectory() || !/^(?:upload|preview|office)-[a-zA-Z0-9]{6}$/.test(entry.name)) continue
      const target = path.join(canonicalRoot, entry.name)
      const info = await lstat(target)
      if (info.isDirectory() && Date.now() - info.mtimeMs >= minimumAge) yield* visit(target)
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error }
}