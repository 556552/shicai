/// <reference types="node" />
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { protectMarkdownCode } from './clipboardTextNormalize'
import { protectMarkdownCode as referenceProtect } from './__fixtures__/clipboardCodeBaseline'

// 病态正则不能在测试主线程运行，否则超时本身也无法触发；独立线程确保回归可中断。
async function protectWithDeadline(source: string) {
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads')
    const protect = ${protectMarkdownCode.toString()}
    const result = protect(workerData)
    parentPort.postMessage({ text: result.text, restored: result.restore(result.text) })
  `, { eval: true, workerData: source })
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise<{ text: string; restored: string }>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('代码保护超时：嵌套容器前缀触发了正则回溯')), 2000)
      worker.once('message', resolve)
      worker.once('error', reject)
    })
  } finally {
    clearTimeout(timeout)
    await worker.terminate()
  }
}

describe('剪贴板代码保护的线性围栏检测', () => {
  it.each(['-   '.repeat(24), '> '.repeat(60)])('没有围栏的长容器前缀也能及时结束：%s', async (prefix) => {
    const source = prefix + 'ordinary text'
    expect(await protectWithDeadline(source)).toEqual({ text: source, restored: source })
  })

  it('深层引用中的围栏正文不会在结束标记检查时回溯', async () => {
    const prefix = '> '.repeat(60)
    const source = `${prefix}\`\`\`\n${prefix}ordinary body\n${prefix}\`\`\``
    const result = await protectWithDeadline(source)
    expect(result.restored).toBe(source)
    expect(result.text).not.toContain('ordinary body')
  })

  it('保留引用、列表、行尾及不完整围栏的原始行为', () => {
    const prefixes = ['', ' ', '\t', '> ', '>>', '-   ', '> - ', '001)   ', '1. > - ', '>\t> ', '>    > ', '>     > ', ' >\t > ', '>    >   > ']
    const fences = ['```', '~~~~', '````js', '```not`a`fence', '~~~text\r', '```text\u2028', '```text\n']
    for (const prefix of prefixes) for (const fence of fences) {
      const source = `${prefix}${fence}\n*    literal\n\n\n\u200bcode\n${prefix}\`\`\`\n正文`
      const actual = protectMarkdownCode(source)
      const expected = referenceProtect(source)
      expect(actual.text).toBe(expected.text)
      expect(actual.restore(actual.text)).toBe(expected.restore(expected.text))
    }
  })

  it('与原实现对比混合容器、转义和行内代码', () => {
    const fragments = ['text', ' ', '\t', '> ', '-  ', '+ ', '* ', '12. ', '03) ', '`', '``', '```', '~~~', '\\', '\n', '\r', '\u2028', '\u200b', '\uE000clipboard-code-']
    let seed = 20261028
    const pick = (length: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % length }
    for (let sample = 0; sample < 1000; sample += 1) {
      const source = Array.from({ length: 1 + pick(30) }, () => fragments[pick(fragments.length)]).join('')
      const actual = protectMarkdownCode(source)
      const expected = referenceProtect(source)
      expect(actual.text, source).toBe(expected.text)
      expect(actual.restore(actual.text), source).toBe(expected.restore(expected.text))
    }
  })
})