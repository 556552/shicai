import { lstat, mkdir, opendir, readFile, rename, rmdir, stat, unlink } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { staleLibraryStagingEntries } from './library-file-staging-gc.mjs'
import { dataDir } from './config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'
import { writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import { LIBRARY_FILE_ROOT, LIBRARY_FILE_CONVERSION_TIMEOUT_MS } from './library-file-config.mjs'

const directory = path.join(dataDir, 'tmp', 'library-file-gc')
const batchSize = readNumberEnv('LIBRARY_FILE_GC_BATCH_SIZE', 200, { integer: true, min: 1, max: 1000 })
const batchesPerRun = readNumberEnv('LIBRARY_FILE_GC_BATCHES_PER_RUN', 10, { integer: true, min: 1, max: 100 })
const retryMs = readNumberEnv('LIBRARY_FILE_GC_RETRY_MS', 5000, { integer: true, min: 250, max: 60_000 })
const scanBatchSize = readNumberEnv('LIBRARY_FILE_GC_SCAN_BATCH_SIZE', 200, { integer: true, min: 1, max: 1000 })
const scanIntervalMs = readNumberEnv('LIBRARY_FILE_GC_SCAN_INTERVAL_MS', 60_000, { integer: true, min: 1000, max: 24 * 60 * 60 * 1000 })
const orphanGraceMs = Math.max(LIBRARY_FILE_CONVERSION_TIMEOUT_MS + 300_000,
  readNumberEnv('LIBRARY_FILE_GC_ORPHAN_GRACE_MS', 24 * 60 * 60 * 1000, { integer: true, min: 300_000 }))
let running = false
let retryTimer
let registeredRunner
let scanning = false
let orphanIterator
let orphanPending = []
let lastScanAt = 0

async function* orphanEntries() {
  try {
    if (!(await lstat(LIBRARY_FILE_ROOT)).isDirectory()) return
    const folders = await opendir(LIBRARY_FILE_ROOT)
    for await (const folder of folders) {
      // 只检查本域写入器使用的 UUID 对象目录，不跟随符号链接或遍历旧图片域。
      yield null
      if (!folder.isDirectory() || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(folder.name)) continue
      let entries
      try { entries = await opendir(path.join(LIBRARY_FILE_ROOT, folder.name)) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
      for await (const entry of entries) {
        if (!entry.isFile()) { yield null; continue }
        const relativePath = `uploads/library-files/${folder.name}/${entry.name}`
        let info
        try { info = await lstat(path.join(LIBRARY_FILE_ROOT, folder.name, entry.name)) } catch (error) { if (error.code === 'ENOENT') { yield null; continue }; throw error }
        yield info.isFile() && Date.now() - info.mtimeMs >= orphanGraceMs ? relativePath : null
      }
      const folderPath = path.join(LIBRARY_FILE_ROOT, folder.name)
      const info = await lstat(folderPath).catch((error) => { if (error.code !== 'ENOENT') throw error })
      if (info?.isDirectory() && Date.now() - info.mtimeMs >= orphanGraceMs) await rmdir(folderPath).catch((error) => {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error
      })
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error }
}

/** 补回崩溃前未登记的对象；每次只读少量目录项，删除仍经过全部引用和备份租约校验。 */
export async function scanLibraryFileOrphans(runner = registeredRunner) {
  if (!runner || scanning) return
  scanning = true
  try {
    if (orphanPending.length) {
      if (!await runner(orphanPending)) return
      orphanPending = []
    }
    orphanIterator ??= (async function* () {
      yield* orphanEntries()
      yield* staleLibraryStagingEntries(orphanGraceMs)
    })()
    for (let visited = 0; visited < scanBatchSize; visited += 1) {
      const next = await orphanIterator.next()
      if (next.done) { orphanIterator = null; break }
      if (next.value) orphanPending.push(next.value)
    }
    if (orphanPending.length && await runner(orphanPending)) orphanPending = []
  } catch (error) { orphanIterator = null; throw error }
  finally { scanning = false }
}

/** 小批持久标记在进程退出和跨实例备份占锁后仍能重试，不保存已经归还连接池的连接。 */
export async function deferLibraryFileGc(paths) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const values = [...new Set(paths)].sort()
  for (let offset = 0; offset < values.length; offset += batchSize) {
    const content = JSON.stringify({ version: 1, paths: values.slice(offset, offset + batchSize) })
    const name = createHash('sha256').update(content).digest('hex')
    await writePrivateTextFileAtomic(path.join(directory, `${name}.json`), content)
  }
}

export async function drainLibraryFileGc(runner = registeredRunner) {
  if (!runner || running) return
  running = true
  try {
    let handle
    try { handle = await opendir(directory) } catch (error) { if (error.code === 'ENOENT') return; throw error }
    let processed = 0
    // 每轮按目录迭代器读取少量批次，不把整条回收队列或原件装入内存。
    for await (const entry of handle) {
      if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue
      const marker = path.join(directory, entry.name)
      let job
      try {
        if ((await stat(marker)).size > 1024 * 1024) throw new Error('回收标记超过读取预算')
        job = JSON.parse(await readFile(marker, 'utf8'))
        if (job.version !== 1 || !Array.isArray(job.paths) || !job.paths.length || job.paths.length > 1000
          || job.paths.some((value) => typeof value !== 'string' || value.length > 512 || !/^uploads\/(?:library-files|materials|backgrounds)\//.test(value))) throw new Error('回收标记格式无效')
      } catch (error) {
        if (error.code === 'ENOENT') continue
        // 异常标记保留以便排查，但不让它持续阻塞后面的正常候选。
        await rename(marker, `${marker}.invalid`).catch(() => undefined)
        console.warn(`[library-files] 无法读取回收标记：${error.message}`)
        continue
      }
      if (!await runner(job.paths)) break
      await unlink(marker).catch((error) => { if (error.code !== 'ENOENT') throw error })
      processed += 1
      if (processed >= batchesPerRun) break
    }
  } finally { running = false }
}

export function startLibraryFileGcRetry(runner) {
  registeredRunner = runner
  if (retryTimer) return
  retryTimer = setInterval(() => {
    void (async () => {
      await drainLibraryFileGc()
      if (Date.now() - lastScanAt >= scanIntervalMs) { lastScanAt = Date.now(); await scanLibraryFileOrphans() }
    })().catch((error) => console.warn(`[library-files] 延迟回收将在后续重试：${error.message}`))
  }, retryMs)
  retryTimer.unref?.()
}