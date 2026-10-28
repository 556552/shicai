/// <reference types="node" />
import { Worker } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'
import { hasMathSignal, normalizeMathDelimiters, unwrapHardWrappedMarkdown } from './markdownUtils'
import * as baseline from './__fixtures__/markdownNormalizationBaseline'

function countCharacterReads(source: string) {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- mock 通过 call 显式绑定原始字符串。
  const charCodeAt = String.prototype.charCodeAt
  let reads = 0
  const spy = vi.spyOn(String.prototype, 'charCodeAt').mockImplementation(function (this: string, index: number) {
    reads += 1
    return charCodeAt.call(this, index)
  })
  try { normalizeMathDelimiters(source) } finally { spy.mockRestore() }
  return reads
}

describe('Markdown normalization avoids repeated document scans', () => {
  it('finishes a missing dollar closer even after a long escape run', async () => {
    // 隔离线程让旧版的指数回溯能够被终止，避免回归时挂死整个测试进程。
    const bundle = buildSync({ entryPoints: [fileURLToPath(new URL('./markdownUtils.ts', import.meta.url))],
      bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent' }).outputFiles[0].text
    const url = `data:text/javascript;base64,${Buffer.from(bundle).toString('base64')}`
    const worker = new Worker(`import(${JSON.stringify(url)}).then(({ hasMathSignal }) => {
      require('node:worker_threads').parentPort.postMessage(hasMathSignal('$' + String.fromCharCode(92).repeat(80) + 'x'))
    })`, { eval: true })
    try {
      const result = await new Promise<boolean>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Math signal scan exceeded its bounded regression budget')), 1000)
        worker.once('message', (message: boolean) => { clearTimeout(timer); resolve(message) })
        worker.once('error', (error: Error) => { clearTimeout(timer); reject(error) })
      })
      expect(result).toBe(false)
    } finally { await worker.terminate() }
  })

  it('does not reread every suffix of plain ASCII, Chinese or digit runs', () => {
    for (const source of ['a'.repeat(512), '文'.repeat(512), '1'.repeat(512), '文1'.repeat(256), `${'文'.repeat(512)} \\frac{1}{2}`]) {
      expect(countCharacterReads(source), source.slice(0, 12)).toBeLessThan(source.length * 40)
    }
  })

  it('does not search every remaining line again for an absent environment closer', () => {
    const source = '\\begin{align}\nx\n'.repeat(200)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- mock 通过 call 显式绑定原始字符串。
    const includes = String.prototype.includes
    let closerChecks = 0
    const spy = vi.spyOn(String.prototype, 'includes').mockImplementation(function (this: string, search: string, position?: number) {
      if (search === '\\end{align}') closerChecks += 1
      return includes.call(this, search, position)
    })
    try { expect(normalizeMathDelimiters(source)).toBe(source) } finally { spy.mockRestore() }
    expect(closerChecks).toBeLessThan(1000)
  })

  it('measures hard-wrapped text without revisiting the accumulated paragraph', () => {
    const source = `${'A'.repeat(72)}\n`.repeat(100)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- mock 通过 call 显式绑定原始字符串。
    const match = String.prototype.match
    let inspectedChars = 0
    const spy = vi.spyOn(String.prototype, 'match').mockImplementation(function (this: string, pattern: Parameters<typeof match>[0]) {
      inspectedChars += this.length
      return match.call(this, pattern)
    })
    let result: string
    try { result = unwrapHardWrappedMarkdown(source) } finally { spy.mockRestore() }
    expect(result).toBe(baseline.unwrapHardWrappedMarkdown(source))
    expect(inspectedChars).toBeLessThan(source.length * 3)
  })

  it('preserves signal recognition across exhaustive short escape and dollar combinations', () => {
    const alphabet = ['a', ' ', '\\', '$', '\n', '\r']
    for (let length = 0; length <= 5; length += 1) {
      for (let value = 0; value < alphabet.length ** length; value += 1) {
        let remaining = value
        let source = ''
        for (let offset = 0; offset < length; offset += 1) {
          source += alphabet[remaining % alphabet.length]
          remaining = Math.floor(remaining / alphabet.length)
        }
        expect(hasMathSignal(source), JSON.stringify(source)).toBe(baseline.hasMathSignal(source))
      }
    }
  })

  it('preserves equations, literal runs, environment boundaries and hard-wrap whitespace', () => {
    const fixtures = [
      `第${'一'.repeat(30)}\n章\n后续正文。`,
      `${'一'.repeat(30)}\n二、标题\n后续正文。`,
      `（${'一'.repeat(30)}\n二）标题\n后续正文。`,
      `第${'一'.repeat(30)}\n${'二'.repeat(30)}\n章\n后续正文。`,
      '文1'.repeat(100) + '%', '文1'.repeat(100) + '=1+2',
      '文1'.repeat(100) + '=\\frac{1}{2}',
      'foobarfrac{1}{2}', 'prefixboxed{x}', '中文123%', '123abc', '中文123=\\frac{1}{2}',
      '123中文=2', '\\frac12中文=\\alpha', '文x_1文x_2文', '1.2.3%',
      '\\begin{align}\nx\n\\begin{matrix}\ny\n\\end{matrix}',
      '\\begin{align}\nx\n```\n\\end{align}\n```',
      '\\begin{align}\nx\n$$\n\\end{align}\n$$',
      `${'word '.repeat(15)}\nnext line\n${'word '.repeat(15)}\nUppercase`,
      `${'文'.repeat(28)}  \n${'文'.repeat(30)}`,
      `${'文'.repeat(28)}\t\n  ${'字'.repeat(30)}  `,
      `${'A'.repeat(72)}\n${'A'.repeat(72)}\n\n# heading\n${'A'.repeat(72)}\nnext`,
      '```text\n' + 'a'.repeat(200) + '\nnext\n```',
      '$$\n' + 'a'.repeat(200) + '\nnext\n$$',
    ]
    for (const source of fixtures) {
      expect(normalizeMathDelimiters(source), source).toBe(baseline.normalizeMathDelimiters(source))
      expect(unwrapHardWrappedMarkdown(source), source).toBe(baseline.unwrapHardWrappedMarkdown(source))
    }
  })

  it('matches both original normalizers on reproducible mixed documents', () => {
    const fragments = ['word', '中文', '123', 'x_1', 'dx', 'a^2', '\\frac{1}{2}',
      '\\begin{align}', '\\end{align}', '\\begin{matrix}', '\\end{matrix}', '  ', '\t',
      '\n', '\n\n', '# head', '1. item', '- item', '```text', '```', '$$', '(', ')', '{', '}',
      'a'.repeat(72), 'A'.repeat(72), '文'.repeat(32), '.', '。', '100%']
    let seed = 20261028
    const pick = (length: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % length }
    for (let sample = 0; sample < 300; sample += 1) {
      const source = Array.from({ length: 1 + pick(40) }, () => fragments[pick(fragments.length)]).join('')
      expect(normalizeMathDelimiters(source), source).toBe(baseline.normalizeMathDelimiters(source))
      expect(unwrapHardWrappedMarkdown(source), source).toBe(baseline.unwrapHardWrappedMarkdown(source))
    }
  })
})