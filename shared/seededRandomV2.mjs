import { sha256 } from '@noble/hashes/sha2.js'
import { hmac } from '@noble/hashes/hmac.js'

// 固定版本的确定性随机流：新算法另增版本，旧竞争/模拟领域继续使用 seededRandom.mjs。
export const SEEDED_RANDOM_V2 = 'hmac-sha256-v2'
const encoder = new TextEncoder()
const domain = encoder.encode('weighted-seeded-v2:')
const MAX_COUNTER = 0xffffffffffffffffn

export function createSeededBytesV2(seed) {
  if (typeof seed !== 'string') throw new Error('随机种子必须是文本')
  // 保留完整 UTF-16 码元，避免 TextEncoder 把不同孤立代理项都转换为替换字符。
  const encoded = new Uint8Array(seed.length * 2)
  const units = new DataView(encoded.buffer)
  for (let index = 0; index < seed.length; index += 1) units.setUint16(index * 2, seed.charCodeAt(index), true)
  // 先哈希种子，避免 HMAC 短密钥尾部零填充令不同文本产生同一个流。
  const key = sha256(encoded)
  const message = new Uint8Array(domain.length + 8)
  message.set(domain)
  const counterView = new DataView(message.buffer, domain.length)
  let block = new Uint8Array(0), offset = 0, counter = 0n
  return (length) => {
    if (!Number.isSafeInteger(length) || length < 0 || length > 65536) throw new Error('随机字节请求长度无效')
    const output = new Uint8Array(length)
    for (let written = 0; written < length;) {
      if (offset === block.length) {
        if (counter > MAX_COUNTER) throw new Error('随机流已耗尽，请使用新的种子')
        counterView.setBigUint64(0, counter++, false)
        block = hmac(sha256, key, message)
        offset = 0
      }
      const count = Math.min(length - written, block.length - offset)
      output.set(block.subarray(offset, offset + count), written)
      offset += count; written += count
    }
    return output
  }
}

export function createSeededRandomV2(seed) {
  const bytes = createSeededBytesV2(seed)
  const random = () => {
    const view = new DataView(bytes(8).buffer)
    return ((view.getUint32(0) >>> 11) * 0x100000000 + view.getUint32(4)) / 0x20000000000000
  }
  return Object.assign(random, { bytes })
}