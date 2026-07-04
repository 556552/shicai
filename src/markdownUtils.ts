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

// 中文注释：是什么：hasMermaidSignal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hasMermaidSignal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function hasMermaidSignal(text: string) {
  const source = String(text ?? '')
  return FENCED_MERMAID_PATTERN.test(source) || MERMAID_BLOCK_PATTERN.test(source)
}

// 中文注释：是什么：isStandaloneMermaidSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isStandaloneMermaidSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function isStandaloneMermaidSource(text: string) {
  return STANDALONE_MERMAID_PATTERN.test(String(text ?? '').trimStart())
}
