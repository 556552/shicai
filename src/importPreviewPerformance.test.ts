import { describe, expect, it, vi } from 'vitest'
import { buildImportPreviewRows } from './importPreview'
import { parseImportLine as referenceLine } from './__fixtures__/importPreviewLineBaseline'

function assertSameLine(line: string) {
  const expected = referenceLine(line)
  const rows = buildImportPreviewRows([line], [])
  if (!expected.value) {
    expect(rows, line).toEqual([])
    return
  }
  expect(rows.map(({ value, enabled, weight }) => ({ value, enabled, weight })), line).toEqual([expected])
}

describe('导入预览标签扫描复杂度', () => {
  it('标签扫描次数随标签数线性增长，不为每个标签重新扫描正文', () => {
    const tagCount = 100
    const line = `正文 ${Array.from({ length: tagCount }, (_, index) => `#tag${index}`).join(' ')}\t#external #TAG1\tweight=2.5\tenabled=false`
    const tagPattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 计数代理在下方通过 call 显式保留正则接收器。
    const originalExec = RegExp.prototype.exec
    let tagScans = 0
    const spy = vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function (this: RegExp, text: string) {
      if (this.source === tagPattern.source) tagScans += 1
      return originalExec.call(this, text)
    })
    try {
      buildImportPreviewRows([line], [])
    } finally {
      spy.mockRestore()
    }
    // 同时计入分列识别、正文扫描和身份归一，不依赖机器速度设置计时阈值。
    expect(tagScans).toBeLessThanOrEqual(8 * (tagCount + 1))
  })

  it('保留正文大小写、标签列顺序、跨列去重以及最后一项元数据', () => {
    expect(buildImportPreviewRows([
      '正文 #B\t#z #a #b\t继续 #D\t#c #a\tweight=2\tweight=3.5\tenabled=false\t启用=是',
    ], [{ id: 7, value: '正文\t继续', enabled: false, weight: 1, revision: 4 }])[0]).toMatchObject({
      value: '正文 #B\t继续 #D #a #z #c',
      status: 'existing',
      existingId: 7,
      enabled: true,
      weight: 3.5,
    })
  })

  it('与原行解析逐项比对 Unicode 边界、空列、纯标签与无效元数据', () => {
    const cases = [
      '', '\t \t', '#Only', '#B #a\t#b #C', '正文\t#标签\t#中文 #标签',
      '正文 #A\t#a #B\tweight=0\tenabled=false', '文本\tweight=9999999999\t启用=否',
      'weight=no\tenabled=unknown\t#tag', '正文 #a #ab #a_b #a-b\t#AB #a_b',
      '正文 ##tag\t##tag', '正文,#a；#b，#c;#d\t#A #E',
      `正文 #${'a'.repeat(33)}\t#${'a'.repeat(32)}`, '正文 #é #😀\t#中文',
    ]
    for (const whitespace of [' ', '\u00a0', '\u2003', '\ufeff', '\v', '\f', '\r', '\n']) {
      cases.push(`正文${whitespace}#A\t#a #B${whitespace}#C`)
    }
    for (const line of cases) assertSameLine(line)
  })

  it('固定种子混合标签与元数据保持原有输出', () => {
    const parts = ['正文', '#新', '#旧', '#NEW', '#new', ' #甲', '，#甲', ';#甲',
      '##甲', '#a-b', '#a_b', '#', '', ' ', '\u00a0', 'weight=0', 'weight=1.5',
      'weight=bad', 'enabled=true', 'enabled=false', '启用=否', '文本 #尾']
    let seed = 20261028
    const pick = (length: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % length
    }
    for (let sample = 0; sample < 1000; sample += 1) {
      const line = Array.from({ length: 1 + pick(12) }, () => parts[pick(parts.length)])
        .join([' ', '\t', '\t\t'][pick(3)])
      assertSameLine(line)
    }
  })
})