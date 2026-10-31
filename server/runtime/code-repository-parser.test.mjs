import assert from 'node:assert/strict'
import test from 'node:test'
import {
  diffCodeRepositoryManifests,
  parseCodeRepositoryFiles,
  repositoryFileAccepted,
} from './code-repository-parser.mjs'

test('code repository parser keeps file context and splits top-level classes and functions', () => {
  const parsed = parseCodeRepositoryFiles([{
    path: 'src/example.ts',
    blobHash: 'abc',
    content: `import { value } from './value'

export class Example {
  run() {
    return value
  }
}

export async function loadExample() {
  return new Example()
}

export const label = 'kept as context'
`,
  }], { splitMode: 'symbol' })

  assert.deepEqual(
    parsed.chunks.filter((chunk) => chunk.symbolName).map((chunk) => [chunk.kind, chunk.symbolName]),
    [['class', 'Example'], ['function', 'loadExample']],
  )
  assert.match(parsed.chunks[0].text, /import \{ value \}/)
  assert.match(parsed.chunks.at(-1).text, /label = 'kept as context'/)
  assert.ok(parsed.chunks.every((chunk) => chunk.filePath === 'src/example.ts'))
})

test('code repository parser supports top-level Python symbols without splitting class methods', () => {
  const parsed = parseCodeRepositoryFiles([{
    path: 'service.py',
    content: `from pathlib import Path

class Service:
    def run(self):
        return Path.cwd()

async def load_service():
    return Service()
`,
  }])

  assert.deepEqual(
    parsed.chunks.filter((chunk) => chunk.symbolName).map((chunk) => [chunk.kind, chunk.symbolName]),
    [['class', 'Service'], ['function', 'load_service']],
  )
  assert.equal(parsed.chunks.some((chunk) => chunk.symbolName === 'run'), false)
})

test('code repository parser gives overloaded functions distinct stable identities', () => {
  const parsed = parseCodeRepositoryFiles([{
    path: 'math.cpp',
    content: `int calculate(int value) {
  return value;
}

double calculate(double value) {
  return value;
}
`,
  }])
  const functions = parsed.chunks.filter((chunk) => chunk.symbolName === 'calculate')

  assert.equal(functions.length, 2)
  assert.equal(new Set(functions.map((chunk) => chunk.stableKey)).size, 2)
})

test('repository filters exclude dependency, generated, lock and binary-oriented paths by default', () => {
  assert.equal(repositoryFileAccepted('src/main.ts'), true)
  assert.equal(repositoryFileAccepted('node_modules/pkg/index.js'), false)
  assert.equal(repositoryFileAccepted('dist/app.js'), false)
  assert.equal(repositoryFileAccepted('package-lock.json'), false)
  assert.equal(repositoryFileAccepted('assets/logo.png'), false)
  assert.equal(repositoryFileAccepted('generated/api.ts', { excludeGlobs: ['generated/**'] }), false)
  assert.equal(repositoryFileAccepted('generated/api.ts', { includeGenerated: true }), true)
})

test('repository manifest diff reports file and stable symbol changes', () => {
  const previous = {
    files: [
      { path: 'removed.ts', contentHash: '1' },
      { path: 'changed.ts', contentHash: '1' },
    ],
    chunks: [
      { stableKey: 'removed', contentHash: '1', kind: 'function', symbolName: 'removed', filePath: 'removed.ts' },
      { stableKey: 'changed', contentHash: '1', kind: 'function', symbolName: 'changed', filePath: 'changed.ts' },
    ],
  }
  const current = {
    files: [
      { path: 'added.ts', contentHash: '2' },
      { path: 'changed.ts', contentHash: '2' },
    ],
    chunks: [
      { stableKey: 'added', contentHash: '2', kind: 'class', symbolName: 'Added', filePath: 'added.ts' },
      { stableKey: 'changed', contentHash: '2', kind: 'function', symbolName: 'changed', filePath: 'changed.ts' },
    ],
  }

  assert.deepEqual(diffCodeRepositoryManifests(previous, current).summary, {
    addedFiles: 1,
    removedFiles: 1,
    changedFiles: 1,
    addedSymbols: 1,
    removedSymbols: 1,
    changedSymbols: 1,
  })
})


test('code symbol masking preserves UTF-16 offsets after astral characters', () => {
  const content = '// 😀😀😀\nexport function first() { return "😀" }\nexport function second() { return 2 }'
  const parsed = parseCodeRepositoryFiles([{ path: 'unicode.ts', content }])
  assert.deepEqual(parsed.chunks.filter((chunk) => chunk.symbolName).map((chunk) => chunk.symbolName), ['first', 'second'])
  for (const chunk of parsed.chunks.filter((entry) => entry.symbolName)) {
    assert.equal(chunk.code, content.split('\n')[chunk.startLine - 1])
  }
})

test('code chunks retain real source lines across full lines and long-line slices', () => {
  const content = ['// header', 'a'.repeat(1990), 'b'.repeat(1999) + '😀' + 'c'.repeat(50), 'tail()'].join('\n')
  const parsed = parseCodeRepositoryFiles([{ path: 'long.ts', content }], { splitMode: 'file', maxChunkChars: 2000 })
  const lines = content.split('\n')
  for (const chunk of parsed.chunks) {
    assert.ok(chunk.code.length <= 2000)
    assert.ok(!/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/.test(chunk.code))
    assert.ok(lines.slice(chunk.startLine - 1, chunk.endLine).join('\n').includes(chunk.code), JSON.stringify(chunk))
  }
  assert.equal(parsed.chunks.map((chunk) => chunk.code).join('').replace(/\n/g, ''), content.replace(/\n/g, ''))
})

test('repeated declarations keep distinct chunk identities without changing unique symbols', () => {
  const file = { path: 'repeat.py', content: 'def load():\n    return 1\n\ndef load():\n    return 2\n\ndef other():\n    return 3' }
  const parsed = parseCodeRepositoryFiles([file])
  const loads = parsed.chunks.filter((chunk) => chunk.symbolName === 'load')
  assert.equal(loads.length, 2)
  assert.equal(new Set(parsed.chunks.map((chunk) => chunk.id)).size, parsed.chunks.length)
  assert.equal(new Set(loads.map((chunk) => chunk.stableKey)).size, 2)
  assert.equal(loads[0].stableKey, 'repeat.py:function:def load()::1')
  assert.equal(parsed.chunks.find((chunk) => chunk.symbolName === 'other').stableKey, 'repeat.py:function:def other()::1')
})

test('manifest differences include edits to the first of repeated declarations', () => {
  const before = { path: 'repeat.py', content: 'def load():\n    return 1\n\ndef load():\n    return 2' }
  const after = { ...before, content: before.content.replace('return 1', 'return 10') }
  const difference = diffCodeRepositoryManifests(parseCodeRepositoryFiles([before]), parseCodeRepositoryFiles([after]))
  assert.equal(difference.summary.changedFiles, 1)
  assert.equal(difference.summary.changedSymbols, 1)
  assert.equal(difference.symbols.changed[0].startLine, 1)
})

test('many-symbol parsing preserves source lines with bounded line-index work', () => {
  const content = Array.from({ length: 300 }, (_, index) => `export function item_${index}() {\n  return ${index}\n}\n`).join('\n')
  const original = String.prototype.charCodeAt
  let inspected = 0
  let parsed
  try {
    String.prototype.charCodeAt = function (...args) {
      inspected += 1
      return original.apply(this, args)
    }
    parsed = parseCodeRepositoryFiles([{ path: 'many.ts', content }])
  } finally {
    String.prototype.charCodeAt = original
  }
  assert.equal(parsed.chunks.length, 300)
  for (const [index, chunk] of parsed.chunks.entries()) {
    assert.equal(chunk.startLine, index * 4 + 1)
    assert.equal(chunk.endLine, index * 4 + 3)
  }
  assert.ok(inspected < content.length * 20, `line-index inspections ${inspected} for ${content.length} chars`)
})
