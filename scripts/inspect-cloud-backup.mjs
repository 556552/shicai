#!/usr/bin/env node
import { createReadStream } from 'node:fs'
import { lstat, mkdir, open } from 'node:fs/promises'
import path from 'node:path'
import { createGunzip } from 'node:zlib'

function positiveInteger(name, fallback) {
  const raw = `${process.env[name] ?? ''}`.trim()
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} 必须是正整数`)
  return value
}

const limits = {
  entries: positiveInteger('BACKUP_ARCHIVE_MAX_ENTRIES', 200_000),
  entryBytes: positiveInteger('BACKUP_ARCHIVE_MAX_ENTRY_BYTES', 8 * 1024 * 1024 * 1024),
  expandedBytes: positiveInteger('BACKUP_ARCHIVE_MAX_EXPANDED_BYTES', 32 * 1024 * 1024 * 1024),
}
const metadataBytesLimit = Math.min(limits.entryBytes, 1024 * 1024)

class StreamCursor {
  constructor(stream) {
    this.iterator = stream[Symbol.asyncIterator]()
    this.chunk = Buffer.alloc(0)
    this.offset = 0
  }

  async consume(length, onChunk, allowEof = false) {
    let remaining = length
    let consumed = 0
    while (remaining > 0) {
      if (this.offset >= this.chunk.length) {
        const next = await this.iterator.next()
        if (next.done) {
          if (allowEof && consumed === 0) return false
          throw new Error('归档在成员结束前被截断')
        }
        this.chunk = Buffer.from(next.value)
        this.offset = 0
      }
      const size = Math.min(remaining, this.chunk.length - this.offset)
      const slice = this.chunk.subarray(this.offset, this.offset + size)
      if (onChunk) await onChunk(slice)
      this.offset += size
      remaining -= size
      consumed += size
    }
    return true
  }

  async buffer(length, allowEof = false) {
    const value = Buffer.allocUnsafe(length)
    let offset = 0
    const present = await this.consume(length, (chunk) => {
      chunk.copy(value, offset)
      offset += chunk.length
    }, allowEof)
    return present ? value : null
  }
}

function tarString(buffer) {
  const end = buffer.indexOf(0)
  return buffer.subarray(0, end >= 0 ? end : buffer.length).toString('utf8')
}

function tarNumber(buffer, label) {
  if (buffer[0] & 0x80) {
    const bytes = Buffer.from(buffer)
    bytes[0] &= 0x7f
    let value = 0n
    for (const byte of bytes) value = value * 256n + BigInt(byte)
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${label} 超出安全整数范围`)
    return Number(value)
  }
  const text = buffer.toString('ascii').replace(/\0.*$/, '').trim()
  if (!text) return 0
  if (!/^[0-7]+$/.test(text)) throw new Error(`${label} 不是有效八进制数`)
  const value = Number.parseInt(text, 8)
  if (!Number.isSafeInteger(value)) throw new Error(`${label} 超出安全整数范围`)
  return value
}

function assertTarChecksum(header) {
  const expected = tarNumber(header.subarray(148, 156), 'TAR 校验和')
  let actual = 0
  for (let index = 0; index < header.length; index += 1) {
    actual += index >= 148 && index < 156 ? 0x20 : header[index]
  }
  if (actual !== expected) throw new Error('TAR 成员头校验和无效')
}

function normalizedArchivePath(rawPath) {
  if (!rawPath || rawPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(rawPath)) {
    throw new Error(`归档包含不安全路径：${rawPath || '<empty>'}`)
  }
  const segments = rawPath.split('/')
  if (segments.includes('..')) throw new Error(`归档包含不安全路径：${rawPath}`)
  return segments.filter((segment) => segment && segment !== '.').join('/')
}

function isAppleDoublePath(archivePath) {
  const name = archivePath.split('/').at(-1) ?? ''
  return name.startsWith('._')
}

function parsePaxPath(buffer) {
  let offset = 0
  let result = ''
  while (offset < buffer.length) {
    const space = buffer.indexOf(0x20, offset)
    if (space < 0) throw new Error('PAX 元数据长度无效')
    const length = Number(buffer.subarray(offset, space).toString('ascii'))
    if (!Number.isSafeInteger(length) || length <= 0 || offset + length > buffer.length) {
      throw new Error('PAX 元数据长度无效')
    }
    const record = buffer.subarray(space + 1, offset + length - 1).toString('utf8')
    const separator = record.indexOf('=')
    if (separator > 0 && record.slice(0, separator) === 'path') result = record.slice(separator + 1)
    offset += length
  }
  return result
}

async function writeAll(file, chunk) {
  let offset = 0
  while (offset < chunk.length) {
    const { bytesWritten } = await file.write(chunk, offset)
    if (!bytesWritten) throw new Error('归档成员写入中断')
    offset += bytesWritten
  }
}

async function inspectTarGzip(archivePath, policy) {
  const source = createReadStream(archivePath)
  const gunzip = createGunzip()
  source.pipe(gunzip)
  const cursor = new StreamCursor(gunzip)
  let entryCount = 0
  let headerCount = 0
  let fileBytes = 0
  let payloadBytes = 0
  let largestEntryBytes = 0
  let pendingLongPath = ''
  let pendingPaxPath = ''
  let foundEnd = false

  try {
    while (true) {
      const header = await cursor.buffer(512, true)
      if (!header) break
      if (header.every((byte) => byte === 0)) {
        const secondEndBlock = await cursor.buffer(512)
        if (!secondEndBlock.every((byte) => byte === 0)) throw new Error('TAR 结束块无效')
        foundEnd = true
        break
      }
      assertTarChecksum(header)
      headerCount += 1
      if (headerCount > limits.entries * 2 + 16) throw new Error(`归档头数量超过预算 ${limits.entries}`)

      const name = tarString(header.subarray(0, 100))
      const prefix = tarString(header.subarray(345, 500))
      const rawHeaderPath = prefix ? `${prefix}/${name}` : name
      const size = tarNumber(header.subarray(124, 136), `成员 ${rawHeaderPath} 的大小`)
      const type = String.fromCharCode(header[156] || 0)
      if (size > limits.entryBytes) {
        throw new Error(`归档单项字节数超过预算 ${limits.entryBytes}：${rawHeaderPath}`)
      }
      payloadBytes += size
      if (payloadBytes > limits.expandedBytes) {
        throw new Error(`归档展开总字节数超过预算 ${limits.expandedBytes}`)
      }

      if (type === 'L' || type === 'x') {
        if (size > metadataBytesLimit) throw new Error(`归档路径元数据超过预算 ${metadataBytesLimit}`)
        const metadata = await cursor.buffer(size)
        if (type === 'L') pendingLongPath = tarString(metadata)
        else pendingPaxPath = parsePaxPath(metadata)
      } else {
        if (type === 'K' || type === 'g') throw new Error(`归档包含不允许的元数据类型：${type}`)
        if (type !== '0' && type !== '\0' && type !== '5') {
          throw new Error(`归档包含不允许的链接或特殊文件类型：${type}`)
        }
        entryCount += 1
        if (entryCount > limits.entries) throw new Error(`归档文件数超过预算 ${limits.entries}`)
        const archiveEntryPath = normalizedArchivePath(pendingPaxPath || pendingLongPath || rawHeaderPath)
        pendingPaxPath = ''
        pendingLongPath = ''
        const regularFile = type === '0' || type === '\0'
        const outputPath = policy.entry({ path: archiveEntryPath, regularFile, size })
        if (regularFile) {
          fileBytes += size
          largestEntryBytes = Math.max(largestEntryBytes, size)
        }
        if (outputPath && regularFile) {
          const output = await open(outputPath, 'wx', 0o600)
          try {
            await cursor.consume(size, (chunk) => writeAll(output, chunk))
          } finally {
            await output.close()
          }
        } else {
          await cursor.consume(size)
        }
      }
      const padding = (512 - (size % 512)) % 512
      if (padding) await cursor.consume(padding)
    }
    if (!foundEnd) throw new Error('TAR 缺少完整结束块')
    policy.finish()
    return { entries: entryCount, fileBytes, largestEntryBytes, payloadBytes }
  } finally {
    source.destroy()
    gunzip.destroy()
  }
}

function outerPolicy(outputDirectory) {
  const allowed = new Set(['random_token_studio.sql.gz', 'server-data.tgz', 'manifest.txt'])
  const required = new Set(['random_token_studio.sql.gz', 'server-data.tgz'])
  const seen = new Set()
  return {
    entry(entry) {
      if (!entry.path && !entry.regularFile) return null
      // macOS bsdtar 会附带并在普通列表中隐藏 AppleDouble 元数据；不恢复这些旁路成员。
      if (isAppleDoublePath(entry.path)) return null
      if (!allowed.has(entry.path) || !entry.regularFile) {
        throw new Error(`外层备份包包含非预期路径：${entry.path || '<root>'}`)
      }
      if (seen.has(entry.path)) throw new Error(`外层备份包成员重复：${entry.path}`)
      seen.add(entry.path)
      return path.join(outputDirectory, entry.path)
    },
    finish() {
      for (const member of required) {
        if (!seen.has(member)) throw new Error(`外层备份包缺少成员：${member}`)
      }
    },
  }
}

function serverDataPolicy() {
  const seen = new Set()
  let rootSeen = false
  return {
    entry(entry) {
      if (!entry.path) return null
      if (isAppleDoublePath(entry.path)) return null
      if (entry.path !== 'server-data' && !entry.path.startsWith('server-data/')) {
        throw new Error(`server-data.tgz 包含越界路径：${entry.path}`)
      }
      if (entry.path === 'server-data') {
        if (entry.regularFile || rootSeen) throw new Error('server-data.tgz 缺少唯一的 server-data 根目录')
        rootSeen = true
      }
      if (seen.has(entry.path)) throw new Error(`server-data.tgz 包含重复路径：${entry.path}`)
      seen.add(entry.path)
      return null
    },
    finish() {
      if (!rootSeen) throw new Error('server-data.tgz 缺少唯一的 server-data 根目录')
    },
  }
}

async function measureGunzip(filePath) {
  const source = createReadStream(filePath)
  const gunzip = createGunzip()
  source.pipe(gunzip)
  let bytes = 0
  try {
    for await (const chunk of gunzip) {
      bytes += chunk.length
      if (bytes > limits.entryBytes) throw new Error(`数据库 SQL 展开字节数超过单项预算 ${limits.entryBytes}`)
      if (bytes > limits.expandedBytes) throw new Error(`数据库 SQL 展开字节数超过总预算 ${limits.expandedBytes}`)
    }
    return bytes
  } finally {
    source.destroy()
    gunzip.destroy()
  }
}

async function main() {
  const archivePath = process.argv[2]
  const outputDirectory = process.argv[3]
  if (!archivePath || !outputDirectory) throw new Error('用法：inspect-cloud-backup.mjs <archive> <output-directory>')
  await mkdir(outputDirectory, { recursive: true })
  const outputStats = await lstat(outputDirectory)
  if (!outputStats.isDirectory() || outputStats.isSymbolicLink()) throw new Error('备份校验输出目录必须是真实目录')

  const outer = await inspectTarGzip(archivePath, outerPolicy(outputDirectory))
  const serverData = await inspectTarGzip(path.join(outputDirectory, 'server-data.tgz'), serverDataPolicy())
  const sqlBytes = await measureGunzip(path.join(outputDirectory, 'random_token_studio.sql.gz'))
  const restoredEntries = serverData.entries + 1
  const restoredBytes = serverData.fileBytes + sqlBytes
  if (restoredEntries > limits.entries) throw new Error(`归档文件数超过预算 ${limits.entries}`)
  if (restoredBytes > limits.expandedBytes) throw new Error(`归档展开总字节数超过预算 ${limits.expandedBytes}`)

  process.stdout.write([
    `outer_entries=${outer.entries}`,
    `outer_expanded_bytes=${outer.fileBytes}`,
    `restored_entries=${restoredEntries}`,
    `restored_expanded_bytes=${restoredBytes}`,
    `largest_entry_bytes=${Math.max(outer.largestEntryBytes, serverData.largestEntryBytes, sqlBytes)}`,
    '',
  ].join('\n'))
}

main().catch((error) => {
  console.error(`备份归档校验失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
