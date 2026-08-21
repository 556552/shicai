const MERMAID_KEYWORD_PATTERN =
  '(?:(?:flowchart|graph)\\s+(?:TB|TD|BT|RL|LR)|flowchart-elk|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|requirementDiagram|quadrantChart|xychart(?:-beta)?|sankey(?:-beta)?|block(?:-beta)?|packet-beta|architecture-beta|radar-beta|treemap-beta|kanban|swimlane-beta|treeView-beta|C4(?:Context|Container|Component|Dynamic|Deployment)|eventmodeling|ishikawa(?:-beta)?|venn-beta|wardley-beta|cynefin-beta|railroad(?:-(?:ebnf|abnf|peg))?-beta|info(?=[ \\t]*(?:\\r?\\n|$)))'
const MERMAID_LEADING_COMMENT_PATTERN = '(?:\\s*(?:%%[^\\n]*)?\\n)*\\s*'
// Mermaid 自身的类型探测只检查前缀；这里额外排除成员访问和常见代码运算符，避免把变量名当成图表声明。
const MERMAID_DECLARATION_BOUNDARY_PATTERN =
  '(?=[\\s;]|$)(?![ \\t]*(?:[.$=()\\[\\]{}:+*/%!?&|<>]|->|=>))'

const FENCED_MERMAID_PATTERN = /(?:`{3,}|~{3,})[ \t]*(?:mermaid|mmd)\b/i
const MERMAID_BLOCK_PATTERN = new RegExp(
  `(^|\\n)${MERMAID_LEADING_COMMENT_PATTERN}${MERMAID_KEYWORD_PATTERN}${MERMAID_DECLARATION_BOUNDARY_PATTERN}`,
  'i',
)
const STANDALONE_MERMAID_PATTERN = new RegExp(
  `^${MERMAID_LEADING_COMMENT_PATTERN}${MERMAID_KEYWORD_PATTERN}${MERMAID_DECLARATION_BOUNDARY_PATTERN}`,
  'i',
)

export function hasFencedMermaidSignal(text: string) {
  return FENCED_MERMAID_PATTERN.test(String(text ?? ''))
}

export function hasMermaidSignal(text: string) {
  const source = String(text ?? '')
  return hasFencedMermaidSignal(source) || MERMAID_BLOCK_PATTERN.test(source)
}

export function isStandaloneMermaidSource(text: string) {
  return STANDALONE_MERMAID_PATTERN.test(String(text ?? '').trimStart())
}

export function normalizeNestedMarkdownFences(text: string) {
  const value = String(text ?? '')
  const newline = value.includes('\r\n') ? '\r\n' : '\n'
  const lines = value.split(/\r?\n/)
  const normalized: string[] = []

  for (let index = 0; index < lines.length;) {
    const outerOpening = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(?:text|plain|plaintext|markdown|md)[ \t]*$/i.exec(lines[index] ?? '')
    if (!outerOpening) {
      normalized.push(lines[index])
      index += 1
      continue
    }

    let innerOpeningIndex = index + 1
    while (innerOpeningIndex < lines.length && !lines[innerOpeningIndex].trim()) innerOpeningIndex += 1
    const innerOpening = /^[ \t]{0,3}(`{3,}|~{3,})[^\r\n]*$/.exec(lines[innerOpeningIndex] ?? '')
    const innerClosingIndex = innerOpening
      ? findClosingFence(lines, innerOpeningIndex + 1, innerOpening[1])
      : -1
    let outerClosingIndex = innerClosingIndex + 1
    while (outerClosingIndex > 0 && outerClosingIndex < lines.length && !lines[outerClosingIndex].trim()) outerClosingIndex += 1

    if (
      innerOpening &&
      innerClosingIndex >= 0 &&
      outerClosingIndex < lines.length &&
      isClosingFence(lines[outerClosingIndex], outerOpening[1])
    ) {
      // AI 常用等长围栏把 Mermaid/代码再次包进 text；先去掉外壳，避免 CommonMark 提前闭合。
      normalized.push(...lines.slice(index + 1, outerClosingIndex))
      index = outerClosingIndex + 1
      continue
    }

    normalized.push(lines[index])
    index += 1
  }

  return normalized.join(newline)
}

// 带反斜杠的命令：出现即可视为公式信号。无反斜杠时只认几乎不会出现在普通句子里的 `frac{` / `boxed{`。
const MATH_COMMAND_NAMES = [
  'operatorname',
  'underline',
  'overline',
  'aligned',
  'pmatrix',
  'bmatrix',
  'matrix',
  'dbinom',
  'tbinom',
  'dfrac',
  'tfrac',
  'cfrac',
  'binom',
  'boxed',
  'begin',
  'cases',
  'frac',
  'sqrt',
  'prod',
  'sum',
  'int',
  'lim',
  'text',
  'mathrm',
  'mathbf',
  'mathit',
] as const
const MATH_COMMAND_NAME_SET = new Set<string>(MATH_COMMAND_NAMES)
const BARE_MATH_COMMAND_NAMES = [
  'dbinom',
  'tbinom',
  'dfrac',
  'tfrac',
  'cfrac',
  'binom',
  'boxed',
  'frac',
  'sqrt',
] as const
const BARE_MATH_COMMAND_NAME_SET = new Set<string>(BARE_MATH_COMMAND_NAMES)
const ESCAPED_MATH_COMMAND_SIGNAL = new RegExp(`\\\\(?:${MATH_COMMAND_NAMES.join('|')})\\b`)
const BARE_MATH_COMMAND_SIGNAL = new RegExp(`(?:^|[^A-Za-z\\\\])(?:${BARE_MATH_COMMAND_NAMES.join('|')})\\s*\\{`)
const SUBSCRIPT_SUM_SIGNAL = /(?:^|[^A-Za-z0-9])[A-Za-z]_[0-9]+(?:\s*[+\-=×]\s*[A-Za-z]_[0-9]+)+/
const SUBSCRIPT_PRODUCT_SIGNAL = /\([A-Za-z]_[0-9]+(?:[A-Za-z]_[0-9]+)+\)/

export function hasMathSignal(text: string) {
  const source = String(text ?? '')
  return /\$\$[\s\S]+?\$\$/.test(source) ||
    /\\\[[\s\S]+?\\\]/.test(source) ||
    /\\\([^\n]+?\\\)/.test(source) ||
    ESCAPED_MATH_COMMAND_SIGNAL.test(source) ||
    BARE_MATH_COMMAND_SIGNAL.test(source) ||
    SUBSCRIPT_SUM_SIGNAL.test(source) ||
    SUBSCRIPT_PRODUCT_SIGNAL.test(source) ||
    /(^|[^\\$])\$(?![\s$])(?:\\.|[^$\n])+?\$/.test(source)
}

/** 仅生成展示标题，不修改素材中保存的 Markdown 原文。 */
export function readableMarkdownTitle(text: string) {
  return String(text ?? '')
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/__(\S(?:.*?\S)?)__/g, '$1')
    .replace(/~~(\S(?:.*?\S)?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_[\]{}()#+\-.!>])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 仅生成列表预览，不修改素材中保存的 Markdown 原文。 */
export function readableMarkdownPreview(text: string) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) return ''
      return readableMarkdownTitle(stripMarkdownLineDecorators(line))
    })
    .filter(Boolean)
    .join(' ')
    .replace(/(^|\s)[*_~]{1,3}(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeMathDelimiters(text: string) {
  const lines = String(text ?? '').split('\n')
  let fence = ''
  let displayMath = false
  return lines.map((line) => {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (!fence) fence = marker
      else if (fence === marker) fence = ''
      return line
    }
    if (fence) return line
    const completeDisplayMath = /^\s*\\\[([\s\S]*)\\\]\s*$/.exec(line)
    if (completeDisplayMath) return `$$\n${completeDisplayMath[1]}\n$$`
    if (/^\s*\\\[\s*$/.test(line)) {
      displayMath = true
      return '$$'
    }
    if (/^\s*\\\]\s*$/.test(line)) {
      displayMath = false
      return '$$'
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      displayMath = !displayMath
      return line
    }
    // 已在 $$ 块内的行交给 remark-math，不再二次加壳，避免把 \frac 再包成 $...$。
    if (displayMath) return line
    return promoteStandaloneDisplayMath(wrapBareMath(normalizeInlineMathDelimiters(line)))
  }).join('\n')
}

// Vue i18n / 实例 API 的 $t('key')、$emit( 不是公式。单美元公式若把它们当成 $…$ 开闭符，
// 中间整段正文（含文件路径）会进 KaTeX，每个字母变成 <mi>，复制出来就一行一个字。
const JS_DOLLAR_API = /^(t|tc|te|emit|nextTick|refs|slots|attrs|i18n)(?=[.(])/

function normalizeInlineMathDelimiters(line: string) {
  let result = ''
  let index = 0
  let codeFenceLength = 0
  while (index < line.length) {
    if (line[index] === '`') {
      const marker = /^`+/.exec(line.slice(index))?.[0] ?? '`'
      codeFenceLength = codeFenceLength === marker.length ? 0 : codeFenceLength || marker.length
      result += marker
      index += marker.length
      continue
    }
    const pair = line.slice(index, index + 2)
    if (!codeFenceLength && (pair === '\\(' || pair === '\\)' || pair === '\\[' || pair === '\\]')) {
      result += pair === '\\[' || pair === '\\]' ? '$$' : '$'
      index += 2
      continue
    }
    if (!codeFenceLength && line[index] === '$' && line[index - 1] !== '\\') {
      const api = JS_DOLLAR_API.exec(line.slice(index + 1))
      if (api) {
        result += `\\$${api[1]}`
        index += 1 + api[1].length
        continue
      }
    }
    result += line[index]
    index += 1
  }
  return result
}

// 导入笔记常把 \frac / \boxed / r_1 直接写在正文里。这里只为展示补定界符，不改保存的原文。
function wrapBareMath(line: string) {
  let result = ''
  let index = 0
  let codeFenceLength = 0
  let mathDelimiter = ''
  while (index < line.length) {
    if (line[index] === '`') {
      const marker = /^`+/.exec(line.slice(index))?.[0] ?? '`'
      codeFenceLength = codeFenceLength === marker.length ? 0 : codeFenceLength || marker.length
      result += marker
      index += marker.length
      continue
    }
    if (!codeFenceLength && !mathDelimiter && line[index] === '$' && line[index - 1] !== '\\') {
      mathDelimiter = line[index + 1] === '$' ? '$$' : '$'
      result += mathDelimiter
      index += mathDelimiter.length
      continue
    }
    if (!codeFenceLength && mathDelimiter) {
      if (line[index] === '$' && line[index - 1] !== '\\') {
        if (mathDelimiter === '$$' && line[index + 1] === '$') {
          result += '$$'
          index += 2
          mathDelimiter = ''
          continue
        }
        if (mathDelimiter === '$') {
          result += '$'
          index += 1
          mathDelimiter = ''
          continue
        }
      }
      result += line[index]
      index += 1
      continue
    }
    if (!codeFenceLength) {
      const span = readWrappableMathSpan(line, index)
      if (span) {
        result += `$${span.text}$`
        index += span.rawLength
        continue
      }
    }
    result += line[index]
    index += 1
  }
  return result
}

function promoteStandaloneDisplayMath(line: string) {
  if (/^#{1,6}[ \t]/.test(line) || /^[ \t]{0,3}(?:>[ \t]|(?:[-+*]|\d{1,9}[.)])[ \t])/.test(line)) return line
  const indent = /^[ \t]*/.exec(line)?.[0] ?? ''
  const trimmed = line.slice(indent.length).trimEnd()
  if (trimmed.length < 3 || trimmed[0] !== '$' || trimmed[1] === '$' || !trimmed.endsWith('$')) return line
  const inner = trimmed.slice(1, -1)
  if (inner.includes('$')) return line
  if (!/\\[A-Za-z]/.test(inner) && !/[+\-=×·]/.test(inner)) return line
  return `${indent}$$\n${inner}\n$$`
}

function readWrappableMathSpan(line: string, start: number) {
  const end = readEquationSpan(line, start) ?? readParenMathSpan(line, start) ?? readMathCore(line, start)
  if (end == null || end <= start) return null
  return {
    rawLength: end - start,
    text: restoreLatexCommandSlashes(line.slice(start, end)),
  }
}

function readEquationSpan(line: string, start: number) {
  const identEnd = readEquationIdent(line, start)
  if (identEnd < 0) return null
  let index = skipSpaces(line, identEnd)
  if (line[index] !== '=') return null
  index = skipSpaces(line, index + 1)
  const rhs = readMathCore(line, index)
  return rhs == null ? null : rhs
}

function readEquationIdent(line: string, start: number) {
  let index = start
  let found = false
  while (index < line.length) {
    const code = line.charCodeAt(index)
    if (isDigit(code)) {
      while (index < line.length && isDigit(line.charCodeAt(index))) index += 1
      found = true
      continue
    }
    if (isCjk(code)) {
      while (index < line.length && isCjk(line.charCodeAt(index))) index += 1
      found = true
      continue
    }
    const cluster = readSubscriptCluster(line, index)
    if (cluster > index) {
      index = cluster
      found = true
      continue
    }
    break
  }
  return found ? index : -1
}

function readParenMathSpan(line: string, start: number) {
  if (line[start] !== '(') return null
  const inner = readMathCore(line, start + 1)
  if (inner == null || inner <= start + 1 || line[inner] !== ')') return null
  return inner + 1
}

function readMathCore(line: string, start: number) {
  const anchor = readMathAnchor(line, start)
  if (anchor < 0) return null
  return extendMathRight(line, anchor)
}

function readMathAnchor(line: string, start: number) {
  const command = readLatexCommand(line, start)
  if (command > start) return command
  return readSubscriptCluster(line, start)
}

function extendMathRight(line: string, from: number) {
  let index = from
  while (index < line.length) {
    const spaced = skipSpaces(line, index)
    if (spaced === index) {
      const next = readMathContinue(line, index)
      if (next < 0) break
      index = next
      continue
    }
    const next = readMathContinue(line, spaced)
    if (next < 0) break
    index = next
  }
  return index
}

function readMathContinue(line: string, index: number) {
  if (index >= line.length) return -1
  if ('+-×·*/^=±'.includes(line[index])) {
    const after = skipSpaces(line, index + 1)
    const atom = readMathAtom(line, after)
    return atom < 0 ? -1 : atom
  }
  return readMathAtom(line, index)
}

function readMathAtom(line: string, index: number) {
  if (index >= line.length) return -1
  const command = readLatexCommand(line, index)
  if (command > index) return command
  const cluster = readSubscriptCluster(line, index)
  if (cluster > index) return cluster
  if (isDigit(line.charCodeAt(index))) {
    let cursor = index + 1
    while (cursor < line.length && isDigit(line.charCodeAt(cursor))) cursor += 1
    if (line[cursor] === '.' && isDigit(line.charCodeAt(cursor + 1))) {
      cursor += 1
      while (cursor < line.length && isDigit(line.charCodeAt(cursor))) cursor += 1
    }
    return cursor
  }
  if (line[index] === '(') {
    const inner = readMathCore(line, index + 1)
    if (inner != null && inner > index + 1 && line[inner] === ')') return inner + 1
  }
  const code = line.charCodeAt(index)
  if (isAsciiLetter(code) && !isAlnum(line.charCodeAt(index - 1)) && !isAlnum(line.charCodeAt(index + 1))) {
    return index + 1
  }
  return -1
}

function readLatexCommand(line: string, start: number) {
  let index = start
  let hasSlash = false
  if (line[index] === '\\') {
    hasSlash = true
    index += 1
  } else if (start > 0 && line[start - 1] === '\\') {
    return -1
  }
  let nameEnd = index
  while (nameEnd < line.length && isAsciiLetter(line.charCodeAt(nameEnd))) nameEnd += 1
  if (nameEnd === index) return -1
  const name = line.slice(index, nameEnd)
  if (hasSlash ? !MATH_COMMAND_NAME_SET.has(name) : !BARE_MATH_COMMAND_NAME_SET.has(name)) return -1
  index = nameEnd
  if (!hasSlash) {
    const spaced = skipSpaces(line, index)
    if (line[spaced] !== '{') return -1
  }
  if (name === 'begin') return readBeginEndCommand(line, index)
  return consumeCommandTail(line, index)
}

function readBeginEndCommand(line: string, afterName: number) {
  const spaced = skipSpaces(line, afterName)
  if (line[spaced] !== '{') return -1
  const envEnd = readBalanced(line, spaced)
  if (envEnd < 0) return -1
  const env = line.slice(spaced + 1, envEnd - 1)
  const closer = `\\end{${env}}`
  const closeAt = line.indexOf(closer, envEnd)
  return closeAt < 0 ? -1 : closeAt + closer.length
}

function consumeCommandTail(line: string, start: number) {
  let index = start
  for (;;) {
    if (line[index] === '_' || line[index] === '^') {
      index += 1
      if (line[index] === '{') {
        const end = readBalanced(line, index)
        if (end < 0) return index
        index = end
        continue
      }
      const command = readLatexCommand(line, index)
      index = command > index ? command : index + 1
      continue
    }
    const spaced = skipSpaces(line, index)
    if (spaced - index > 1 || (line[spaced] !== '{' && line[spaced] !== '[')) break
    const end = readBalanced(line, spaced)
    if (end < 0) break
    index = end
  }
  return index
}

function readBalanced(line: string, start: number) {
  const open = line[start]
  const close = open === '{' ? '}' : open === '[' ? ']' : ''
  if (!close) return -1
  let depth = 0
  for (let index = start; index < line.length; index += 1) {
    if (line[index] === '\\') {
      index += 1
      continue
    }
    if (line[index] === open) depth += 1
    else if (line[index] === close) {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

function readSubscriptCluster(line: string, start: number) {
  if (start > 0) {
    const previous = line[start - 1]
    if (previous === '_' || previous === '/' || previous === '?' || previous === '&' || previous === '#' || previous === '.' || isAlnum(line.charCodeAt(start - 1))) {
      return -1
    }
  }
  let index = start
  let parts = 0
  while (index < line.length) {
    if (!isAsciiLetter(line.charCodeAt(index)) || line[index + 1] !== '_' || !isDigit(line.charCodeAt(index + 2))) break
    index += 2
    while (index < line.length && isDigit(line.charCodeAt(index))) index += 1
    parts += 1
  }
  if (parts === 0) return -1
  if (index < line.length && isAlnum(line.charCodeAt(index))) return -1
  return index
}

function restoreLatexCommandSlashes(span: string) {
  let result = ''
  let index = 0
  while (index < span.length) {
    if (span[index] === '\\') {
      result += '\\'
      index += 1
      while (index < span.length && isAsciiLetter(span.charCodeAt(index))) {
        result += span[index]
        index += 1
      }
      continue
    }
    if ((index === 0 || !isAsciiLetter(span.charCodeAt(index - 1))) && isAsciiLetter(span.charCodeAt(index))) {
      let nameEnd = index + 1
      while (nameEnd < span.length && isAsciiLetter(span.charCodeAt(nameEnd))) nameEnd += 1
      const name = span.slice(index, nameEnd)
      const spaced = skipSpaces(span, nameEnd)
      if (BARE_MATH_COMMAND_NAME_SET.has(name) && span[spaced] === '{') {
        result += `\\${name}`
        index = nameEnd
        continue
      }
    }
    result += span[index]
    index += 1
  }
  return result
}

function skipSpaces(text: string, index: number) {
  while (index < text.length && (text[index] === ' ' || text[index] === '\t')) index += 1
  return index
}

function isAsciiLetter(code: number) {
  return code >= 65 && code <= 90 || code >= 97 && code <= 122
}

function isDigit(code: number) {
  return code >= 48 && code <= 57
}

function isAlnum(code: number) {
  return isAsciiLetter(code) || isDigit(code)
}

function isCjk(code: number) {
  return code >= 0x4e00 && code <= 0x9fff
}

function stripMarkdownLineDecorators(line: string) {
  return line
    .replace(/^\s{0,3}(?:>\s*)+/, '')
    .replace(/(^|[\s：:。！？])>\s+/g, '$1')
    .replace(/^\s{0,3}(?:[-+*]|\d{1,9}[.)])\s+/, '')
    .replace(/^\s{0,3}(?:[-*_] *){3,}\s*$/, '')
}

function findClosingFence(lines: string[], start: number, openingFence: string) {
  for (let index = start; index < lines.length; index += 1) {
    if (isClosingFence(lines[index], openingFence)) return index
  }
  return -1
}

function isClosingFence(line: string, openingFence: string) {
  const marker = openingFence[0]
  const candidate = /^[ \t]{0,3}(`+|~+)[ \t]*$/.exec(line)?.[1] ?? ''
  return candidate.length >= openingFence.length &&
    candidate.split('').every((character) => character === marker)
}
