import { MAX_ZIP_DIRECTORY_BYTES, MAX_ZIP_RESTORE_BYTES, MAX_ZIP_RESTORE_ENTRIES } from './config.mjs'

export function checkedZipDirectoryBytes(bytes) {
  if (bytes > MAX_ZIP_DIRECTORY_BYTES) throw new Error('备份 ZIP 目录超过 MAX_ZIP_DIRECTORY_BYTES 字节预算')
  return bytes
}

export function assertZipDirectoryEnd(buffer, offset, end) {
  if (offset === end) return
  // ZIP APPNOTE 4.3.13 允许目录后带数字签名，但长度仍必须精确落在目录边界内。
  if (offset + 6 <= end && buffer.readUInt32LE(offset) === 0x05054b50
    && offset + 6 + buffer.readUInt16LE(offset + 4) === end) return
  throw new Error('备份 ZIP 目录长度不一致')
}

// 内存与文件读取共用目录边界校验；先校验长度，再按外部输入申请目录 Buffer。
export function zipDirectoryMetadata(tail, archiveSize = tail.length) {
  if (archiveSize < 22 || archiveSize > MAX_ZIP_RESTORE_BYTES) throw new Error('备份 ZIP 格式不正确或文件过大')
  let endOffset = -1
  for (let offset = tail.length - 22; offset >= Math.max(0, tail.length - 65_557); offset -= 1) {
    if (tail.readUInt32LE(offset) === 0x06054b50
      && offset + 22 + tail.readUInt16LE(offset + 20) === tail.length) {
      endOffset = offset
      break
    }
  }
  if (endOffset < 0) throw new Error('备份 ZIP 格式不正确')
  const entryCount = tail.readUInt16LE(endOffset + 10)
  if (tail.readUInt16LE(endOffset + 4) !== 0 || tail.readUInt16LE(endOffset + 6) !== 0
    || tail.readUInt16LE(endOffset + 8) !== entryCount) throw new Error('备份 ZIP 不支持分卷或目录计数不一致')
  if (entryCount > MAX_ZIP_RESTORE_ENTRIES) throw new Error('备份 ZIP 文件数量过多')
  const centralLength = tail.readUInt32LE(endOffset + 12)
  const centralOffset = tail.readUInt32LE(endOffset + 16)
  checkedZipDirectoryBytes(centralLength)
  if (centralLength < entryCount * 46 || centralOffset + centralLength !== archiveSize - tail.length + endOffset) {
    throw new Error('备份 ZIP 目录边界不一致')
  }
  return { entryCount, centralLength, centralOffset }
}