import { readFile, stat } from 'node:fs/promises'
import iconv from 'iconv-lite'
import { LIBRARY_FILE_TEXT_ENCODING, LIBRARY_FILE_TEXT_MAX_BYTES } from './library-file-config.mjs'
import { httpError } from '../utils/errors.mjs'

// BOM 是文件本身的编码声明；未声明时先严格识别 UTF-8，再采用部署配置的旧编码。原件从不重写。
export function decodeLibraryText(bytes, fallback = LIBRARY_FILE_TEXT_ENCODING) {
  const buffer = Buffer.from(bytes)
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return iconv.decode(buffer.subarray(2), 'utf-16le')
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return iconv.decode(buffer.subarray(2), 'utf-16be')
  const input = buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? buffer.subarray(3) : buffer
  try { return new TextDecoder('utf-8', { fatal: true }).decode(input) } catch {
    if (!iconv.encodingExists(fallback)) throw httpError('文件文本编码配置无效', 415)
    if (/^utf-?8$/i.test(fallback)) throw httpError('正文不是有效 UTF-8，请配置旧文本编码后重试预览', 415)
    return iconv.decode(input, fallback)
  }
}

export async function readLibraryText(filePath, maxBytes = LIBRARY_FILE_TEXT_MAX_BYTES) {
  const info = await stat(filePath)
  if (!info.isFile() || info.size > maxBytes) throw httpError('正文超过在线阅读预算，请下载原文件', 413)
  return decodeLibraryText(await readFile(filePath))
}