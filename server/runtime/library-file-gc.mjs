import { mkdir, opendir, readFile, rename, stat, unlink } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { dataDir } from './config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'
import { writePrivateTextFileAtomic } from '../utils/private-files.mjs'

const directory = path.join(dataDir, 'tmp', 'library-file-gc')
const batchSize = readNumberEnv('LIBRARY_FILE_GC_BATCH_SIZE', 200, { integer: true, min: 1, max: 1000 })
const batchesPerRun = readNumberEnv('LIBRARY_FILE_GC_BATCHES_PER_RUN', 10, { integer: true, min: 1, max: 100 })
const retryMs = readNumberEnv('LIBRARY_FILE_GC_RETRY_MS', 5000, { integer: true, min: 250, max: 60_000 })
let running = false
let retryTimer
let registeredRunner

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
          || job.paths.some((value) => typeof value !== 'string' || value.length > 512 || !value.startsWith('uploads/library-files/'))) throw new Error('回收标记格式无效')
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
  retryTimer = setInterval(() => { void drainLibraryFileGc().catch((error) => console.warn(`[library-files] 延迟回收将在后续重试：${error.message}`)) }, retryMs)
  retryTimer.unref?.()
}