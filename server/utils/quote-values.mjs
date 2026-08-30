export const MAX_QUOTE_VALUE_BYTES = 65_535

export function assertQuoteValueFits(value) {
  if (Buffer.byteLength(value, 'utf8') > MAX_QUOTE_VALUE_BYTES) {
    throw new Error(`单条语录不能超过 ${MAX_QUOTE_VALUE_BYTES} 字节`)
  }
}

export function quoteValueHex(value) {
  return Buffer.from(value, 'utf8').toString('hex').toUpperCase()
}