import { createHash } from 'node:crypto'
import path from 'node:path'

// 解析语义变化须进入快照缓存键，不能继续返回旧的分块身份和源行号。
export const CODE_REPOSITORY_PARSER_VERSION = 'code-parser-v2'

const DEFAULT_MAX_CHUNK_CHARS = 24_000
const DEFAULT_EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.next',
  '.nuxt',
  '.output',
  '.turbo',
  '.venv',
  'build',
  'coverage',
  'deriveddata',
  'dist',
  'node_modules',
  'pods',
  'target',
  'vendor',
])
const DEFAULT_EXCLUDED_FILE_NAMES = new Set([
  'bun.lockb',
  'cargo.lock',
  'composer.lock',
  'package-lock.json',
  'pnpm-lock.yaml',
  'poetry.lock',
  'yarn.lock',
])
const DEFAULT_CODE_EXTENSIONS = new Set([
  '.bash', '.c', '.cc', '.cjs', '.clj', '.cljs', '.cpp', '.cs', '.css', '.dart',
  '.ex', '.exs', '.fs', '.fsx', '.go', '.h', '.hpp', '.hrl', '.html', '.java',
  '.js', '.jsx', '.kt', '.kts', '.lua', '.m', '.md', '.mjs', '.mm', '.php',
  '.pl', '.pm', '.proto', '.py', '.r', '.rb', '.rs', '.scala', '.scss', '.sh',
  '.sql', '.svelte', '.swift', '.ts', '.tsx', '.vue', '.xml', '.yaml', '.yml',
  '.zsh',
])
const SPECIAL_CODE_FILE_NAMES = new Set([
  'dockerfile',
  'gemfile',
  'jenkinsfile',
  'makefile',
  'procfile',
  'rakefile',
])
const LANGUAGE_BY_EXTENSION = {
  '.bash': 'bash',
  '.c': 'c',
  '.cc': 'cpp',
  '.cjs': 'javascript',
  '.clj': 'clojure',
  '.cljs': 'clojure',
  '.cpp': 'cpp',
  '.cs': 'csharp',
  '.css': 'css',
  '.dart': 'dart',
  '.ex': 'elixir',
  '.exs': 'elixir',
  '.fs': 'fsharp',
  '.fsx': 'fsharp',
  '.go': 'go',
  '.h': 'c',
  '.hpp': 'cpp',
  '.hrl': 'erlang',
  '.html': 'html',
  '.java': 'java',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.lua': 'lua',
  '.m': 'objective-c',
  '.md': 'markdown',
  '.mjs': 'javascript',
  '.mm': 'objective-cpp',
  '.php': 'php',
  '.pl': 'perl',
  '.pm': 'perl',
  '.proto': 'protobuf',
  '.py': 'python',
  '.r': 'r',
  '.rb': 'ruby',
  '.rs': 'rust',
  '.scala': 'scala',
  '.scss': 'scss',
  '.sh': 'bash',
  '.sql': 'sql',
  '.svelte': 'svelte',
  '.swift': 'swift',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.vue': 'vue',
  '.xml': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.zsh': 'zsh',
}
const SYMBOL_LABELS = {
  class: '类',
  enum: '枚举',
  function: '函数',
  interface: '接口',
  module: '模块',
  namespace: '命名空间',
  protocol: '协议',
  record: '记录',
  struct: '结构体',
  trait: 'Trait',
}

export function normalizeCodeRepositoryOptions(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    splitMode: source.splitMode === 'file' ? 'file' : 'symbol',
    includeGlobs: normalizePatterns(source.includeGlobs),
    excludeGlobs: normalizePatterns(source.excludeGlobs),
    extensions: normalizeExtensions(source.extensions),
    maxChunkChars: boundedInteger(source.maxChunkChars, DEFAULT_MAX_CHUNK_CHARS, 2_000, 180_000),
    includeGenerated: Boolean(source.includeGenerated),
  }
}

export function repositoryFileAccepted(filePath, options = {}) {
  const normalized = normalizeRepositoryPath(filePath)
  if (!normalized || normalized.startsWith('../') || normalized.includes('/../')) return false
  const settings = normalizeCodeRepositoryOptions(options)
  const segments = normalized.toLowerCase().split('/')
  const fileName = segments.at(-1) ?? ''
  if (!settings.includeGenerated && segments.slice(0, -1).some((segment) => DEFAULT_EXCLUDED_DIRECTORIES.has(segment))) {
    return false
  }
  if (!settings.includeGenerated && (DEFAULT_EXCLUDED_FILE_NAMES.has(fileName) || /\.min\.[cm]?js$/i.test(fileName))) {
    return false
  }
  if (settings.excludeGlobs.some((pattern) => globMatches(normalized, pattern))) return false
  if (settings.includeGlobs.length && !settings.includeGlobs.some((pattern) => globMatches(normalized, pattern))) return false
  const extension = path.posix.extname(fileName).toLowerCase()
  return settings.extensions.length
    ? settings.extensions.includes(extension)
    : DEFAULT_CODE_EXTENSIONS.has(extension) || SPECIAL_CODE_FILE_NAMES.has(fileName)
}

export function parseCodeRepositoryFiles(files, value = {}) {
  const options = normalizeCodeRepositoryOptions(value)
  const sourceFiles = Array.isArray(files) ? files : []
  const chunks = []
  const parsedFiles = []
  const warnings = []
  for (const file of sourceFiles) {
    const filePath = normalizeRepositoryPath(file?.path)
    const content = normalizeCodeText(file?.content)
    if (!filePath || !content || !repositoryFileAccepted(filePath, options)) continue
    if (looksBinary(content)) {
      warnings.push(`${filePath} 看起来是二进制文件，已跳过`)
      continue
    }
    const language = codeLanguage(filePath)
    const fileChunks = splitCodeFile({ filePath, content, language }, options)
    parsedFiles.push({
      path: filePath,
      language,
      size: Buffer.byteLength(content),
      blobHash: `${file?.blobHash ?? ''}`,
      contentHash: sha256(content),
      chunkCount: fileChunks.length,
    })
    chunks.push(...fileChunks)
  }
  return { chunks, files: parsedFiles, warnings }
}

export function diffCodeRepositoryManifests(previous, current) {
  const previousFiles = new Map((previous?.files ?? []).map((file) => [file.path, file]))
  const currentFiles = new Map((current?.files ?? []).map((file) => [file.path, file]))
  const addedFiles = [...currentFiles.keys()].filter((filePath) => !previousFiles.has(filePath))
  const removedFiles = [...previousFiles.keys()].filter((filePath) => !currentFiles.has(filePath))
  const changedFiles = [...currentFiles.entries()]
    .filter(([filePath, file]) => previousFiles.has(filePath) && previousFiles.get(filePath)?.contentHash !== file.contentHash)
    .map(([filePath]) => filePath)
  const previousChunks = new Map((previous?.chunks ?? [])
    .filter((chunk) => chunk.symbolName)
    .map((chunk) => [chunk.stableKey, chunk]))
  const currentChunks = new Map((current?.chunks ?? [])
    .filter((chunk) => chunk.symbolName)
    .map((chunk) => [chunk.stableKey, chunk]))
  const addedSymbols = [...currentChunks.values()]
    .filter((chunk) => !previousChunks.has(chunk.stableKey))
    .map(chunkDiffSummary)
  const removedSymbols = [...previousChunks.values()]
    .filter((chunk) => !currentChunks.has(chunk.stableKey))
    .map(chunkDiffSummary)
  const changedSymbols = [...currentChunks.values()]
    .filter((chunk) => previousChunks.has(chunk.stableKey) && previousChunks.get(chunk.stableKey)?.contentHash !== chunk.contentHash)
    .map(chunkDiffSummary)
  return {
    changed: Boolean(addedFiles.length || removedFiles.length || changedFiles.length),
    files: { added: addedFiles, removed: removedFiles, changed: changedFiles },
    symbols: { added: addedSymbols, removed: removedSymbols, changed: changedSymbols },
    summary: {
      addedFiles: addedFiles.length,
      removedFiles: removedFiles.length,
      changedFiles: changedFiles.length,
      addedSymbols: addedSymbols.length,
      removedSymbols: removedSymbols.length,
      changedSymbols: changedSymbols.length,
    },
  }
}

function splitCodeFile(file, options) {
  const ranges = options.splitMode === 'symbol' ? topLevelSymbolRanges(file.content, file.language) : []
  const parts = ranges.length ? rangesWithContext(file.content, ranges, file.filePath) : [{
    kind: 'file',
    name: path.posix.basename(file.filePath),
    start: 0,
    end: file.content.length,
  }]
  const lineStarts = [0]
  for (let offset = 0; offset < file.content.length; offset += 1) {
    if (file.content.charCodeAt(offset) === 10) lineStarts.push(offset + 1)
  }
  const occurrences = new Map()
  return parts.flatMap((part) => chunkRange(file, part, options.maxChunkChars, lineStarts)).map((chunk) => {
    const occurrence = (occurrences.get(chunk.stableKey) ?? 0) + 1
    occurrences.set(chunk.stableKey, occurrence)
    if (occurrence === 1) return chunk
    // 重复声明仍须有独立身份；唯一声明和首个声明沿用原键，保持已有快照可比较。
    const stableKey = `${chunk.stableKey}:occurrence-${occurrence}`
    return { ...chunk, stableKey, id: `code-${sha256(stableKey).slice(0, 20)}` }
  })
}

function topLevelSymbolRanges(content, language) {
  if (language === 'python') return pythonSymbolRanges(content)
  if (['javascript', 'jsx', 'typescript', 'tsx'].includes(language)) {
    return braceSymbolRanges(content, [
      { pattern: /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(class|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)[^{\n]*\{/gm },
      { kind: 'function', pattern: /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)[^{;\n]*\{/gm, nameGroup: 1 },
      { kind: 'function', pattern: /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:(?:function\s*)?\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{/gm, nameGroup: 1 },
    ])
  }
  if (language === 'go') {
    return braceSymbolRanges(content, [
      { kind: 'function', pattern: /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\([^)]*\)[^{\n]*\{/gm, nameGroup: 1 },
      { pattern: /^type\s+([A-Za-z_]\w*)\s+(struct|interface)\s*\{/gm, kindGroup: 2, nameGroup: 1 },
    ])
  }
  if (language === 'rust') {
    return braceSymbolRanges(content, [
      { kind: 'function', pattern: /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)[^{;\n]*\{/gm, nameGroup: 1 },
      { pattern: /^(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait)\s+([A-Za-z_]\w*)[^{;\n]*\{/gm },
      { kind: 'module', pattern: /^(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_]\w*)\s*\{/gm, nameGroup: 1 },
      { kind: 'module', pattern: /^impl(?:<[^>]+>)?\s+([A-Za-z_][\w:]*)[^{\n]*\{/gm, nameGroup: 1 },
    ])
  }
  if (['java', 'kotlin', 'scala', 'csharp', 'swift', 'dart', 'php', 'c', 'cpp', 'objective-c', 'objective-cpp'].includes(language)) {
    return braceSymbolRanges(content, [
      { pattern: /^(?:(?:public|private|protected|internal|open|final|abstract|static|sealed|partial|data|export)\s+)*(class|interface|enum|struct|record|protocol)\s+([A-Za-z_$][\w$]*)[^{;\n]*\{/gm },
      { kind: 'function', pattern: /^(?:(?:public|private|protected|internal|static|final|virtual|override|inline|constexpr|extern|export|async|suspend|pub)\s+)*(?:func|fun|function|fn)\s+([A-Za-z_$][\w$]*)[^{;\n]*\{/gm, nameGroup: 1 },
      { kind: 'function', pattern: /^(?:[A-Za-z_$][\w$:<>,?*&[\]\s]+\s+)+([A-Za-z_$][\w$]*)\s*\([^;{}]*\)\s*(?:const\s*)?(?:noexcept\s*)?\{/gm, nameGroup: 1 },
    ])
  }
  return []
}

function pythonSymbolRanges(content) {
  const lines = linesWithOffsets(content)
  const declarations = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const match = line.text.match(/^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)\b/)
    if (!match) continue
    let startIndex = index
    while (startIndex > 0 && /^@\S/.test(lines[startIndex - 1].text)) startIndex -= 1
    let endIndex = index + 1
    while (endIndex < lines.length) {
      const candidate = lines[endIndex]
      if (candidate.text.trim() && !/^[ \t]/.test(candidate.raw)) break
      endIndex += 1
    }
    declarations.push({
      kind: match[1] === 'class' ? 'class' : 'function',
      name: match[2],
      identity: line.text.trim().replace(/\s+/g, ' '),
      start: lines[startIndex].start,
      end: endIndex < lines.length ? lines[endIndex].start : content.length,
    })
    index = Math.max(index, endIndex - 2)
  }
  return declarations
}

function braceSymbolRanges(content, definitions) {
  const masked = maskCode(content)
  const depths = braceDepths(masked)
  const candidates = []
  for (const definition of definitions) {
    definition.pattern.lastIndex = 0
    let match = definition.pattern.exec(masked)
    while (match) {
      if (depths[match.index] === 0) {
        const kind = normalizeSymbolKind(definition.kind ?? match[definition.kindGroup ?? 1])
        const name = `${match[definition.nameGroup ?? 2] ?? ''}`.trim()
        const openingBrace = masked.indexOf('{', match.index)
        const closingBrace = openingBrace >= 0 ? matchingBrace(masked, openingBrace) : -1
        if (kind && name && closingBrace >= openingBrace) {
          candidates.push({
            kind,
            name,
            identity: masked.slice(match.index, openingBrace).replace(/\s+/g, ' ').trim(),
            start: lineStartOffset(content, match.index),
            end: closingBrace + 1,
          })
        }
      }
      match = definition.pattern.exec(masked)
    }
  }
  let furthestEnd = -1
  return candidates
    .sort((left, right) => left.start - right.start || right.end - left.end)
    .filter((candidate) => {
      // 起点已排序，只需维护最远终点即可排除包含范围，避免逐项扫描所有先前声明。
      if (candidate.end <= furthestEnd) return false
      furthestEnd = candidate.end
      return true
    })
}

function rangesWithContext(content, symbols, filePath) {
  const ranges = []
  let cursor = 0
  let contextIndex = 0
  for (const symbol of symbols) {
    const context = trimmedRange(content, cursor, symbol.start)
    if (context) {
      contextIndex += 1
      ranges.push({ ...context, kind: 'file-section', name: `${path.posix.basename(filePath)} 上下文 ${contextIndex}` })
    }
    ranges.push(symbol)
    cursor = Math.max(cursor, symbol.end)
  }
  const trailing = trimmedRange(content, cursor, content.length)
  if (trailing) {
    contextIndex += 1
    ranges.push({ ...trailing, kind: 'file-section', name: `${path.posix.basename(filePath)} 上下文 ${contextIndex}` })
  }
  return ranges
}

function chunkRange(file, range, maxChars, lineStarts) {
  const source = file.content.slice(range.start, range.end)
  const raw = source.trim()
  if (!raw) return []
  const pieces = splitTextToLimit(raw, maxChars)
  const startLine = lineNumberAt(lineStarts, range.start + source.length - source.trimStart().length)
  return pieces.map(({ code, lineOffset }, index) => {
    const pieceStartLine = startLine + lineOffset
    const pieceEndLine = pieceStartLine + code.split('\n').length - 1
    const partLabel = pieces.length > 1 ? ` (${index + 1}/${pieces.length})` : ''
    const stableKey = `${file.filePath}:${range.kind}:${range.identity ?? range.name}:${index + 1}`
    return {
      id: `code-${sha256(stableKey).slice(0, 20)}`,
      stableKey,
      kind: range.kind,
      symbolName: range.kind === 'file' || range.kind === 'file-section' ? null : range.name,
      title: chunkTitle(range.kind, range.name, file.filePath, partLabel),
      text: codeMarkdown(code, file.language, file.filePath, pieceStartLine, pieceEndLine),
      code,
      filePath: file.filePath,
      language: file.language,
      startLine: pieceStartLine,
      endLine: pieceEndLine,
      contentHash: sha256(code),
    }
  })
}

function chunkTitle(kind, name, filePath, partLabel) {
  if (kind === 'file') return `${filePath}${partLabel}`
  if (kind === 'file-section') return `${name} · ${filePath}${partLabel}`
  return `${SYMBOL_LABELS[kind] ?? kind} ${name} · ${filePath}${partLabel}`
}

function codeMarkdown(code, language, filePath, startLine, endLine) {
  const longestFence = Math.max(3, ...[...code.matchAll(/`+/g)].map((match) => match[0].length + 1))
  const fence = '`'.repeat(longestFence)
  return `**${filePath}:${startLine}-${endLine}**\n\n${fence}${language}\n${code}\n${fence}`
}

function splitTextToLimit(text, maxChars) {
  if (text.length <= maxChars) return [{ code: text, lineOffset: 0 }]
  const lines = text.split('\n')
  const chunks = []
  let current = []
  let length = 0
  let currentLine = 0
  const flush = () => {
    const code = current.join('\n')
    if (code) chunks.push({ code, lineOffset: currentLine })
    current = []
    length = 0
  }
  for (const [lineOffset, line] of lines.entries()) {
    const addition = line.length + (current.length ? 1 : 0)
    if (current.length && length + addition > maxChars) flush()
    if (line.length <= maxChars) {
      if (!current.length) currentLine = lineOffset
      current.push(line)
      length += line.length + (current.length > 1 ? 1 : 0)
      continue
    }
    flush()
    // 长行分片共享同一个源行号，且不得在 UTF-16 代理对中间切开。
    for (let offset = 0; offset < line.length;) {
      let end = Math.min(line.length, offset + maxChars)
      if (/[\uD800-\uDBFF]/.test(line.charAt(end - 1)) && /[\uDC00-\uDFFF]/.test(line.charAt(end))) end -= 1
      chunks.push({ code: line.slice(offset, end), lineOffset })
      offset = end
    }
  }
  flush()
  return chunks
}

function maskCode(content) {
  // 正则和原文范围均使用 UTF-16 偏移，不能按 Unicode 码点缩短掩码。
  const output = content.split('')
  let state = 'code'
  let quote = ''
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]
    const next = content[index + 1]
    if (state === 'line-comment') {
      if (character === '\n') state = 'code'
      else output[index] = ' '
      continue
    }
    if (state === 'block-comment') {
      output[index] = character === '\n' ? '\n' : ' '
      if (character === '*' && next === '/') {
        output[index + 1] = ' '
        index += 1
        state = 'code'
      }
      continue
    }
    if (state === 'string') {
      output[index] = character === '\n' ? '\n' : ' '
      if (character === '\\') {
        if (index + 1 < output.length) output[index + 1] = content[index + 1] === '\n' ? '\n' : ' '
        index += 1
      } else if (character === quote) {
        state = 'code'
      }
      continue
    }
    if (character === '/' && next === '/') {
      output[index] = output[index + 1] = ' '
      index += 1
      state = 'line-comment'
    } else if (character === '/' && next === '*') {
      output[index] = output[index + 1] = ' '
      index += 1
      state = 'block-comment'
    } else if (character === '"' || character === "'" || character === '`') {
      output[index] = ' '
      quote = character
      state = 'string'
    }
  }
  return output.join('')
}

function braceDepths(content) {
  const depths = new Uint32Array(content.length + 1)
  let depth = 0
  for (let index = 0; index < content.length; index += 1) {
    depths[index] = depth
    if (content[index] === '{') depth += 1
    else if (content[index] === '}') depth = Math.max(0, depth - 1)
  }
  depths[content.length] = depth
  return depths
}

function matchingBrace(content, openingIndex) {
  let depth = 0
  for (let index = openingIndex; index < content.length; index += 1) {
    if (content[index] === '{') depth += 1
    else if (content[index] === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function linesWithOffsets(content) {
  const values = []
  let start = 0
  for (const raw of content.split('\n')) {
    values.push({ raw, text: raw.trimEnd(), start })
    start += raw.length + 1
  }
  return values
}

function trimmedRange(content, start, end) {
  let from = start
  let to = end
  while (from < to && /\s/.test(content[from])) from += 1
  while (to > from && /\s/.test(content[to - 1])) to -= 1
  return from < to ? { start: from, end: to } : null
}

function lineStartOffset(content, index) {
  return content.lastIndexOf('\n', index - 1) + 1
}

function lineNumberAt(lineStarts, index) {
  // 每个文件只建一次行首索引；大量符号分块不再从文件头反复数行。
  let lower = 0
  let upper = lineStarts.length
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2)
    if (lineStarts[middle] <= index) lower = middle + 1
    else upper = middle
  }
  return lower
}

function normalizeSymbolKind(value) {
  const kind = `${value ?? ''}`.toLowerCase()
  if (kind === 'def' || kind === 'func' || kind === 'fun' || kind === 'fn' || kind === 'function') return 'function'
  if (['class', 'enum', 'interface', 'module', 'namespace', 'protocol', 'record', 'struct', 'trait'].includes(kind)) return kind
  return ''
}

function normalizeRepositoryPath(value) {
  return `${value ?? ''}`.replaceAll('\\', '/').replace(/^\.\/+/, '').replace(/\/+/g, '/').trim()
}

function normalizeCodeText(value) {
  return `${value ?? ''}`.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').trimEnd()
}

function codeLanguage(filePath) {
  const fileName = path.posix.basename(filePath).toLowerCase()
  if (SPECIAL_CODE_FILE_NAMES.has(fileName)) return fileName === 'dockerfile' ? 'dockerfile' : 'text'
  return LANGUAGE_BY_EXTENSION[path.posix.extname(fileName).toLowerCase()] ?? 'text'
}

function looksBinary(content) {
  return content.includes('\0') || (content.match(/\uFFFD/g)?.length ?? 0) > Math.max(3, content.length / 1000)
}

function normalizePatterns(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((entry) => `${entry ?? ''}`.trim().replaceAll('\\', '/')).filter(Boolean))].slice(0, 100)
}

function normalizeExtensions(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value
    .map((entry) => `${entry ?? ''}`.trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => entry.startsWith('.') ? entry : `.${entry}`),
  )].slice(0, 100)
}

function globMatches(filePath, pattern) {
  const normalizedPattern = `${pattern ?? ''}`.trim().replaceAll('\\', '/')
  if (!normalizedPattern) return false
  let expression = ''
  for (let index = 0; index < normalizedPattern.length; index += 1) {
    const character = normalizedPattern[index]
    const next = normalizedPattern[index + 1]
    if (character === '*' && next === '*') {
      const slash = normalizedPattern[index + 2] === '/'
      expression += slash ? '(?:.*/)?' : '.*'
      index += slash ? 2 : 1
    } else if (character === '*') expression += '[^/]*'
    else if (character === '?') expression += '[^/]'
    else expression += character.replace(/[|\\{}()[\]^$+?.-]/g, '\\$&')
  }
  const prefix = normalizedPattern.includes('/') ? '^' : '^(?:.*/)?'
  return new RegExp(`${prefix}${expression}$`, 'i').test(filePath)
}

function chunkDiffSummary(chunk) {
  return {
    stableKey: chunk.stableKey,
    kind: chunk.kind,
    symbolName: chunk.symbolName,
    filePath: chunk.filePath,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
  }
}

function boundedInteger(value, fallback, min, max) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}
