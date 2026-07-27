const MERMAID_KEYWORD_PATTERN =
  '(?:(?:flowchart|graph)\\s+(?:TB|TD|BT|RL|LR)|flowchart-elk|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|requirementDiagram|quadrantChart|xychart(?:-beta)?|sankey(?:-beta)?|block(?:-beta)?|packet-beta|architecture-beta|radar-beta|treemap-beta|kanban|swimlane|treeView|C4(?:Context|Container|Component|Dynamic|Deployment)|info)'
const MERMAID_LEADING_COMMENT_PATTERN = '(?:\\s*(?:%%[^\\n]*)?\\n)*\\s*'

const FENCED_MERMAID_PATTERN = /(?:`{3,}|~{3,})[ \t]*(?:mermaid|mmd)\b/i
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
