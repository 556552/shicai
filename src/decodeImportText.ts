/** 无 BOM 文件优先按 UTF-8 严格解码，再兼容 Windows 中文文本。 */
export function decodeImportText(content: ArrayBuffer) {
  const bytes = new Uint8Array(content)
  let encodings = ['utf-8', 'gb18030']
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encodings = ['utf-16le']
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encodings = ['utf-16be']
  else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) encodings = ['utf-8']

  for (const encoding of encodings) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes)
    } catch {
      // 仅在没有 BOM 时尝试备选编码。
    }
  }
  throw new Error('无法识别文件编码，请将文件另存为 UTF-8 后重新导入')
}