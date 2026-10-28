import { describe, expect, it } from 'vitest'
import {
  buildMaterialSeries,
  DEFAULT_MATERIAL_SERIES_OPTIONS,
  MATERIAL_SERIES_LIST_PRESETS,
  prepareMaterialSeries,
  type MaterialSeriesOptions,
} from './materialSeries'

const options = (patch: Partial<MaterialSeriesOptions> = {}): MaterialSeriesOptions => ({ ...DEFAULT_MATERIAL_SERIES_OPTIONS, ...patch })
const values = (patch: Partial<MaterialSeriesOptions>) => buildMaterialSeries(options(patch)).values

describe('exact material series plans', () => {
  it('counts inclusive boundaries and retains an unaligned actual final value', () => {
    expect(buildMaterialSeries(options({ start: '1', end: '10', step: '4' }))).toMatchObject({
      values: ['1', '5', '9'], totalCount: '3', batchCount: 3, lastValue: '9', nextOffset: '3', hasMore: false,
      textLength: 5, byteLength: 5,
    })
    expect(values({ start: '10', end: '-2', step: '5', direction: 'desc' })).toEqual(['10', '5', '0'])
    expect(values({ start: '0', end: '0' })).toEqual(['0'])
    expect(values({ mode: 'count', start: '-2', count: '5' })).toEqual(['-2', '-1', '0', '1', '2'])
  })

  it('never loses values above Number safe integer precision, including reverse batches', () => {
    const start = '900719925474099312345678901234567890'
    expect(values({ start, end: (BigInt(start) + 2n).toString() })).toEqual([start, '900719925474099312345678901234567891', '900719925474099312345678901234567892'])
    expect(values({ mode: 'count', start, count: '3', step: '2', direction: 'desc' })).toEqual([start, '900719925474099312345678901234567888', '900719925474099312345678901234567886'])
  })

  it('prepares a huge finite range with only eight first/last samples and direct offsets', () => {
    const end = '9'.repeat(1000)
    const plan = prepareMaterialSeries(options({ end }))
    expect(plan.totalCount).toBe(end)
    expect(plan.lastValue).toBe(end)
    expect(plan.preview).toEqual(['1', '2', '3', '4', '5', (BigInt(end) - 2n).toString(), (BigInt(end) - 1n).toString(), end])
    expect(plan.valueAt('9007199254740993')).toBe('9007199254740994')
    expect(plan.getBatch({ offset: (BigInt(end) - 2n).toString(), maxItems: 5000 })).toMatchObject({
      values: [(BigInt(end) - 1n).toString(), end], nextOffset: end, batchCount: 2, hasMore: false,
    })
  })

  it('bounds each batch, resumes without missing values, and handles completion explicitly', () => {
    const plan = prepareMaterialSeries(options({ end: '10003' }))
    const first = plan.getBatch()
    const second = plan.getBatch({ offset: first.nextOffset })
    const third = plan.getBatch({ offset: second.nextOffset })
    expect([first.batchCount, second.batchCount, third.batchCount]).toEqual([5000, 5000, 3])
    expect([first.values[0], first.values.at(-1), second.values[0], second.values.at(-1), third.values]).toEqual(['1', '5000', '5001', '10000', ['10001', '10002', '10003']])
    expect(third).toMatchObject({ nextOffset: '10003', hasMore: false })
    expect(first).toMatchObject({ lastValue: '10003', batchLastValue: '5000', preview: ['1', '2', '3', '4', '5', '4998', '4999', '5000'] })
    expect(second.preview).toEqual(['5001', '5002', '5003', '5004', '5005', '9998', '9999', '10000'])
    expect(third.preview).toEqual(third.values)
    expect(plan.getBatch({ offset: third.nextOffset })).toMatchObject({ values: [], batchCount: 0, hasMore: false, preview: [], batchLastValue: null })
    expect(() => plan.valueAt('10003')).toThrow('超出范围')
    expect(() => plan.getBatch({ offset: '10004' })).toThrow('超出范围')
  })

  it('lets a computed offset span an extra digit across negative and positive endpoints', () => {
    const plan = prepareMaterialSeries(options({ start: '-99', end: '99' }), { maxValueDigits: 2 })
    expect(plan.totalCount).toBe('199')
    expect(plan.valueAt('150')).toBe('51')
    expect(plan.getBatch({ offset: '197', maxItems: 10 })).toMatchObject({ values: ['98', '99'], nextOffset: '199', hasMore: false })
  })

  it('matches an independent bounded stepping reference in both directions', () => {
    for (const direction of ['asc', 'desc'] as const) for (let step = 1; step <= 7; step += 1) for (let start = -9; start < 10; start += 3) {
      const end = direction === 'asc' ? 12 : -12
      const expected: string[] = []
      for (let current = start; direction === 'asc' ? current <= end : current >= end; current += direction === 'asc' ? step : -step) expected.push(String(current))
      const plan = prepareMaterialSeries(options({ start: String(start), end: String(end), step: String(step), direction }))
      const actual: string[] = []
      let offset = '0'
      do { const batch = plan.getBatch({ offset, maxItems: 3 }); actual.push(...batch.values); offset = batch.nextOffset } while (offset !== plan.totalCount)
      expect(actual).toEqual(expected)
      expect(plan.lastValue).toBe(expected.at(-1))
    }
  })
})

describe('material series formatting', () => {
  it('pads absolute digits with the sign outside the padding and keeps literal decoration', () => {
    expect(values({ start: '-2', end: '2', padWidth: '3', prefix: '第 ', suffix: ' 号' })).toEqual(['第 -002 号', '第 -001 号', '第 000 号', '第 001 号', '第 002 号'])
    expect(values({ start: '98', end: '101', padWidth: '2' })).toEqual(['98', '99', '100', '101'])
  })

  it('handles single letters, z-to-aa numbering and case in forward and reverse directions', () => {
    expect(values({ type: 'letters', start: 'x', end: 'z' })).toEqual(['x', 'y', 'z'])
    expect(values({ type: 'letters', letterMode: 'continuous', start: 'Y', end: 'AC', case: 'upper' })).toEqual(['Y', 'Z', 'AA', 'AB', 'AC'])
    expect(values({ type: 'letters', letterMode: 'continuous', start: 'ba', end: 'ay', direction: 'desc' })).toEqual(['ba', 'az', 'ay'])
    expect(() => prepareMaterialSeries(options({ type: 'letters', mode: 'count', start: 'z', count: '2' }))).toThrow('26')
    expect(() => prepareMaterialSeries(options({ type: 'letters', start: '0', end: '3' }))).toThrow('大于 0')
    expect(() => prepareMaterialSeries(options({ type: 'letters', start: 'aa', end: 'ac' }))).toThrow('单字母')
  })

  it('uses canonical subtractive Roman forms with explicit finite boundaries', () => {
    expect(values({ type: 'roman', start: '1', end: '10', case: 'upper' })).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'])
    expect(values({ type: 'roman', mode: 'count', start: '3999', count: '1', case: 'upper' })).toEqual(['MMMCMXCIX'])
    expect(values({ type: 'roman', start: '49', end: '44', step: '5', direction: 'desc' })).toEqual(['xlix', 'xliv'])
    expect(values({ type: 'roman', start: '1', end: '12', romanStyle: 'unicode', case: 'upper' })).toEqual(['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ', 'Ⅺ', 'Ⅻ'])
    expect(values({ type: 'roman', start: '4', end: '4', romanStyle: 'unicode', case: 'upper' })).toEqual(['Ⅳ'])
    expect(values({ type: 'roman', start: '9', end: '9', romanStyle: 'unicode' })).toEqual(['ⅸ'])
    expect(values({ type: 'roman', start: '44', end: '44', romanStyle: 'unicode', case: 'upper' })).toEqual(['ⅩⅬⅣ'])
    for (const patch of [{ start: '0' }, { end: '4000' }, { mode: 'count' as const, start: '3999', count: '2' }]) expect(() => prepareMaterialSeries(options({ type: 'roman', ...patch }))).toThrow('1–3999')
  })

  it('formats Chinese numbers across zero gaps and four-digit units without currency claims', () => {
    const fixtures: Array<[string, string, string]> = [
      ['0', '零', '零'], ['10', '十', '壹拾'], ['11', '十一', '壹拾壹'], ['20', '二十', '贰拾'],
      ['101', '一百零一', '壹佰零壹'], ['1001', '一千零一', '壹仟零壹'], ['1010', '一千零一十', '壹仟零壹拾'],
      ['10000', '一万', '壹万'], ['10010', '一万零一十', '壹万零壹拾'], ['100010001', '一亿零一万零一', '壹亿零壹万零壹'],
      ['100000001', '一亿零一', '壹亿零壹'], ['1000000000000', '一兆', '壹兆'], ['-12', '负十二', '负壹拾贰'],
    ]
    for (const [start, ordinary, financial] of fixtures) {
      expect(values({ type: 'chinese', start, end: start })).toEqual([ordinary])
      expect(values({ type: 'chinese', start, end: start, chineseStyle: 'financial' })).toEqual([financial])
    }
    expect(values({ type: 'chinese', mode: 'count', start: '9999999999999999', count: '1' })[0]).toBe('九千九百九十九兆九千九百九十九亿九千九百九十九万九千九百九十九')
    expect(() => prepareMaterialSeries(options({ type: 'chinese', end: '10000000000000000' }))).toThrow('9999999999999999')
  })

  it('uses decimal inputs for binary, octal and hex output without precision loss', () => {
    expect(values({ type: 'radix', start: '7', end: '10', radix: 2, padWidth: '4' })).toEqual(['0111', '1000', '1001', '1010'])
    expect(values({ type: 'radix', start: '7', end: '10', radix: 8 })).toEqual(['7', '10', '11', '12'])
    expect(values({ type: 'radix', start: '-16', end: '-14', radix: 16, case: 'upper', padWidth: '3' })).toEqual(['-010', '-00F', '-00E'])
    expect(values({ type: 'radix', mode: 'count', start: '18446744073709551616', count: '1', radix: 16 })).toEqual(['10000000000000000'])
  })

  it('accepts radix letter endpoints and signed explicit prefixes while retaining decimal digit inputs', () => {
    expect(values({ type: 'radix', start: 'FA', end: 'FF', radix: 16, case: 'upper' })).toEqual(['FA', 'FB', 'FC', 'FD', 'FE', 'FF'])
    expect(values({ type: 'radix', start: '100', end: '100', radix: 16 })).toEqual(['64'])
    expect(values({ type: 'radix', start: '-0x10', end: '-0xE', radix: 16 })).toEqual(['-10', '-f', '-e'])
    expect(values({ type: 'radix', start: '+0b111', end: '0o11', radix: 16 })).toEqual(['7', '8', '9'])
    expect(values({ type: 'radix', start: '0xF', end: '0xF', radix: 8 })).toEqual(['17'])
    expect(values({ type: 'radix', start: '0x20000000000001', end: '0x20000000000003', radix: 16 })).toEqual(['20000000000001', '20000000000002', '20000000000003'])
    expect(values({ type: 'radix', mode: 'count', start: 'FFFFFFFFFFFFFFFF', count: '1', radix: 16 })).toEqual(['ffffffffffffffff'])
  })

  it('rejects malformed or out-of-base radix input instead of partially parsing it', () => {
    for (const start of ['FF', '0o8', '0b102', '0xG', '0x', '0b', '0x1_0', '0x1.2', '--0xF', '0x-F']) {
      expect(() => prepareMaterialSeries(options({ type: 'radix', start, mode: 'count', count: '1', radix: 8 }))).toThrow('起止值')
    }
    expect(() => prepareMaterialSeries(options({ type: 'radix', start: '0xFF', end: '0xFF' }), { maxValueDigits: 2 })).toThrow('整数限制')
  })

  it('treats custom lists as finite literal rows and preserves repeated values for the save policy', () => {
    expect(values({ type: 'list', listValues: '甲\r\n乙\r丙\n丁', start: '1', end: '4', step: '2' })).toEqual(['甲', '丙'])
    expect(values({ type: 'list', listValues: ' 甲\n甲\n 乙 \n', start: '3', end: '1', direction: 'desc' })).toEqual(['乙', '甲', '甲'])
    expect(() => prepareMaterialSeries(options({ type: 'list', listValues: '甲\n乙', mode: 'count', start: '1', count: '3' }))).toThrow('不会循环')
    expect(() => prepareMaterialSeries(options({ type: 'list', listValues: '甲\n\n乙', end: '2' }))).toThrow('空行')
    expect(() => prepareMaterialSeries(options({ type: 'list', listValues: '', end: '1' }))).toThrow('空行')
    for (const preset of MATERIAL_SERIES_LIST_PRESETS) {
      const entries = preset.values.split('\n')
      expect(values({ type: 'list', listValues: preset.values, end: String(entries.length) })).toEqual(entries)
    }
  })
})

describe('calendar date material series', () => {
  it('steps UTC calendar days and weeks across leap days in both directions', () => {
    expect(values({ type: 'date', start: '2024-02-28', end: '2024-03-01' })).toEqual(['2024-02-28', '2024-02-29', '2024-03-01'])
    expect(values({ type: 'date', start: '2024-03-01', end: '2024-02-28', direction: 'desc' })).toEqual(['2024-03-01', '2024-02-29', '2024-02-28'])
    expect(values({ type: 'date', start: '2024-03-03', end: '2024-03-25', dateUnit: 'week' })).toEqual(['2024-03-03', '2024-03-10', '2024-03-17', '2024-03-24'])
  })

  it('anchors monthly and yearly series to the initial day instead of chaining clipped dates', () => {
    expect(values({ type: 'date', mode: 'count', start: '2023-01-31', count: '4', dateUnit: 'month' })).toEqual(['2023-01-31', '2023-02-28', '2023-03-31', '2023-04-30'])
    expect(values({ type: 'date', mode: 'count', start: '2024-03-31', count: '3', dateUnit: 'month', direction: 'desc' })).toEqual(['2024-03-31', '2024-02-29', '2024-01-31'])
    expect(values({ type: 'date', mode: 'count', start: '2024-02-29', count: '5', dateUnit: 'year' })).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'])
    expect(values({ type: 'date', start: '2023-01-31', end: '2023-03-30', dateUnit: 'month' })).toEqual(['2023-01-31', '2023-02-28'])
    expect(values({ type: 'date', start: '2023-03-30', end: '2023-01-31', dateUnit: 'month', direction: 'desc' })).toEqual(['2023-03-30', '2023-02-28'])
  })

  it('counts the full supported date domain without creating all its rows', () => {
    const plan = prepareMaterialSeries(options({ type: 'date', start: '0001-01-01', end: '9999-12-31' }))
    expect(plan.totalCount).toBe('3652059')
    expect(plan.preview).toHaveLength(8)
    expect(plan.getBatch({ offset: '3652057', maxItems: 5 }).values).toEqual(['9999-12-30', '9999-12-31'])
    expect(values({ type: 'date', start: '0001-01-31', end: '0001-03-31', dateUnit: 'month' })).toEqual(['0001-01-31', '0001-02-28', '0001-03-31'])
    for (const start of ['0000-01-01', '2023-02-29', '2024-13-01', '2024-04-31', '2024-1-01', '2024-03-01T00:00:00Z']) expect(() => prepareMaterialSeries(options({ type: 'date', start, end: '2024-04-01' }))).toThrow('日期')
    expect(() => prepareMaterialSeries(options({ type: 'date', mode: 'count', start: '9999-12-31', count: '2' }))).toThrow('0001–9999')
    expect(() => prepareMaterialSeries(options({ type: 'date', mode: 'count', start: '0001-01-01', count: '2', dateUnit: 'year', direction: 'desc' }))).toThrow('0001–9999')
  })
})

describe('series validation and bounded text batches', () => {
  it('counts exact joined UTF-16 and UTF-8 capacities and shrinks without losing the next row', () => {
    const plan = prepareMaterialSeries(options({ end: '4', prefix: '😀第', suffix: '号' }))
    const first = plan.getBatch({ maxBytes: 22 })
    expect(first).toMatchObject({ values: ['😀第1号'], nextOffset: '1', hasMore: true, textLength: 5, byteLength: 11 })
    const second = plan.getBatch({ offset: first.nextOffset, maxTextLength: 11, maxBytes: 23 })
    expect(second).toMatchObject({ values: ['😀第2号', '😀第3号'], nextOffset: '3', textLength: 11, byteLength: 23 })
    expect(first.preview).toEqual(first.values)
    expect(second.preview).toEqual(second.values)
    expect(plan.getBatch({ offset: second.nextOffset }).values).toEqual(['😀第4号'])
    expect(() => plan.getBatch({ maxBytes: 10 })).toThrow('单条素材')
    expect(() => prepareMaterialSeries(options({ prefix: '甲甲', end: '1' }), { maxBytes: 6 })).toThrow('单条素材')
  })

  it('rejects invalid numeric syntax, direction, unbounded requests, controls and unsupported formatting', () => {
    for (const start of ['1.2', '1e30', 'Infinity', '', '#12', '0xff']) expect(() => prepareMaterialSeries(options({ start }))).toThrow('整数')
    for (const step of ['0', '-1', '1.5']) expect(() => prepareMaterialSeries(options({ step }))).toThrow()
    for (const count of ['0', '-1', '1.5']) expect(() => prepareMaterialSeries(options({ mode: 'count', count }))).toThrow()
    expect(() => prepareMaterialSeries(options({ start: '3', end: '1' }))).toThrow('方向')
    expect(() => prepareMaterialSeries(options({ direction: 'desc' }))).toThrow('方向')
    for (const prefix of ['x\ny', 'x\ry', 'x\u2028y', 'x\u2029y', 'x\0y', 'x\ty']) expect(() => prepareMaterialSeries(options({ prefix }))).toThrow('控制字符')
    expect(() => prepareMaterialSeries(options({ suffix: '\n' }))).toThrow('换行')
    expect(() => prepareMaterialSeries(options({ type: 'roman', padWidth: '3' }))).toThrow('补零只适用于')
    expect(() => prepareMaterialSeries(options({ type: 'radix', radix: 3 as 16 }))).toThrow('不支持')
    expect(() => prepareMaterialSeries(options({ start: ['1'] as unknown as string }))).toThrow('格式不正确')
    expect(() => prepareMaterialSeries(null as unknown as MaterialSeriesOptions)).toThrow('配置')
  })

  it('protects parsing and padding costs with a configurable exact integer digit limit', () => {
    expect(() => prepareMaterialSeries(options({ start: '1'.repeat(1025) }))).toThrow('整数')
    expect(() => prepareMaterialSeries(options({ padWidth: '1025' }))).toThrow('1024')
    const large = '1'.repeat(1025)
    expect(prepareMaterialSeries(options({ start: large, end: large }), { maxValueDigits: 1100 }).lastValue).toBe(large)
    expect(() => prepareMaterialSeries(options({ mode: 'count', start: '99', count: '2' }), { maxValueDigits: 2 })).toThrow('生成值')
    for (const maxItems of [0, -1, 1.5, NaN, Infinity]) expect(() => buildMaterialSeries(options(), { maxItems })).toThrow('正整数')
    expect(() => buildMaterialSeries(options(), { offset: '-1' })).toThrow('不小于')
    expect(() => buildMaterialSeries(options(), { offset: '1.5' })).toThrow('整数')
  })

  it('snapshots options and isolates returned preview arrays from later batches', () => {
    const source = options({ end: '20' })
    const plan = prepareMaterialSeries(source)
    source.prefix = 'changed'
    expect(plan.valueAt('0')).toBe('1')
    const batch = plan.getBatch({ maxItems: 20 })
    batch.preview.splice(0)
    plan.preview.splice(0)
    expect(plan.getBatch({ maxItems: 20 }).preview).toHaveLength(8)
    expect(plan.getBatch({ maxItems: 1 }).preview).toEqual(['1'])
  })
})