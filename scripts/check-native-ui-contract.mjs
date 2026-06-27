import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const SRC_ROOT = join(ROOT, 'src')
const FORBIDDEN_CLASS_TOKENS = new Set([
  'text-button',
  'icon-button',
  'toggle',
  'switch',
  'inline-input',
  'empty-state',
])
const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx'])

function listSourceFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    const stat = statSync(path)

    if (stat.isDirectory()) {
      if (entry === 'styles') return []
      return listSourceFiles(path)
    }

    const extension = path.slice(path.lastIndexOf('.'))
    return SCANNED_EXTENSIONS.has(extension) ? [path] : []
  })
}

function isPrimitiveFile(file) {
  return relative(SRC_ROOT, file).split('/')[0] === 'ui'
}

function lineNumberAt(source, index) {
  let line = 1
  for (let offset = 0; offset < index; offset += 1) {
    if (source.charCodeAt(offset) === 10) line += 1
  }
  return line
}

function extractStringLiterals(source) {
  const literals = []
  const pattern = /(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g
  let match

  while ((match = pattern.exec(source))) {
    literals.push({
      index: match.index,
      value: match[2],
    })
  }

  return literals
}

const violations = []
const rawControlViolations = []

for (const file of listSourceFiles(SRC_ROOT)) {
  const source = readFileSync(file, 'utf8')

  for (const literal of extractStringLiterals(source)) {
    const tokens = literal.value.split(/\s+/).filter(Boolean)
    const forbidden = tokens.filter((token) => FORBIDDEN_CLASS_TOKENS.has(token))

    if (forbidden.length) {
      violations.push({
        file: relative(ROOT, file),
        line: lineNumberAt(source, literal.index),
        tokens: forbidden,
      })
    }
  }

  if (!isPrimitiveFile(file)) {
    const rawControlPattern = /<\/?(button|input|select|textarea)\b/g
    let match

    while ((match = rawControlPattern.exec(source))) {
      rawControlViolations.push({
        file: relative(ROOT, file),
        line: lineNumberAt(source, match.index),
        token: match[0],
      })
    }
  }
}

if (violations.length || rawControlViolations.length) {
  console.error('Native UI contract failed.')
}

if (violations.length) {
  console.error('Legacy class tokens are not allowed in business code.')
  for (const violation of violations) {
    console.error(`- ${violation.file}:${violation.line} uses ${violation.tokens.join(', ')}`)
  }
}

if (rawControlViolations.length) {
  console.error('Raw form/control elements are not allowed outside src/ui primitives.')
  for (const violation of rawControlViolations) {
    console.error(`- ${violation.file}:${violation.line} uses ${violation.token}`)
  }
}

if (violations.length || rawControlViolations.length) {
  process.exit(1)
}

console.log('Native UI contract passed.')
