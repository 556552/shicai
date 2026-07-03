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
