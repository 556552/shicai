import { describe, expect, test, vi } from 'vitest'
import { mergeShortBlocks, mergeShortSmartParts, smartInsertSeparators, splitDocumentText, type SmartSeparatorMode } from './documentImport'

type SmartTextPart = Parameters<typeof mergeShortSmartParts>[0][number]
type RawDocumentBlock = Parameters<typeof mergeShortBlocks>[0][number]

// 原实现保留为参照，逐项比较正文、来源标签、边界与置信分数。
function referenceMergeShortSmartParts(parts: SmartTextPart[], minChars: number) {
  if (minChars <= 0 || parts.length < 2) return parts
  const merged: SmartTextPart[] = []
  let pending: SmartTextPart | null = null

  for (const part of parts) {
    if (!pending) {
      pending = part
      continue
    }
    if (pending.text.length < minChars || part.text.length < minChars) {
      pending = {
        ...pending,
        text: `${pending.text}\n\n${part.text}`.trim(),
        score: Math.min(pending.score, part.score),
      }
      continue
    }
    merged.push(pending)
    pending = part
  }
  if (pending) merged.push(pending)
  return merged
}

function referenceMergeShortBlocks(blocks: RawDocumentBlock[], minChars: number) {
  if (minChars <= 0 || blocks.length < 2) return blocks
  const merged: RawDocumentBlock[] = []
  let pending: RawDocumentBlock | null = null

  for (const block of blocks) {
    if (!pending) {
      pending = block
      continue
    }
    if (pending.text.length < minChars || block.text.length < minChars) {
      pending = {
        ...pending,
        text: `${pending.text}\n\n${block.text}`.trim(),
        sourceLabel: mergeSourceLabels(pending.sourceLabel, block.sourceLabel),
      }
      continue
    }
    merged.push(pending)
    pending = block
  }
  if (pending) merged.push(pending)
  return merged
}

function mergeSourceLabels(left: string, right: string) {
  if (left === right) return left
  return `${left} / ${right}`
}

function trimWork<T>(run: () => T) {
  // 保存原生实现，spy 内显式 call 当前字符串，避免递归调用替换后的方法。
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const original = String.prototype.trim
  let calls = 0
  let characters = 0
  const spy = vi.spyOn(String.prototype, 'trim').mockImplementation(function (this: string) {
    calls += 1
    characters += this.length
    return original.call(this)
  })
  try { return { result: run(), counts: () => ({ calls, characters }) } } finally { spy.mockRestore() }
}

const modes: SmartSeparatorMode[] = ['balanced', 'conservative', 'aggressive']

describe('文档分段线性扫描与短块合并', () => {
  test.each(modes)('%s 编号列表只读取常数数量的已有有效行', (smartMode) => {
    const text = Array.from({ length: 1000 }, () => '操作说明\n1. 保存文件').join('\n')
    const measured = trimWork(() => smartInsertSeparators(text, { smartMode, minChars: 0, maxChars: 50000, splitLongBlocks: false }))
    expect(measured.result.blocks).toEqual([text])
    expect(measured.counts().calls).toBeLessThan(50000)
  })

  test.each(['smart', 'blank'] as const)('%s 连续短块不会反复物化累积正文', (mode) => {
    const count = 2000
    const text = Array.from({ length: count }, (_, index) => mode === 'smart' ? `## 第${index}节\n说明` : `短句${index}`).join(mode === 'smart' ? '\n' : '\n\n')
    const measured = trimWork(() => splitDocumentText(text, 'document.txt', { mode, separator: '---', minChars: 20, maxChars: 1600 }))
    expect(measured.result.length).toBeGreaterThan(1)
    expect(measured.counts().characters).toBeLessThan(text.length * 30)
  })

  test('规范化后的短块保留原始拼接、阈值判断与全部元数据', () => {
    let seed = 20261028
    const next = (max: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max }
    const texts = ['字', '短句', '含有 内部空白', '甲\n\n乙', '正文'.repeat(20), '代码\n  缩进', '首行\n\t末行', '两侧\u3000内部', '😀👩‍💻']
    for (let sample = 0; sample < 300; sample += 1) {
      const parts: SmartTextPart[] = Array.from({ length: next(80) }, (_, index) => ({
        text: texts[next(texts.length)], reason: index % 2 ? 'markdown-heading' : 'existing-separator', score: [36, 52, 76, 92, 100][next(5)], lineNumber: index * 3 + 1,
      }))
      const blocks: RawDocumentBlock[] = parts.map((part, index) => ({ title: `标题${index}`, text: part.text, sourceLabel: ['同一文档', `第${index}页`, '其他来源'][next(3)], sourceType: 'pdf-text', pageNumber: index + 1 }))
      const minChars = [0, 1, 2, 10, 20, 40, 100, 10000][next(8)]
      const originalParts = parts.map((part) => ({ ...part }))
      const originalBlocks = blocks.map((block) => ({ ...block }))
      expect(mergeShortSmartParts(parts, minChars)).toEqual(referenceMergeShortSmartParts(parts, minChars))
      expect(mergeShortBlocks(blocks, minChars)).toEqual(referenceMergeShortBlocks(blocks, minChars))
      expect(parts).toEqual(originalParts)
      expect(blocks).toEqual(originalBlocks)
    }
  })

  test('外部文档的首尾空白与空块仍经原有规范化路径处理', () => {
    const source = '  \n # 首节 \n短句  \n\n# 次节\n  正文  \n\n'
    const smart = smartInsertSeparators(source, { minChars: 100, maxChars: 500 })
    expect(smart.blocks).toEqual(['# 首节\n短句\n\n# 次节\n  正文'])
    const ordinary = splitDocumentText('  短句  \n\n  第二句  \n\n', 'notes.txt', { mode: 'blank', separator: '---', minChars: 20, maxChars: 500 })
    expect(ordinary.map((block) => block.text)).toEqual(['短句\n\n第二句'])
  })
})