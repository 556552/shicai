// 与 Node Buffer 的 ASCII 解码保持一致，供浏览器 Uint8Array 和服务端共用。
function asciiHeader(bytes, start, end) {
  return String.fromCharCode(...bytes.subarray(start, end).map((byte) => byte & 0x7f))
}

/** 只检查现有四种图片格式的签名，最多读取前 12 字节。 */
export function sniffImageMimeType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    buffer.length >= 12 &&
    asciiHeader(buffer, 0, 4) === 'RIFF' &&
    asciiHeader(buffer, 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }
  if (
    buffer.length >= 6 &&
    (asciiHeader(buffer, 0, 6) === 'GIF87a' ||
      asciiHeader(buffer, 0, 6) === 'GIF89a')
  ) {
    return 'image/gif'
  }
  return null
}