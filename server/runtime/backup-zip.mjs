import { parseJsonBuffer } from './json-parse.mjs'
import { withBackupCapacity } from './backup-lease.mjs'
import { prepareReliableRandomRestore } from './reliable-random-backup.mjs'
import { prepareBackupPersonalKnowledge } from './backup-personal-knowledge.mjs'
import { serializeJsonBuffer } from './json-stream.mjs'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { open, stat, unlink } from 'node:fs/promises'
import { crc32 as nativeCrc32, createInflateRaw, deflateRaw, inflateRaw } from 'node:zlib'
import { imageExtension, MAX_IMAGE_BYTES, sha256 } from '../media/assets.mjs'
import { safeZipPath } from '../utils/paths.mjs'
import { assertZipDirectoryEnd, checkedZipDirectoryBytes, zipDirectoryMetadata } from './backup-zip-directory.mjs'
import {
  MAX_ZIP_ENTRY_BYTES,
  MAX_ZIP_MANIFEST_BYTES,
  MAX_ZIP_RESTORE_BYTES,
  MAX_ZIP_RESTORE_ENTRIES,
  MAX_BACKUP_SOURCE_BYTES,
} from './config.mjs'

function backupAssetArchivePath(asset, content) {
  const hash = `${asset.content_hash ?? ''}`.trim() || sha256(content)
  return `assets/${hash}${imageExtension(asset.mime_type)}`
}

function backupBinaryReadBudget(asset, assetPath) {
  // 扩展文件 ZIP 的流式容量，不扩宽旧图片的整块内存读取预算。
  if (!assetPath.startsWith('library-files/')) return Math.min(MAX_IMAGE_BYTES, MAX_ZIP_ENTRY_BYTES)
  const size = Number(asset.fileSize)
  return Number.isSafeInteger(size) && size >= 0 ? Math.max(1, Math.min(size, MAX_ZIP_ENTRY_BYTES)) : MAX_ZIP_ENTRY_BYTES
}

const MAX_ZIP_ENTRY_COUNT = 0xffff
const MAX_BACKUP_ZIP_ENTRY_COUNT = Math.min(MAX_ZIP_ENTRY_COUNT, MAX_ZIP_RESTORE_ENTRIES)
const MAX_ZIP_UINT32 = 0xffffffff
const inflateRawAsync = promisify(inflateRaw)
const deflateRawAsync = promisify(deflateRaw)

function shouldCompressZipEntry(name, contentLength) {
  return contentLength >= 256 && (name === 'manifest.json' || name.endsWith('.json'))
}

function checkedBackupEntryTotal(currentTotal, name, contentLength) {
  const entryLimit = name === 'manifest.json' ? MAX_ZIP_MANIFEST_BYTES : MAX_ZIP_ENTRY_BYTES
  if (contentLength > entryLimit) throw new Error(`备份 ZIP 单个文件过大：${name}`)
  const nextTotal = currentTotal + contentLength
  if (nextTotal > MAX_ZIP_RESTORE_BYTES) {
    throw new Error('备份内容超过当前恢复容量，请提高 MAX_ZIP_RESTORE_BYTES 后重试')
  }
  return nextTotal
}

class BoundedBackupEntries extends Map {
  totalUncompressed = 0
  directoryBytes = 0

  set(rawName, rawContent) {
    const name = safeZipPath(rawName)
    if (this.has(name)) return this
    if (this.size >= MAX_BACKUP_ZIP_ENTRY_COUNT) throw new Error('备份 ZIP 文件数量过多，请分批导出')
    const directoryBytes = checkedZipDirectoryBytes(this.directoryBytes + 46 + Buffer.byteLength(name))
    const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent)
    this.totalUncompressed = checkedBackupEntryTotal(this.totalUncompressed, name, content.length)
    this.directoryBytes = directoryBytes
    return super.set(name, content)
  }
}

function crc32(buffer) {
  return nativeCrc32(buffer) >>> 0
}

function zipDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear())
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, day }
}

// 中文注释：压缩走异步 zlib。deflate 是 CPU 密集操作，大备份用同步版会把事件循环整段冻住，
// 期间所有请求（含健康检查）都无法响应；异步版把压缩交给 libuv 线程池。
async function createZipArchive(entries) {
  if (entries.size > MAX_BACKUP_ZIP_ENTRY_COUNT) {
    throw new Error(`备份 ZIP 文件数量超过 ${MAX_BACKUP_ZIP_ENTRY_COUNT}，请分批导出`)
  }
  const fileParts = []
  const centralParts = []
  let offset = 0
  let totalUncompressed = 0
  let directoryBytes = 0
  const { time, day } = zipDateTime()

  for (const [rawName, rawContent] of entries) {
    const name = safeZipPath(rawName)
    const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent)
    const nameBuffer = Buffer.from(name)
    directoryBytes = checkedZipDirectoryBytes(directoryBytes + 46 + nameBuffer.length)
    totalUncompressed = checkedBackupEntryTotal(totalUncompressed, name, content.length)
    if (content.length > MAX_ZIP_UINT32 || offset > MAX_ZIP_UINT32) {
      throw new Error('备份 ZIP 超过普通 ZIP 格式上限，请分批导出')
    }
    const checksum = crc32(content)
    const compressed = shouldCompressZipEntry(name, content.length) ? await deflateRawAsync(content, { level: 6 }) : content
    const stored = compressed.length < content.length ? compressed : content
    const method = stored === content ? 0 : 8

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(time, 10)
    localHeader.writeUInt16LE(day, 12)
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(stored.length, 18)
    localHeader.writeUInt32LE(content.length, 22)
    localHeader.writeUInt16LE(nameBuffer.length, 26)
    localHeader.writeUInt16LE(0, 28)
    fileParts.push(localHeader, nameBuffer, stored)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(time, 12)
    centralHeader.writeUInt16LE(day, 14)
    centralHeader.writeUInt32LE(checksum, 16)
    centralHeader.writeUInt32LE(stored.length, 20)
    centralHeader.writeUInt32LE(content.length, 24)
    centralHeader.writeUInt16LE(nameBuffer.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)
    centralParts.push(centralHeader, nameBuffer)
    offset += localHeader.length + nameBuffer.length + stored.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  if (centralDirectory.length > MAX_ZIP_UINT32 || offset > MAX_ZIP_UINT32) {
    throw new Error('备份 ZIP 超过普通 ZIP 格式上限，请分批导出')
  }
  const end = Buffer.alloc(22)
  const entryCount = entries.size
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entryCount, 8)
  end.writeUInt16LE(entryCount, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  const archive = Buffer.concat([...fileParts, centralDirectory, end])
  if (archive.length > MAX_ZIP_RESTORE_BYTES) throw new Error('备份 ZIP 文件超过当前恢复容量，请分批导出')
  return archive
}

async function createZipFileWriter(filePath, { signal } = {}) {
  signal?.throwIfAborted()
  const handle = await open(filePath, 'w', 0o600)
  const fileHash = createHash('sha256')
  const entries = []
  const names = new Set()
  let offset = 0
  let totalUncompressed = 0
  let directoryBytes = 0
  let closed = false

  const write = async (buffer) => {
    let written = 0
    while (written < buffer.length) {
      signal?.throwIfAborted()
      const result = await handle.write(buffer, written, buffer.length - written, offset + written)
      written += result.bytesWritten
    }
    fileHash.update(buffer)
    offset += buffer.length
  }

  return {
    async add(rawName, rawContent) {
      signal?.throwIfAborted()
      const name = safeZipPath(rawName)
      if (names.has(name)) return
      if (entries.length >= MAX_BACKUP_ZIP_ENTRY_COUNT) throw new Error(`备份 ZIP 文件数量超过 ${MAX_BACKUP_ZIP_ENTRY_COUNT}，请分批导出`)
      const content = Buffer.isBuffer(rawContent) ? rawContent : Buffer.from(rawContent)
      const nameBuffer = Buffer.from(name)
      directoryBytes = checkedZipDirectoryBytes(directoryBytes + 46 + nameBuffer.length)
      totalUncompressed = checkedBackupEntryTotal(totalUncompressed, name, content.length)
      if (content.length > MAX_ZIP_UINT32 || offset > MAX_ZIP_UINT32) {
        throw new Error('备份 ZIP 超过普通 ZIP 格式上限，请分批导出')
      }
      const checksum = crc32(content)
      const compressed = shouldCompressZipEntry(name, content.length)
        ? await deflateRawAsync(content, { level: 6 })
        : content
      const stored = compressed.length < content.length ? compressed : content
      const method = stored === content ? 0 : 8
      const { time, day } = zipDateTime()
      const localOffset = offset
      const localHeader = Buffer.alloc(30)
      localHeader.writeUInt32LE(0x04034b50, 0)
      localHeader.writeUInt16LE(20, 4)
      localHeader.writeUInt16LE(0, 6)
      localHeader.writeUInt16LE(method, 8)
      localHeader.writeUInt16LE(time, 10)
      localHeader.writeUInt16LE(day, 12)
      localHeader.writeUInt32LE(checksum, 14)
      localHeader.writeUInt32LE(stored.length, 18)
      localHeader.writeUInt32LE(content.length, 22)
      localHeader.writeUInt16LE(nameBuffer.length, 26)
      await write(localHeader)
      await write(nameBuffer)
      await write(stored)
      names.add(name)
      entries.push({ checksum, compressedLength: stored.length, contentLength: content.length, day, localOffset, method, nameBuffer, time })
    },
    // 原文件采用两遍有界流式读取：先校验内容并写标准 ZIP 头，再流式写入，不驻留整文件。
    async addFile(rawName, sourcePath, options = {}) {
      const name = safeZipPath(rawName)
      if (names.has(name)) return
      if (entries.length >= MAX_BACKUP_ZIP_ENTRY_COUNT) throw new Error('备份 ZIP 文件数量过多，请分批导出')
      const info = await stat(sourcePath)
      if (!info.isFile()) throw new Error(`备份文件不存在：${name}`)
      const contentLength = info.size
      if (options.sizeBytes !== undefined && contentLength !== Number(options.sizeBytes)) throw new Error(`备份文件大小不一致：${name}`)
      const nameBuffer = Buffer.from(name)
      directoryBytes = checkedZipDirectoryBytes(directoryBytes + 46 + nameBuffer.length)
      totalUncompressed = checkedBackupEntryTotal(totalUncompressed, name, contentLength)
      if (contentLength > MAX_ZIP_UINT32 || offset > MAX_ZIP_UINT32) throw new Error('备份 ZIP 超过普通 ZIP 格式上限，请分批导出')
      let checksum = 0
      const contentHash = createHash('sha256')
      for await (const chunk of createReadStream(sourcePath, { signal })) {
        checksum = nativeCrc32(chunk, checksum) >>> 0
        contentHash.update(chunk)
      }
      const expectedHash = contentHash.digest('hex')
      if (options.sha256 && expectedHash !== options.sha256) throw new Error(`备份文件校验失败：${name}`)
      const { time, day } = zipDateTime()
      const localOffset = offset
      const header = Buffer.alloc(30)
      header.writeUInt32LE(0x04034b50, 0)
      header.writeUInt16LE(20, 4)
      header.writeUInt16LE(time, 10)
      header.writeUInt16LE(day, 12)
      header.writeUInt32LE(checksum, 14)
      header.writeUInt32LE(contentLength, 18)
      header.writeUInt32LE(contentLength, 22)
      header.writeUInt16LE(nameBuffer.length, 26)
      await write(header)
      await write(nameBuffer)
      let copiedBytes = 0
      const copiedHash = createHash('sha256')
      for await (const chunk of createReadStream(sourcePath, { signal })) {
        copiedBytes += chunk.length
        if (copiedBytes > contentLength) throw new Error(`备份期间文件发生变化：${name}`)
        copiedHash.update(chunk)
        await write(chunk)
      }
      if (copiedBytes !== contentLength || copiedHash.digest('hex') !== expectedHash) throw new Error(`备份期间文件发生变化：${name}`)
      names.add(name)
      entries.push({ checksum, compressedLength: contentLength, contentLength, day, localOffset, method: 0, nameBuffer, time })
    },
    async finalize() {
      const centralOffset = offset
      for (const entry of entries) {
        const centralHeader = Buffer.alloc(46)
        centralHeader.writeUInt32LE(0x02014b50, 0)
        centralHeader.writeUInt16LE(20, 4)
        centralHeader.writeUInt16LE(20, 6)
        centralHeader.writeUInt16LE(0, 8)
        centralHeader.writeUInt16LE(entry.method, 10)
        centralHeader.writeUInt16LE(entry.time, 12)
        centralHeader.writeUInt16LE(entry.day, 14)
        centralHeader.writeUInt32LE(entry.checksum, 16)
        centralHeader.writeUInt32LE(entry.compressedLength, 20)
        centralHeader.writeUInt32LE(entry.contentLength, 24)
        centralHeader.writeUInt16LE(entry.nameBuffer.length, 28)
        centralHeader.writeUInt32LE(entry.localOffset, 42)
        await write(centralHeader)
        await write(entry.nameBuffer)
      }
      const centralLength = offset - centralOffset
      const end = Buffer.alloc(22)
      end.writeUInt32LE(0x06054b50, 0)
      end.writeUInt16LE(entries.length, 8)
      end.writeUInt16LE(entries.length, 10)
      end.writeUInt32LE(centralLength, 12)
      end.writeUInt32LE(centralOffset, 16)
      await write(end)
      if (offset > MAX_ZIP_RESTORE_BYTES) throw new Error('备份 ZIP 文件超过当前恢复容量，请分批导出')
      await handle.sync()
      await handle.close()
      closed = true
      return {
        checksum: fileHash.digest('hex'),
        entryCount: entries.length,
        sizeBytes: offset,
        totalUncompressedBytes: totalUncompressed,
      }
    },
    async abort() {
      if (!closed) await handle.close().catch(() => undefined)
      closed = true
      await unlink(filePath).catch(() => undefined)
    },
  }
}

function assertZipRange(buffer, offset, length, message) {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > buffer.length
  ) {
    throw new Error(message)
  }
}

function indexZipArchive(buffer) {
  const { entryCount, centralOffset, centralLength } = zipDirectoryMetadata(buffer)
  const centralEnd = centralOffset + centralLength
  const entries = new Map()
  let offset = centralOffset
  let totalUncompressed = 0

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > centralEnd) throw new Error('备份 ZIP 目录损坏')
    assertZipRange(buffer, offset, 46, '备份 ZIP 目录损坏')
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('备份 ZIP 目录损坏')
    const method = buffer.readUInt16LE(offset + 10)
    const expectedChecksum = buffer.readUInt32LE(offset + 16)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    assertZipRange(buffer, offset + 46, nameLength + extraLength + commentLength, '备份 ZIP 目录损坏')
    const name = safeZipPath(buffer.subarray(offset + 46, offset + 46 + nameLength).toString())
    offset += 46 + nameLength + extraLength + commentLength
    if (offset > centralEnd) throw new Error('备份 ZIP 目录损坏')
    if (name.endsWith('/')) continue
    if (entries.has(name)) throw new Error(`备份 ZIP 包含重复文件：${name}`)
    totalUncompressed += uncompressedSize
    if (totalUncompressed > MAX_ZIP_RESTORE_BYTES) throw new Error('备份 ZIP 解压后文件过大')
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES && name !== 'manifest.json') {
      throw new Error(`备份 ZIP 单个文件过大：${name}`)
    }
    entries.set(name, {
      name,
      method,
      expectedChecksum,
      compressedSize,
      uncompressedSize,
      localOffset,
    })
  }

  assertZipDirectoryEnd(buffer, offset, centralEnd)
  return { entries, totalUncompressed }
}

function compressedZipEntry(buffer, entry, options = {}) {
  if (!entry) return null
  const maxBytes = Math.max(1, Number(options.maxBytes) || MAX_ZIP_ENTRY_BYTES)
  if (entry.uncompressedSize > maxBytes) throw new Error(`备份 ZIP 单个文件过大：${entry.name}`)
  assertZipRange(buffer, entry.localOffset, 30, '备份 ZIP 文件头损坏')
  if (buffer.readUInt32LE(entry.localOffset) !== 0x04034b50) throw new Error('备份 ZIP 文件头损坏')
  const localMethod = buffer.readUInt16LE(entry.localOffset + 8)
  const localChecksum = buffer.readUInt32LE(entry.localOffset + 14)
  const localCompressedSize = buffer.readUInt32LE(entry.localOffset + 18)
  const localUncompressedSize = buffer.readUInt32LE(entry.localOffset + 22)
  if (
    localMethod !== entry.method ||
    localChecksum !== entry.expectedChecksum ||
    localCompressedSize !== entry.compressedSize ||
    localUncompressedSize !== entry.uncompressedSize
  ) {
    throw new Error(`备份 ZIP 文件头不一致：${entry.name}`)
  }
  const localNameLength = buffer.readUInt16LE(entry.localOffset + 26)
  const localExtraLength = buffer.readUInt16LE(entry.localOffset + 28)
  const dataOffset = entry.localOffset + 30 + localNameLength + localExtraLength
  assertZipRange(buffer, entry.localOffset + 30, localNameLength + localExtraLength, '备份 ZIP 文件头损坏')
  assertZipRange(buffer, dataOffset, entry.compressedSize, `备份 ZIP 内容损坏：${entry.name}`)
  return {
    compressed: buffer.subarray(dataOffset, dataOffset + entry.compressedSize),
    maxBytes,
  }
}

function validatedZipContent(entry, content) {
  if (!content) throw new Error(`不支持的 ZIP 压缩方式：${entry.method}`)
  if (content.length !== entry.uncompressedSize) throw new Error(`ZIP 文件大小校验失败：${entry.name}`)
  if (crc32(content) !== entry.expectedChecksum) throw new Error(`ZIP 文件 CRC 校验失败：${entry.name}`)
  return content
}

async function readZipEntryAsync(buffer, entry, options = {}) {
  const payload = compressedZipEntry(buffer, entry, options)
  if (!payload) return null
  const content = entry.method === 0
    ? payload.compressed
    : entry.method === 8
      ? await inflateRawAsync(payload.compressed, { maxOutputLength: Math.max(1, Math.min(entry.uncompressedSize, payload.maxBytes)) })
      : null
  return validatedZipContent(entry, content)
}

function openZipArchive(buffer) {
  const index = indexZipArchive(buffer)
  return {
    entries: index.entries,
    totalUncompressed: index.totalUncompressed,
    // 中文注释：内存归档与文件归档的 readFile 统一为异步解压，模块内不再残留会阻塞事件循环的
    // inflateRawSync；readFileAsync 保留为同义别名，避免改动既有调用点。
    readFile(name, options) {
      return readZipEntryAsync(buffer, index.entries.get(safeZipPath(name)), options)
    },
    readFileAsync(name, options) {
      return readZipEntryAsync(buffer, index.entries.get(safeZipPath(name)), options)
    },
  }
}

async function openZipFileArchive(filePath) {
  const fileStat = await stat(filePath)
  if (!fileStat.isFile() || fileStat.size < 22 || fileStat.size > MAX_ZIP_RESTORE_BYTES) {
    throw new Error('备份 ZIP 格式不正确或文件过大')
  }
  const handle = await open(filePath, 'r')
  const readAt = async (position, length, message) => {
    if (!Number.isInteger(position) || !Number.isInteger(length) || position < 0 || length < 0 || position + length > fileStat.size) {
      throw new Error(message)
    }
    const buffer = Buffer.allocUnsafe(length)
    let read = 0
    while (read < length) {
      const result = await handle.read(buffer, read, length - read, position + read)
      if (!result.bytesRead) throw new Error(message)
      read += result.bytesRead
    }
    return buffer
  }
  try {
    const tailLength = Math.min(fileStat.size, 65_557)
    const tail = await readAt(fileStat.size - tailLength, tailLength, '备份 ZIP 格式不正确')
    const { entryCount, centralLength, centralOffset } = zipDirectoryMetadata(tail, fileStat.size)
    const central = await readAt(centralOffset, centralLength, '备份 ZIP 目录损坏')
    const entries = new Map()
    let offset = 0
    let totalUncompressed = 0
    for (let index = 0; index < entryCount; index += 1) {
      assertZipRange(central, offset, 46, '备份 ZIP 目录损坏')
      if (central.readUInt32LE(offset) !== 0x02014b50) throw new Error('备份 ZIP 目录损坏')
      const method = central.readUInt16LE(offset + 10)
      const expectedChecksum = central.readUInt32LE(offset + 16)
      const compressedSize = central.readUInt32LE(offset + 20)
      const uncompressedSize = central.readUInt32LE(offset + 24)
      const nameLength = central.readUInt16LE(offset + 28)
      const extraLength = central.readUInt16LE(offset + 30)
      const commentLength = central.readUInt16LE(offset + 32)
      const localOffset = central.readUInt32LE(offset + 42)
      assertZipRange(central, offset + 46, nameLength + extraLength + commentLength, '备份 ZIP 目录损坏')
      const name = safeZipPath(central.subarray(offset + 46, offset + 46 + nameLength).toString())
      offset += 46 + nameLength + extraLength + commentLength
      if (name.endsWith('/')) continue
      if (entries.has(name)) throw new Error(`备份 ZIP 包含重复文件：${name}`)
      totalUncompressed += uncompressedSize
      if (totalUncompressed > MAX_ZIP_RESTORE_BYTES) throw new Error('备份 ZIP 解压后文件过大')
      if (uncompressedSize > MAX_ZIP_ENTRY_BYTES && name !== 'manifest.json') {
        throw new Error(`备份 ZIP 单个文件过大：${name}`)
      }
      entries.set(name, { name, method, expectedChecksum, compressedSize, uncompressedSize, localOffset })
    }
    assertZipDirectoryEnd(central, offset, centralLength)

    // 文件 ZIP 恢复与校验共用流式路径，输出大小/CRC/SHA 都在写入过程中验证。
    const streamFile = async (name, targetPath, options = {}) => {
      const entry = entries.get(safeZipPath(name))
      if (!entry) throw new Error(`备份 ZIP 缺少文件：${name}`)
      const maxBytes = Math.max(1, Number(options.maxBytes) || MAX_ZIP_ENTRY_BYTES)
      if (entry.uncompressedSize > maxBytes) throw new Error(`备份 ZIP 单个文件过大：${name}`)
      if (options.sizeBytes !== undefined && entry.uncompressedSize !== Number(options.sizeBytes)) throw new Error(`备份文件大小不一致：${name}`)
      const header = await readAt(entry.localOffset, 30, '备份 ZIP 文件头损坏')
      if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(8) !== entry.method
        || header.readUInt32LE(14) !== entry.expectedChecksum
        || header.readUInt32LE(18) !== entry.compressedSize
        || header.readUInt32LE(22) !== entry.uncompressedSize) throw new Error(`备份 ZIP 文件头不一致：${name}`)
      const dataOffset = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
      if (dataOffset + entry.compressedSize > centralOffset || ![0, 8].includes(entry.method)) throw new Error(`备份 ZIP 内容损坏：${name}`)
      const output = targetPath ? await open(targetPath, 'wx', 0o600) : null
      let length = 0
      let checksum = 0
      const hash = createHash('sha256')
      try {
        if (entry.compressedSize) {
          await pipeline(
            createReadStream(filePath, { start: dataOffset, end: dataOffset + entry.compressedSize - 1 }),
            ...(entry.method === 8 ? [createInflateRaw()] : []),
            async (source) => {
              for await (const chunk of source) {
                length += chunk.length
                if (length > Math.min(maxBytes, entry.uncompressedSize)) throw new Error(`备份 ZIP 解压后文件过大：${name}`)
                checksum = nativeCrc32(chunk, checksum) >>> 0
                hash.update(chunk)
                if (output) {
                  let written = 0
                  while (written < chunk.length) written += (await output.write(chunk, written, chunk.length - written)).bytesWritten
                }
              }
            },
          )
        }
        const contentHash = hash.digest('hex')
        if (length !== entry.uncompressedSize || checksum !== entry.expectedChecksum
          || (options.sha256 && contentHash !== options.sha256)) throw new Error(`备份 ZIP 文件校验失败：${name}`)
        if (options.sizeBytes !== undefined && length !== Number(options.sizeBytes)) throw new Error(`备份文件大小不一致：${name}`)
        await output?.sync()
        return { sizeBytes: length, contentHash }
      } catch (error) {
        await output?.close().catch(() => undefined)
        if (targetPath && output) await unlink(targetPath).catch(() => undefined)
        throw error
      } finally { await output?.close().catch(() => undefined) }
    }

    return {
      entries,
      totalUncompressed,
      readFileToPath: (name, targetPath, options) => streamFile(name, targetPath, options),
      validateFile: (name, options) => streamFile(name, null, options),
      async readFile(name, options = {}) {
        const entry = entries.get(safeZipPath(name))
        if (!entry) return null
        const maxBytes = Math.max(1, Number(options.maxBytes) || MAX_ZIP_ENTRY_BYTES)
        if (entry.uncompressedSize > maxBytes) throw new Error(`备份 ZIP 单个文件过大：${entry.name}`)
        const header = await readAt(entry.localOffset, 30, '备份 ZIP 文件头损坏')
        if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('备份 ZIP 文件头损坏')
        if (
          header.readUInt16LE(8) !== entry.method
          || header.readUInt32LE(14) !== entry.expectedChecksum
          || header.readUInt32LE(18) !== entry.compressedSize
          || header.readUInt32LE(22) !== entry.uncompressedSize
        ) throw new Error(`备份 ZIP 文件头不一致：${entry.name}`)
        const dataOffset = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
        const compressed = await readAt(dataOffset, entry.compressedSize, `备份 ZIP 内容损坏：${entry.name}`)
        const content = entry.method === 0
          ? compressed
          : entry.method === 8
            ? await inflateRawAsync(compressed, { maxOutputLength: Math.max(1, Math.min(entry.uncompressedSize, maxBytes)) })
            : null
        return validatedZipContent(entry, content)
      },
      close: () => handle.close(),
    }
  } catch (error) {
    await handle.close().catch(() => undefined)
    throw error
  }
}

async function parseZipArchive(buffer) {
  const archive = openZipArchive(buffer)
  const files = new Map()
  for (const name of archive.entries.keys()) {
    files.set(name, await archive.readFile(name))
  }
  return files
}

const createBackupZip = (...args) => withBackupCapacity(() => buildBackupZip(...args))

async function buildBackupZip(conn, options = {}) {
  if (typeof options.createBackupData !== 'function') throw new Error('备份数据创建器未配置')
  const includeMedia = options.includeMedia !== false
  const assetFiles = new BoundedBackupEntries()
  const backup = await options.createBackupData(conn, {
    assetMode: includeMedia ? 'path' : 'omit',
    zipFiles: assetFiles,
    signal: options.signal,
  })
  const entries = new BoundedBackupEntries()
  entries.set('manifest.json', await serializeJsonBuffer(backup, { space: 2, signal: options.signal }))
  for (const entry of assetFiles) entries.set(entry[0], entry[1])
  return {
    buffer: await createZipArchive(entries),
    backup,
    assetBytes: backup.assetBytes ?? 0,
    warningCount: backup.warnings?.length ?? 0,
  }
}

const createBackupZipFile = (...args) => withBackupCapacity(() => buildBackupZipFile(...args))

async function buildBackupZipFile(conn, filePath, options = {}) {
  if (typeof options.createBackupData !== 'function') throw new Error('备份数据创建器未配置')
  const writer = await createZipFileWriter(filePath, { signal: options.signal })
  try {
    const includeMedia = options.includeMedia !== false
    const backup = await options.createBackupData(conn, {
      assetMode: includeMedia ? 'path' : 'omit',
      zipFiles: writer,
      signal: options.signal,
    })
    await writer.add('manifest.json', await serializeJsonBuffer(backup, { space: 2, signal: options.signal }))
    const finalized = await writer.finalize()
    return {
      ...finalized,
      filePath,
      backup,
      assetBytes: backup.assetBytes ?? 0,
      warningCount: backup.warnings?.length ?? 0,
    }
  } catch (error) {
    await writer.abort()
    throw error
  }
}

async function parseBackupManifest(manifest, signal) {
  try {
    // 保留旧ZIP的UTF-8替换语义；HTTP请求仍使用严格解码，共用现有有界解析队列。
    return await parseJsonBuffer(manifest, { signal, fatal: false })
  } catch (error) {
    if (error?.statusCode || signal?.aborted) throw error
    throw new Error('备份 ZIP manifest.json 格式不正确', { cause: error })
  }
}

async function inspectBackupZip(buffer) {
  const archive = openZipArchive(buffer)
  const manifest = await archive.readFile('manifest.json', { maxBytes: MAX_ZIP_MANIFEST_BYTES })
  if (!manifest) throw new Error('备份 ZIP 缺少 manifest.json')
  const backup = await parseBackupManifest(manifest)
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) || !Array.isArray(backup.groups)) {
    throw new Error('备份 ZIP manifest.json 内容不正确')
  }
  prepareBackupPersonalKnowledge(backup)
  prepareReliableRandomRestore(backup)
  // 中文注释：读取全部条目会执行目录、大小与 CRC 校验，不能只校验 manifest。
  for (const name of archive.entries.keys()) await archive.readFile(name)
  return {
    backup,
    entryCount: archive.entries.size,
    totalUncompressedBytes: archive.totalUncompressed,
  }
}

async function inspectBackupZipFile(filePath) {
  const archive = await openZipFileArchive(filePath)
  try {
    const manifest = await archive.readFile('manifest.json', { maxBytes: MAX_ZIP_MANIFEST_BYTES })
    if (!manifest) throw new Error('备份 ZIP 缺少 manifest.json')
    const backup = await parseBackupManifest(manifest)
    if (!backup || typeof backup !== 'object' || Array.isArray(backup) || !Array.isArray(backup.groups)) {
      throw new Error('备份 ZIP manifest.json 内容不正确')
    }
    prepareBackupPersonalKnowledge(backup)
    prepareReliableRandomRestore(backup)
    for (const name of archive.entries.keys()) await archive.validateFile(name, { maxBytes: name === 'manifest.json' ? MAX_ZIP_MANIFEST_BYTES : MAX_ZIP_ENTRY_BYTES })
    return { backup, entryCount: archive.entries.size, totalUncompressedBytes: archive.totalUncompressed }
  } finally {
    await archive.close()
  }
}

async function restoreBackupZip(conn, buffer, options = {}) {
  if (typeof options.restoreBackupData !== 'function') throw new Error('备份数据恢复器未配置')
  const archive = openZipArchive(buffer)
  const manifest = await archive.readFileAsync('manifest.json', { maxBytes: MAX_ZIP_MANIFEST_BYTES })
  if (!manifest) throw new Error('备份 ZIP 缺少 manifest.json')
  const backup = await parseBackupManifest(manifest, options.signal)
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    throw new Error('备份 ZIP manifest.json 内容不正确')
  }
  const readAssetBuffer = async (asset) => {
    const assetPath = safeZipPath(asset.assetPath)
    const content = await archive.readFileAsync(assetPath, { maxBytes: backupBinaryReadBudget(asset, assetPath) })
    if (!content) throw new Error('备份 ZIP 缺少图片文件：' + assetPath)
    return content
  }
  const readSourceArtifactJson = async (artifact) => {
    const artifactPath = safeZipPath(artifact.artifactPath)
    const content = await archive.readFileAsync(artifactPath, { maxBytes: Math.min(MAX_ZIP_ENTRY_BYTES, MAX_BACKUP_SOURCE_BYTES) })
    if (!content) throw new Error('备份 ZIP 缺少原始来源快照：' + artifactPath)
    return content.toString('utf8')
  }
  const defaultGroupId = await options.restoreBackupData(conn, backup, {
    afterRestore: options.afterRestore,
    readAssetBuffer,
    readAssetBase64: async (asset) => (await readAssetBuffer(asset)).toString('base64'),
    readSourceArtifactJson,
  })
  return { defaultGroupId, backup }
}

async function restoreBackupZipFile(conn, filePath, options = {}) {
  if (typeof options.restoreBackupData !== 'function') throw new Error('备份数据恢复器未配置')
  const archive = await openZipFileArchive(filePath)
  try {
    const manifest = await archive.readFile('manifest.json', { maxBytes: MAX_ZIP_MANIFEST_BYTES })
    if (!manifest) throw new Error('备份 ZIP 缺少 manifest.json')
    const backup = await parseBackupManifest(manifest, options.signal)
    if (!backup || typeof backup !== 'object' || Array.isArray(backup)) throw new Error('备份 ZIP manifest.json 内容不正确')
    const readAssetBuffer = async (asset) => {
      const assetPath = safeZipPath(asset.assetPath)
      const content = await archive.readFile(assetPath, { maxBytes: backupBinaryReadBudget(asset, assetPath) })
      if (!content) throw new Error('备份 ZIP 缺少图片文件：' + assetPath)
      return content
    }
    const readSourceArtifactJson = async (artifact) => {
      const artifactPath = safeZipPath(artifact.artifactPath)
      const content = await archive.readFile(artifactPath, { maxBytes: Math.min(MAX_ZIP_ENTRY_BYTES, MAX_BACKUP_SOURCE_BYTES) })
      if (!content) throw new Error('备份 ZIP 缺少原始来源快照：' + artifactPath)
      return content.toString('utf8')
    }
    const defaultGroupId = await options.restoreBackupData(conn, backup, {
      afterRestore: options.afterRestore,
      readAssetBuffer,
      readAssetToFile: (asset, targetPath, limits) => archive.readFileToPath(safeZipPath(asset.assetPath), targetPath, limits),
      readAssetBase64: async (asset) => (await readAssetBuffer(asset)).toString('base64'),
      readSourceArtifactJson,
    })
    return { defaultGroupId, backup }
  } finally {
    await archive.close()
  }
}

export {
  backupAssetArchivePath,
  createBackupZip,
  createBackupZipFile,
  inspectBackupZip,
  inspectBackupZipFile,
  parseZipArchive,
  restoreBackupZip,
  restoreBackupZipFile,
}
