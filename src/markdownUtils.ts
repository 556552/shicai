const MERMAID_KEYWORD_PATTERN =
  '(?:(?:flowchart|graph)\\s+(?:TB|TD|BT|RL|LR)|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph)'
const MERMAID_LEADING_COMMENT_PATTERN = '(?:\\s*(?:%%[^\\n]*)?\\n)*\\s*'

const FENCED_MERMAID_PATTERN = /```(?:mermaid|mmd)\b[\s\S]*?```/i
const MERMAID_BLOCK_PATTERN = new RegExp(
  `(^|\\n)${MERMAID_LEADING_COMMENT_PATTERN}${MERMAID_KEYWORD_PATTERN}\\b`,
  'i',
)
const STANDALONE_MERMAID_PATTERN = new RegExp(
  `^${MERMAID_LEADING_COMMENT_PATTERN}${MERMAID_KEYWORD_PATTERN}\\b`,
  'i',
)

export function hasMermaidSignal(text: string) {
  const source = String(text ?? '')
  return FENCED_MERMAID_PATTERN.test(source) || MERMAID_BLOCK_PATTERN.test(source)
}

export function isStandaloneMermaidSource(text: string) {
  return STANDALONE_MERMAID_PATTERN.test(String(text ?? '').trimStart())
}

export function normalizeNestedMarkdownFences(text: string) {
  return String(text ?? '').replace(
    /(^|\n)[ \t]{0,3}(`{3,}|~{3,})[ \t]*(?:text|plain|plaintext|markdown|md)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]{0,3}\2[ \t]*(?=\r?(?:\n|$))/gi,
    (block, prefix: string, _outerFence: string, body: string) => {
      const lines = body.split(/\r?\n/)
      const opening = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*$/.exec(lines[0] ?? '')
      if (!opening || lines.length < 2) return block
      const closing = new RegExp(`^[ \\t]{0,3}${escapeRegExp(opening[1])}[ \\t]*$`)
      if (!closing.test(lines[lines.length - 1] ?? '')) return block
      // 常见 AI 输出会用 text 围栏再次包住真正的 Markdown 代码块，展示前只移除冗余外层。
      return `${prefix}${body}`
    },
  )
}

export function hasMathSignal(text: string) {
  const source = String(text ?? '')
  return /\$\$[\s\S]+?\$\$/.test(source) ||
    /\\\[[\s\S]+?\\\]/.test(source) ||
    /\\\([^\n]+?\\\)/.test(source) ||
    /\\(?:begin|boxed|frac|int|lim|matrix|prod|sqrt|sum)\b/.test(source) ||
    /(^|[^\\$])\$(?![\s$])(?:\\.|[^$\n])+?\$/.test(source)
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
    result += line[index]
    index += 1
  }
  return result
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
