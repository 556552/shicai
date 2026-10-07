import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32, createInflateRaw } from 'node:zlib'
import iconv from 'iconv-lite'
import { LIBRARY_FILE_BUNDLE_MAX_BYTES, LIBRARY_FILE_MAX_RESOURCES, LIBRARY_FILE_ZIP_ENCODING } from './library-file-config.mjs'

export function safeLibraryRelativePath(value, fallback = '') {
  const source = `${value || fallback}`.replace(/\\/g, '/')
  if (!source || source.length > 1024 || [...source].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
    || source.startsWith('/') || /^[A-Za-z]:/.test(source)) {
    throw new Error('文件相对路径无效')
  }
  const segments = source.split('/')
  if (segments.some((segment) => !segment || segment === '..')) throw new Error('文件相对路径无效')
  const normalized = segments.filter((segment) => segment !== '.').join('/')
  if (!normalized) throw new Error('文件相对路径无效')
  return normalized
}

// ZIP 的 UTF-8 标记、Info-ZIP Unicode Path 和旧编码分别处理；解码后仍执行同一穿越防护。
function archiveName(bytes, flags, extra, encoding) {
  if (flags & 0x800) return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  for (let offset = 0; offset + 4 <= extra.length;) {
    const id = extra.readUInt16LE(offset), length = extra.readUInt16LE(offset + 2)
    offset += 4
    if (offset + length > extra.length) throw new Error('ZIP 扩展字段被截断')
    if (id === 0x7075 && length >= 5 && extra[offset] === 1 && extra.readUInt32LE(offset + 1) === crc32(bytes)) {
      return new TextDecoder('utf-8', { fatal: true }).decode(extra.subarray(offset + 5, offset + length))
    }
    offset += length
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch {
    if (!iconv.encodingExists(encoding)) throw new Error('ZIP 文件名编码配置无效')
    return iconv.decode(bytes, encoding)
  }
}

async function exactRead(handle, size, position) {
  const buffer = Buffer.alloc(size)
  const { bytesRead } = await handle.read(buffer, 0, size, position)
  if (bytesRead !== size) throw new Error('ZIP 文件被截断')
  return buffer
}

// 中文注释：先校验中央目录与预算，再逐文件异步解压，绝不将整个 ZIP/解包目录装进内存。
export async function extractLibraryArchive(archivePath, outputDir, options = {}) {
  const maxBytes = options.maxBytes ?? LIBRARY_FILE_BUNDLE_MAX_BYTES
  const maxEntries = options.maxEntries ?? LIBRARY_FILE_MAX_RESOURCES
  const info = await stat(archivePath)
  const handle = await open(archivePath, 'r')
  try {
    if (info.size < 22) throw new Error('ZIP 文件格式无效')
    const tailSize = Math.min(info.size, 65_557)
    const tail = await exactRead(handle, tailSize, info.size - tailSize)
    let end = -1
    for (let index = tail.length - 22; index >= 0; index -= 1) {
      if (tail.readUInt32LE(index) === 0x06054b50 && index + 22 + tail.readUInt16LE(index + 20) === tail.length) { end = index; break }
    }
    if (end < 0) throw new Error('ZIP 中央目录不存在')
    const count = tail.readUInt16LE(end + 10)
    const length = tail.readUInt32LE(end + 12)
    const offset = tail.readUInt32LE(end + 16)
    if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) || tail.readUInt16LE(end + 8) !== count
      || count === 0xffff || offset === 0xffffffff || length === 0xffffffff) throw new Error('不支持分卷或 ZIP64 资源包')
    if (count > maxEntries || length > 16 * 1024 * 1024 || length < count * 46
      || offset + length !== info.size - tail.length + end) throw new Error('ZIP 目录超过预算或边界无效')
    const directory = await exactRead(handle, length, offset)
    const entries = []
    const usedPaths = new Set()
    let cursor = 0
    let totalBytes = 0
    for (let index = 0; index < count; index += 1) {
      if (cursor + 46 > length || directory.readUInt32LE(cursor) !== 0x02014b50) throw new Error('ZIP 目录无效')
      const flags = directory.readUInt16LE(cursor + 8)
      const method = directory.readUInt16LE(cursor + 10)
      const compressedSize = directory.readUInt32LE(cursor + 20)
      const size = directory.readUInt32LE(cursor + 24)
      const nameLength = directory.readUInt16LE(cursor + 28)
      const entryLength = 46 + nameLength + directory.readUInt16LE(cursor + 30) + directory.readUInt16LE(cursor + 32)
      if (cursor + entryLength > length || flags & 1 || ![0, 8].includes(method)
        || compressedSize === 0xffffffff || size === 0xffffffff) throw new Error('ZIP 加密、压缩方法或条目边界不支持')
      const nameBytes = directory.subarray(cursor + 46, cursor + 46 + nameLength)
      const extra = directory.subarray(cursor + 46 + nameLength, cursor + 46 + nameLength + directory.readUInt16LE(cursor + 30))
      const rawName = archiveName(nameBytes, flags, extra, options.encoding ?? LIBRARY_FILE_ZIP_ENCODING)
      const isDirectory = rawName.endsWith('/')
      const relativePath = safeLibraryRelativePath(isDirectory ? rawName.slice(0, -1) : rawName)
      const unixMode = directory.readUInt32LE(cursor + 38) >>> 16
      if ((unixMode & 0xf000) === 0xa000) throw new Error('ZIP 不允许符号链接')
      if (usedPaths.has(relativePath)) throw new Error(`ZIP 含有重复路径：${relativePath}`)
      usedPaths.add(relativePath)
      totalBytes += size
      if (totalBytes > maxBytes) throw new Error('ZIP 解包后超过资源包容量预算')
      entries.push({ relativePath, nameBytes, size, compressedSize, method, flags, isDirectory,
        checksum: directory.readUInt32LE(cursor + 16), localOffset: directory.readUInt32LE(cursor + 42) })
      cursor += entryLength
    }
    if (cursor !== length) throw new Error('ZIP 目录长度不一致')
    await mkdir(outputDir, { recursive: true })
    const files = []
    const directories = []
    let expandedBytes = 0
    for (const [index, entry] of entries.entries()) {
      if (entry.isDirectory) { directories.push(entry.relativePath); continue }
      const header = await exactRead(handle, 30, entry.localOffset)
      if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(8) !== entry.method
        || header.readUInt16LE(6) & 1) throw new Error('ZIP 本地文件头无效')
      const nameLength = header.readUInt16LE(26)
      const dataOffset = entry.localOffset + 30 + nameLength + header.readUInt16LE(28)
      const localName = await exactRead(handle, nameLength, entry.localOffset + 30)
      if (!localName.equals(entry.nameBytes) || dataOffset + entry.compressedSize > offset) {
        throw new Error('ZIP 本地名称或数据范围不一致')
      }
      const filePath = path.join(outputDir, `${index}.bin`)
      const hash = createHash('sha256')
      let written = 0
      let checksum = 0
      const validate = new Transform({ transform(chunk, _encoding, done) {
        written += chunk.length
        expandedBytes += chunk.length
        if (written > entry.size || expandedBytes > maxBytes) { done(new Error('ZIP 实际解包大小超限')); return }
        checksum = crc32(chunk, checksum)
        hash.update(chunk)
        done(null, chunk)
      } })
      const source = entry.compressedSize
        ? createReadStream(archivePath, { start: dataOffset, end: dataOffset + entry.compressedSize - 1 })
        : new Transform({ transform(_chunk, _encoding, done) { done() } })
      if (!entry.compressedSize) source.end()
      await pipeline(source, ...(entry.method === 8 ? [createInflateRaw()] : []), validate, createWriteStream(filePath, { flags: 'wx', mode: 0o600 }))
      if (written !== entry.size || checksum >>> 0 !== entry.checksum >>> 0) throw new Error(`ZIP 文件校验失败：${entry.relativePath}`)
      files.push({ relativePath: entry.relativePath, sourcePath: filePath, size: written, sha256: hash.digest('hex') })
    }
    return { files, directories, totalBytes }
  } finally { await handle.close() }
}