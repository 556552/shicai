// 此版本参与历史重演：整数权重、字节顺序及拒绝规则需冻结，改进请新增版本。
const MAX_RANDOM_ATTEMPTS = 128

/** 将 Number 的实际二进制值精确换成共同整数单位，不丢弃微小正权重。 */
export function createExactWeightedPool(weights) {
  if (!Array.isArray(weights)) throw new Error('候选权重必须为数组')
  const length = weights.length
  const view = new DataView(new ArrayBuffer(8))
  const parts = Array.from(weights, (weight) => {
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) throw new Error('候选权重必须为有限非负数')
    if (weight === 0) return { coefficient: 0n, exponent: 0 }
    view.setFloat64(0, weight, false)
    const bits = view.getBigUint64(0, false)
    const encodedExponent = Number((bits >> 52n) & 0x7ffn)
    const coefficient = (bits & 0xfffffffffffffn) | (encodedExponent ? 0x10000000000000n : 0n)
    const exponent = encodedExponent ? encodedExponent - 1075 : -1074
    // 去掉公因子 2，常见整数权重不必生成上千位随机整数。
    const shift = (coefficient & -coefficient).toString(2).length - 1
    return { coefficient: coefficient >> BigInt(shift), exponent: exponent + shift }
  })
  const unitExponent = parts.reduce((minimum, part) => part.coefficient ? Math.min(minimum, part.exponent) : minimum, Infinity)
  const size = Math.max(1, 2 ** Math.ceil(Math.log2(length)))
  const tree = Array(size * 2).fill(0n)
  parts.forEach((part, index) => {
    if (part.coefficient) tree[size + index] = part.coefficient << BigInt(part.exponent - unitExponent)
  })
  for (let index = size - 1; index; index -= 1) tree[index] = tree[index * 2] + tree[index * 2 + 1]
  return {
    total: () => tree[1],
    remove(position) {
      if (!Number.isInteger(position) || position < 0 || position >= length) throw new Error('加权候选位置无效')
      let index = size + position
      tree[index] = 0n
      while ((index = Math.floor(index / 2))) tree[index] = tree[index * 2] + tree[index * 2 + 1]
    },
    pick(nextBytes) {
      if (tree[1] === 0n) throw new Error('候选有效权重不足，本轮未执行')
      let target = randomBigIntBelow(tree[1], nextBytes), index = 1
      while (index < size) {
        const left = index * 2
        if (target < tree[left]) index = left
        else { target -= tree[left]; index = left + 1 }
      }
      return index - size
    },
  }
}

/** 高位掩码后拒绝越界值，不使用取模；异常或停滞的随机源必须明确失败。 */
export function randomBigIntBelow(limit, nextBytes) {
  if (typeof limit !== 'bigint' || limit < 1n) throw new Error('随机整数上限必须为正整数')
  if (typeof nextBytes !== 'function') throw new Error('随机字节源无效')
  if (limit === 1n) return 0n
  const bitLength = (limit - 1n).toString(2).length
  const byteLength = Math.ceil(bitLength / 8)
  const highMask = (1 << ((bitLength - 1) % 8 + 1)) - 1
  for (let attempt = 0; attempt < MAX_RANDOM_ATTEMPTS; attempt += 1) {
    const bytes = nextBytes(byteLength)
    if (!(bytes instanceof Uint8Array) || bytes.length !== byteLength) throw new Error('随机字节源必须返回指定长度的 Uint8Array')
    let value = BigInt(bytes[0] & highMask)
    for (let index = 1; index < byteLength; index += 1) value = (value << 8n) | BigInt(bytes[index])
    if (value < limit) return value
  }
  throw new Error('随机源连续超出有效范围，已停止抽取')
}