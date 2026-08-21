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

export function hasMathSignal(text: string) {
  const source = String(text ?? '')
  return /\$\$[\s\S]+?\$\$/.test(source) ||
    /\\\[[\s\S]+?\\\]/.test(source) ||
    /\\\([^\n]+?\\\)/.test(source) ||
    /\\(?:begin|boxed|frac|int|lim|matrix|prod|sqrt|sum)\b/.test(source) ||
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
    if (/^\s*\\\[\s*$/.test(line) || /^\s*\\\]\s*$/.test(line)) return '$$'
    return normalizeInlineMathDelimiters(line)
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
