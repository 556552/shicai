import { expect, it } from 'vitest'
import { decodeImportText } from './decodeImportText'

it('decodes Chinese UTF-8 and GBK files without replacement characters', () => {
  expect(decodeImportText(new TextEncoder().encode('中文').buffer)).toBe('中文')
  expect(decodeImportText(Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4).buffer)).toBe('中文')
  expect(decodeImportText(Uint8Array.of(0xff, 0xfe, 0x2d, 0x4e).buffer)).toBe('中')
  expect(decodeImportText(Uint8Array.of(0xfe, 0xff, 0x4e, 0x2d).buffer)).toBe('中')
  expect(() => decodeImportText(Uint8Array.of(0xef, 0xbb, 0xbf, 0xd6, 0xd0).buffer)).toThrow('文件编码')
  expect(() => decodeImportText(Uint8Array.of(0x81).buffer)).toThrow('文件编码')
})