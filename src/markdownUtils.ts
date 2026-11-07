import { hasUnicodeMathSignal, unicodeMathToTex } from './unicodeMath'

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
  let codeGuard = createMarkdownCodeGuard()

  for (let index = 0; index < lines.length;) {
    const outerOpening = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(?:text|plain|plaintext|markdown|md)[ \t]*$/i.exec(lines[index] ?? '')
    const insideCode = codeGuard.inBlock
    codeGuard.isCodeLine(lines[index])
    if (insideCode || !outerOpening) {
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
      codeGuard = createMarkdownCodeGuard()
      continue
    }

    normalized.push(lines[index])
    index += 1
  }

  return normalized.join(newline)
}

// 带反斜杠的命令：出现即可视为公式信号。`\sum_` 的下划线也算单词字符，所以不用 \b，改用“后面不是字母”。
const MATH_COMMAND_NAMES = [
  'operatorname',
  'varepsilon',
  'vartheta',
  'varsigma',
  'rightarrow',
  'leftarrow',
  'overline',
  'underline',
  'mathfrak',
  'mathcal',
  'mathbb',
  'mathrm',
  'mathbf',
  'mathit',
  'partial',
  'aligned',
  'pmatrix',
  'bmatrix',
  'matrix',
  'approx',
  'dbinom',
  'tbinom',
  'dfrac',
  'tfrac',
  'cfrac',
  'binom',
  'boxed',
  'begin',
  'cases',
  'ce',
  'infty',
  'times',
  'cdots',
  'ldots',
  'choose',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'theta',
  'lambda',
  'sigma',
  'omega',
  'Gamma',
  'Delta',
  'Theta',
  'Lambda',
  'Sigma',
  'Omega',
  'frac',
  'sqrt',
  'prod',
  'sum',
  'left',
  'right',
  'text',
  'cdot',
  'quad',
  'over',
  'int',
  'lim',
  'neq',
  'leq',
  'geq',
  'div',
  'hat',
  'vec',
  'bar',
  'dot',
  'phi',
  'rho',
  'tau',
  'pi',
  'mu',
  'nu',
  'to',
  'pm',
  'mp',
  'ne',
  'le',
  'ge',
] as const
const MATH_COMMAND_NAME_SET = new Set<string>(MATH_COMMAND_NAMES)
const MAX_MATH_COMMAND_NAME_LENGTH = Math.max(...MATH_COMMAND_NAMES.map((name) => name.length))
const MATH_INFIX_COMMAND_NAME_SET = new Set([
  'times', 'cdot', 'div', 'neq', 'ne', 'leq', 'le', 'geq', 'ge', 'approx', 'pm', 'mp', 'to', 'over', 'choose',
])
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
const MATH_COMMAND_ALTERNATION = [...MATH_COMMAND_NAMES].sort((left, right) => right.length - left.length).join('|')
const ESCAPED_MATH_COMMAND_SIGNAL = new RegExp(`\\\\(?:${MATH_COMMAND_ALTERNATION})(?![A-Za-z])`)
const BARE_MATH_COMMAND_SIGNAL = new RegExp(`(?:^|[^A-Za-z\\\\])(?:${BARE_MATH_COMMAND_NAMES.join('|')})\\s*\\{`)
const SUBSCRIPT_SUM_SIGNAL = /(?:^|[^A-Za-z0-9])[A-Za-z]_[0-9A-Za-z]+(?:\s*[+\-=×]\s*[A-Za-z]_[0-9A-Za-z]+)+/
const SUBSCRIPT_EQUATION_SIGNAL = /(?:^|[^A-Za-z0-9])[A-Za-z]_[0-9A-Za-z]+\s*=\s*\d/
const SUPERSCRIPT_SUM_SIGNAL = /(?:^|[^A-Za-z0-9])[A-Za-z]\^[0-9A-Za-z]+(?:\s*[+\-=×]\s*[A-Za-z]\^[0-9A-Za-z]+)+/
const SUBSCRIPT_PRODUCT_SIGNAL = /\([A-Za-z]_[0-9]+(?:[A-Za-z]_[0-9]+)+\)/
const SUBSCRIPT_DIGIT_TABLE = '₀₁₂₃₄₅₆₇₈₉'
const SUPERSCRIPT_DIGIT_TABLE = '⁰¹²³⁴⁵⁶⁷⁸⁹'

export function hasMathSignal(text: string) {
  const source = String(text ?? '')
  return /\$\$[\s\S]+?\$\$/.test(source) ||
    /\\\[[\s\S]+?\\\]/.test(source) ||
    /\\\([^\n]+?\\\)/.test(source) ||
    ESCAPED_MATH_COMMAND_SIGNAL.test(source) ||
    BARE_MATH_COMMAND_SIGNAL.test(source) ||
    SUBSCRIPT_SUM_SIGNAL.test(source) ||
    SUBSCRIPT_EQUATION_SIGNAL.test(source) ||
    SUPERSCRIPT_SUM_SIGNAL.test(source) ||
    SUBSCRIPT_PRODUCT_SIGNAL.test(source) ||
    // 这里只判断存在性，首个 $ 已可结束匹配；重复的转义分支会在缺少闭合符时指数回溯。
    /(^|[^\\$])\$(?![\s$])[^$\n]+\$/.test(source) ||
    hasUnicodeMathSignal(source)
}

const CHINESE_OUTLINE_PATTERN = /(?:^|\n)\s*(?:[一二三四五六七八九十百千]+、|（[一二三四五六七八九十]+）|第[一二三四五六七八九十百千\d]+[章节部分讲])/

export function hasChineseOutlineSignal(text: string) {
  return CHINESE_OUTLINE_PATTERN.test(String(text ?? ''))
}

/** 多段讲义、中文大纲，即使没有 # / ** 也应走排版而不是原文。 */
export function hasStructuredDocumentSignal(text: string) {
  const source = String(text ?? '')
  if (!source.trim()) return false
  if (hasChineseOutlineSignal(source)) return true
  if (/(?:^|\n)\s*(?:\d+、|（\d+）|\(\d+\))\s+\S/.test(source)) return true
  const blocks = source.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean)
  if (blocks.length >= 2 && source.trim().length >= 40) return true
  const lines = source.split(/\r\n|\r|\n/).filter((line) => line.trim())
  const substantial = lines.filter((line) => line.trim().length >= 16)
  return substantial.length >= 3 && source.trim().length >= 120
}

/** 列表标题去掉导入留下的来源标签，不修改素材中保存的原文。 */
export function displayMaterialHeading(text: string) {
  const titled = readableMarkdownTitle(text)
  return titled.replace(/(?:\s+#[^\s#]+)+$/u, '').trim() || titled
}

/** 仅生成展示标题，不修改素材中保存的 Markdown 原文。 */
export function readableMarkdownTitle(text: string) {
  return readableMathTitle(
    String(text ?? '')
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*/g, '')
      .replace(/__(\S(?:.*?\S)?)__/g, '$1')
      .replace(/~~(\S(?:.*?\S)?)~~/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\\([\\`*_[\]{}()#+\-.!>])/g, '$1'),
  )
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

/**
 * 把展示用的 Markdown 收成可粘贴使用的纯文本。
 * 围栏行丢掉，围栏里的代码原样保留（终端命令不能带 ```）；
 * 围栏外的标题、加粗、链接等按渲染结果收成可见文字。
 */
export function visibleMarkdownCopyText(text: string) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const output: string[] = []
  let fence = ''

  for (const line of lines) {
    if (!fence) {
      const opening = /^[ \t]{0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(line)
      if (opening) {
        const marker = opening[1] ?? ''
        const suffix = opening[2] ?? ''
        // CommonMark：反引号围栏的信息字符串里不能再出现反引号，否则不算开围栏。
        if (!(marker[0] === '`' && suffix.includes('`'))) {
          fence = marker
          continue
        }
      }
      output.push(line.trim() ? readableMarkdownTitle(stripMarkdownLineDecorators(line)) : '')
      continue
    }
    if (isClosingFence(line, fence)) {
      fence = ''
      continue
    }
    output.push(line)
  }

  return output.join('\n')
}

const INDENTED_CODE_LINE = /^(?: {4}| {0,3}\t)/
const MATH_BLOCK_PREFIX = /^(?: {0,3}>[ \t]?)*[ \t]*/
const MARKDOWN_MATH_PROTECTED_PARTS = /<(?:pre|code)\b[^>]*>.*?<\/(?:pre|code)\s*>|`+[^`]*`+|\]\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\)|\[[^\]]+\]:[ \t]*[^\r\n]*|<\/?[A-Za-z][^>]*>|https?:\/\/[^\s<>]+/gi

/** 展示归一化共用代码保护规则，容器逐层读取，避免嵌套引用正则回溯。 */
function createMarkdownCodeGuard() {
  let fence = ''
  let fenceQuotes = 0
  let quoteDepth = 0
  let listIndent = 0
  let htmlCode: RegExp | null = null
  return {
    get inBlock() { return Boolean(fence || htmlCode) },
    isCodeLine(line: string) {
      if (htmlCode) {
        if (htmlCode.test(line)) htmlCode = null
        return true
      }
      if (fence) {
        const quote = /[ \t]*>[ \t]?/y
        let offset = 0
        let depth = 0
        while (depth < fenceQuotes && quote.exec(line)) { offset = quote.lastIndex; depth += 1 }
        // 引用容器结束时，其未闭合代码块也结束，不能吞掉引用外的正文。
        if (depth === fenceQuotes) {
          const body = line.slice(offset)
          const indent = /^[ \t]*/.exec(body)?.[0].length ?? 0
          if (isClosingFence(body.slice(Math.min(indent, listIndent)), fence)) fence = ''
          return true
        }
        fence = ''
      }
      // 沿用剪贴板的逐层容器识别；列表续行只扣掉列表自身缩进，余下四空格才是代码。
      const container = /[ \t]*(?:>[ \t]?|(?:[-+*]|\d+[.)])[ \t]+)/y
      let offset = 0
      let depth = 0
      let currentListIndent = 0
      let quoteEnd = 0
      for (let match = container.exec(line); match; match = container.exec(line)) {
        const leading = /^[ \t]*/.exec(match[0])?.[0].length ?? 0
        if (INDENTED_CODE_LINE.test(match[0].slice(Math.min(leading, listIndent)))) break
        offset = container.lastIndex
        if (match[0].trimStart().startsWith('>')) { depth += 1; quoteEnd = offset }
        else currentListIndent = offset - quoteEnd
      }
      if (depth !== quoteDepth) listIndent = 0
      quoteDepth = depth
      let body = line.slice(offset)
      if (currentListIndent) listIndent = currentListIndent
      else {
        const indent = /^[ \t]*/.exec(body)?.[0].length ?? 0
        if (body.trim() && indent < listIndent) listIndent = 0
        body = body.slice(Math.min(indent, listIndent))
      }
      const opening = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/.exec(body)
      if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
        fence = opening[1]
        fenceQuotes = depth
        return true
      }
      const rawCode = /<(pre|code)\b[^>]*>/i.exec(body.replace(/`+[^`]*`+/g, ''))?.[1]
      if (rawCode) {
        const closing = new RegExp(`</${rawCode}\\s*>`, 'i')
        if (!closing.test(body)) { htmlCode = closing; return true }
      }
      return INDENTED_CODE_LINE.test(body)
    },
  }
}

export function normalizeMathDelimiters(text: string) {
  const wrappedEnvironments = wrapMultilineMathEnvironments(String(text ?? ''))
  const lines = wrappedEnvironments.split('\n')
  const codeGuard = createMarkdownCodeGuard()
  let displayMath = false
  return lines.map((line) => {
    if (!displayMath && codeGuard.isCodeLine(line)) return line
    const prefix = MATH_BLOCK_PREFIX.exec(line)?.[0] ?? ''
    const content = line.slice(prefix.length)
    const completeDisplayMath = /^\\\[([\s\S]*)\\\]\s*$/.exec(content)
    if (completeDisplayMath) return `${prefix}$$\n${prefix}${completeDisplayMath[1]}\n${prefix}$$`
    if (/^\\\[\s*$/.test(content)) {
      displayMath = true
      return `${prefix}$$`
    }
    if (/^\\\]\s*$/.test(content)) {
      displayMath = false
      return `${prefix}$$`
    }
    if (/^\$\$\s*$/.test(content)) {
      displayMath = !displayMath
      return line
    }
    // 已在 $$ 块内的行交给 remark-math，不再二次加壳，避免把 \frac 再包成 $...$。
    if (displayMath) return line
    return normalizeMarkdownLineMath(line)
  }).join('\n')
}

/** 公式修复只处理可见文字；图片/链接地址、HTML 属性与代码保持原文，避免破坏百分号编码。 */
function normalizeMarkdownLineMath(line: string) {
  if (/^[ \t]{0,3}\[[^\]]+\]:[ \t]*/.test(line)) return line
  const normalizeText = (text: string) => wrapBareMath(normalizeInlineMathDelimiters(recoverUnicodeMathLine(text)))
  let result = ''
  let offset = 0
  for (const match of line.matchAll(MARKDOWN_MATH_PROTECTED_PARTS)) {
    result += normalizeText(line.slice(offset, match.index)) + match[0]
    offset = match.index + match[0].length
  }
  return promoteStandaloneDisplayMath(result + normalizeText(line.slice(offset)))
}

const DISPLAY_MATH_ENV_PATTERN = /\\begin\{(align\*?|aligned|cases|gather\*?|multline\*?|pmatrix|bmatrix|vmatrix|Vmatrix|matrix|smallmatrix|array)\}/

function wrapMultilineMathEnvironments(text: string) {
  const lines = text.split('\n')
  const output: string[] = []
  const missingClosers = new Set<string>()
  const codeGuard = createMarkdownCodeGuard()
  let displayMath = false
  for (let index = 0; index < lines.length;) {
    const line = lines[index] ?? ''
    if (!displayMath && codeGuard.isCodeLine(line)) {
      output.push(line)
      index += 1
      continue
    }
    const prefix = MATH_BLOCK_PREFIX.exec(line)?.[0] ?? ''
    const content = line.slice(prefix.length)
    if (/^(?:\$\$|\\\[|\\\])\s*$/.test(content)) {
      displayMath = !displayMath
      output.push(line)
      index += 1
      continue
    }
    if (displayMath) {
      output.push(line)
      index += 1
      continue
    }
    // 合并表格中的 HTML code 也承载公式源码，不能把它所在整行表格再次包成数学块。
    const envMatch = DISPLAY_MATH_ENV_PATTERN.exec(line.replace(MARKDOWN_MATH_PROTECTED_PARTS, ''))
    if (!envMatch || /\$\$/.test(line)) {
      output.push(line)
      index += 1
      continue
    }
    const closer = `\\end{${envMatch[1]}}`
    // 已确认后文没有闭合符的环境不再逐行重扫；源文在本次归一化中保持不变。
    if (missingClosers.has(closer)) {
      output.push(line)
      index += 1
      continue
    }
    let end = index
    while (end < lines.length && !lines[end]?.includes(closer)) end += 1
    if (end >= lines.length) {
      missingClosers.add(closer)
      output.push(line)
      index += 1
      continue
    }
    const block = lines.slice(index, end + 1).join('\n')
    output.push(`${prefix}$$\n${block}\n${prefix}$$`)
    index = end + 1
  }
  return output.join('\n')
}

function recoverUnicodeMathLine(line: string) {
  if (!hasUnicodeMathSignal(line) && !/[×÷·±≤≥≠≈]/.test(line)) return line
  if (/\$|\\\[|\\\(/.test(line)) return line
  return unicodeMathToTex(line)
}

const HARD_WRAP_MIN_ASCII = 56
const HARD_WRAP_MIN_CJK = 28
const BLOCK_LINE_PATTERN = /^\s{0,3}(?:#{1,6}\s|>\s|(?:[-*+]|\d+[.)])\s|\||`{3,}|~{3,}|\$\$|\\\[|\\\])/
const SENTENCE_END_PATTERN = /(?:[。！？.!?…：:；;]|”|』|」)\s*$/

/** 展示前的归一化。分段之后按段调用，避免 8MB 源文在首屏前连扫多趟。 */
export function prepareMarkdownDisplaySource(source: string, renderMermaid = false) {
  const text = String(source ?? '')
  const mermaidWrapped = renderMermaid && isStandaloneMermaidSource(text)
    ? `\`\`\`mermaid\n${text.trim()}\n\`\`\``
    : text
  return normalizeMathDelimiters(unwrapHardWrappedMarkdown(normalizeNestedMarkdownFences(mermaidWrapped)))
}

/** 把 ChatGPT 一类 80 列硬换行拼回段落，不改代码围栏、公式块和列表。 */
export function unwrapHardWrappedMarkdown(text: string) {
  const lines = String(text ?? '').split('\n')
  const output: string[] = []
  const codeGuard = createMarkdownCodeGuard()
  let displayMath = false
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (!displayMath && codeGuard.isCodeLine(line)) {
      output.push(line)
      continue
    }
    const mathContent = line.slice(MATH_BLOCK_PREFIX.exec(line)?.[0].length ?? 0)
    if (/^(?:\$\$|\\\[|\\\])\s*$/.test(mathContent)) {
      displayMath = !displayMath
      output.push(line)
      continue
    }
    if (displayMath) {
      output.push(line)
      continue
    }
    // 只统计每条原始行；长段落的长度、汉字占比和小写信号累计维护，最后再一次拼接。
    const parts: string[] = []
    let tail = line
    const metrics = hardWrapLineMetrics(line)
    let canJoin = Boolean(line.trim()) && !BLOCK_LINE_PATTERN.test(line) && !hasChineseOutlineSignal(line)
    let outlinePrefix = hardWrapOutlinePrefix(line)
    while (canJoin && index + 1 < lines.length && shouldJoinHardWrappedLines(tail, lines[index + 1], metrics)) {
      const next = lines[++index].trimStart()
      const joiner = /[\u3400-\u9fff]$/.test(tail.trimEnd()) && /^[\u3400-\u9fff]/.test(next) ? '' : ' '
      parts.push(tail.trimEnd(), joiner)
      const nextMetrics = hardWrapLineMetrics(next)
      metrics.length += joiner.length + nextMetrics.length
      metrics.cjkCount += nextMetrics.cjkCount
      metrics.hasLowercase ||= nextMetrics.hasLowercase
      if (outlinePrefix) {
        const prefix = outlinePrefix + joiner + next
        canJoin = !hasChineseOutlineSignal(prefix)
        outlinePrefix = hardWrapOutlinePrefix(prefix)
      }
      tail = next
    }
    if (parts.length) {
      parts.push(tail)
      output.push(parts.join(''))
    } else output.push(line)
  }
  return output.join('\n')
}

function hardWrapLineMetrics(line: string) {
  const trimmed = line.trimEnd()
  return { length: trimmed.length, cjkCount: (trimmed.match(/[\u3400-\u9fff]/g) ?? []).length, hasLowercase: /[a-z]/.test(trimmed) }
}

// 大纲头可能跨硬换行形成（“第一…一” + “章”）；仅保留等价前缀状态，避免重扫整段数字。
function hardWrapOutlinePrefix(line: string) {
  const trimmed = line.trimEnd()
  const chapter = /^\s*第([一二三四五六七八九十百千\d]*)$/.exec(trimmed)
  if (chapter) return chapter[1] ? '第一' : '第'
  const parenthesized = /^\s*（([一二三四五六七八九十]*)$/.exec(trimmed)
  if (parenthesized) return parenthesized[1] ? '（一' : '（'
  return /^\s*[一二三四五六七八九十百千]+$/.test(trimmed) ? '一' : ''
}

function shouldJoinHardWrappedLines(tail: string, next: string, metrics: ReturnType<typeof hardWrapLineMetrics>) {
  if (!next.trim() || INDENTED_CODE_LINE.test(next) || BLOCK_LINE_PATTERN.test(next) || hasChineseOutlineSignal(next)) return false
  if (SENTENCE_END_PATTERN.test(tail) || / {2}$/.test(tail)) return false
  const cjkHeavy = metrics.cjkCount >= metrics.length / 2
  if (metrics.length < (cjkHeavy ? HARD_WRAP_MIN_CJK : HARD_WRAP_MIN_ASCII)) return false
  if (/^[A-Z]/.test(next.trimStart()) && metrics.hasLowercase) return false
  return true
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
type MathLineScan = { failedEquationUntil: number }

function wrapBareMath(line: string) {
  const scan: MathLineScan = { failedEquationUntil: 0 }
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
      const span = readWrappableMathSpan(line, index, scan)
      if (span) {
        result += `$${span.text}$`
        index += span.rawLength
        continue
      }
      // 连续中文/数字的首字符已尝试同一标识符或数值尾部；失败后其余后缀也不会形成新公式。
      const code = line.charCodeAt(index)
      if (isCjk(code) || isDigit(code)) {
        const start = index++
        const sameKind = isCjk(code) ? isCjk : isDigit
        while (index < line.length && sameKind(line.charCodeAt(index))) index += 1
        result += line.slice(start, index)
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
  return `${indent}$$\n${indent}${inner}\n${indent}$$`
}

function readWrappableMathSpan(line: string, start: number, scan: MathLineScan) {
  const end = readEquationSpan(line, start, scan) ?? readParenMathSpan(line, start) ?? readBraceOverSpan(line, start) ?? readMathExpression(line, start)
  if (end == null || end <= start) return null
  return {
    rawLength: end - start,
    text: canonicalizeMathSpan(line.slice(start, end)),
  }
}

function readEquationSpan(line: string, start: number, scan: MathLineScan) {
  if (start < scan.failedEquationUntil) return null
  const identEnd = readEquationIdent(line, start)
  if (identEnd < 0) return null
  const index = skipSpaces(line, identEnd)
  const end = line[index] === '=' ? readMathExpression(line, skipSpaces(line, index + 1)) : null
  if (end == null) {
    // 混合中文/数字前缀的每个后缀都指向同一等号与右值；只缓存等式失败，不跳过后续独立数字公式。
    let prefixEnd = start
    while (prefixEnd < identEnd && (isCjk(line.charCodeAt(prefixEnd)) || isDigit(line.charCodeAt(prefixEnd)))) prefixEnd += 1
    scan.failedEquationUntil = prefixEnd
  }
  return end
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
  const close = line[start] === '(' ? ')' : line[start] === '（' ? '）' : ''
  if (!close) return null
  const inner = readMathExpression(line, start + 1)
  if (inner == null || inner <= start + 1 || line[inner] !== close) return null
  return inner + 1
}

function readBraceOverSpan(line: string, start: number) {
  if (line[start] !== '{') return null
  const end = readBalanced(line, start)
  if (end < 0) return null
  const inner = line.slice(start, end)
  return /\\(?:over|choose)(?![A-Za-z])/.test(inner) ? end : null
}

function readMathExpression(line: string, start: number) {
  const first = readMathAtomInfo(line, start)
  if (first.end < 0) return null
  let index = first.end
  let hasAnchor = first.anchor
  for (;;) {
    const next = readMathContinuation(line, index, hasAnchor)
    if (!next) break
    hasAnchor = hasAnchor || next.anchor
    index = next.end
  }
  return hasAnchor ? index : null
}

function readMathContinuation(line: string, index: number, hasAnchor: boolean) {
  const spaced = skipSpaces(line, index)
  const operatorEnd = readInfixOperator(line, spaced)
  if (operatorEnd > spaced) {
    const after = skipSpaces(line, operatorEnd)
    const atom = readMathAtomInfo(line, after)
    if (atom.end < 0) return null
    // 普通 1+1=2 不能当公式；只有已经有下标/命令，或中间是 \times 这类算符，才加壳。
    return { end: atom.end, anchor: atom.anchor || isLatexInfixOperator(line, spaced) }
  }
  const percentEnd = readPercent(line, spaced)
  if (percentEnd > spaced) return { end: percentEnd, anchor: true }
  const atomIndex = spaced === index ? index : spaced
  const atom = readMathAtomInfo(line, atomIndex)
  if (atom.end < 0) return null
  if (spaced > index && !atom.anchor && !hasAnchor) return null
  return { end: atom.end, anchor: atom.anchor }
}

function readMathAtomInfo(line: string, index: number): { end: number, anchor: boolean } {
  if (index >= line.length) return { end: -1, anchor: false }
  const command = readLatexCommand(line, index)
  if (command > index) return { end: command, anchor: true }
  const cluster = readSubscriptCluster(line, index)
  if (cluster > index) return { end: cluster, anchor: true }
  const differential = readDifferential(line, index)
  if (differential > index) return { end: differential, anchor: true }
  const number = readNumber(line, index)
  if (number > index) return { end: number, anchor: false }
  const close = line[index] === '(' ? ')' : line[index] === '（' ? '）' : ''
  if (close) {
    const inner = readMathExpression(line, index + 1)
    if (inner != null && inner > index + 1 && line[inner] === close) return { end: inner + 1, anchor: true }
  }
  if (isIsolatedLetter(line, index)) return { end: index + 1, anchor: false }
  return { end: -1, anchor: false }
}

function readInfixOperator(line: string, index: number) {
  if (index >= line.length) return -1
  if ('+-×·*/=±≠≤≥÷^'.includes(line[index])) return index + 1
  const command = readLatexCommand(line, index)
  if (command <= index) return -1
  return MATH_INFIX_COMMAND_NAME_SET.has(latexCommandName(line, index)) ? command : -1
}

function isLatexInfixOperator(line: string, index: number) {
  if ('×·±≠≤≥÷'.includes(line[index])) return true
  const command = readLatexCommand(line, index)
  return command > index && MATH_INFIX_COMMAND_NAME_SET.has(latexCommandName(line, index))
}

function readLatexCommand(line: string, start: number) {
  let index = start
  let hasSlash = false
  if (line[index] === '\\') {
    hasSlash = true
    index += 1
    // Markdown 里 \\frac 是转义后的 \frac，两个反斜杠只保留一个命令入口。
    if (line[index] === '\\' && isAsciiLetter(line.charCodeAt(index + 1))) index += 1
  } else if (start > 0 && line[start - 1] === '\\') {
    return -1
  }
  let nameEnd = index
  while (nameEnd < line.length && isAsciiLetter(line.charCodeAt(nameEnd))) {
    // 名称超过白名单上限便不可能匹配，避免普通长单词在每个字符处都扫描剩余全文。
    if (nameEnd - index >= MAX_MATH_COMMAND_NAME_LENGTH) return -1
    nameEnd += 1
  }
  if (nameEnd === index) return -1
  const name = line.slice(index, nameEnd)
  if (hasSlash ? !MATH_COMMAND_NAME_SET.has(name) : !BARE_MATH_COMMAND_NAME_SET.has(name)) return -1
  index = nameEnd
  if (!hasSlash) {
    const spaced = skipSpaces(line, index)
    if (line[spaced] !== '{') return -1
  }
  if (name === 'begin') return readBeginEndCommand(line, index)
  if (name === 'left' || name === 'right') return readLeftRightTail(line, index)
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

function readLeftRightTail(line: string, afterName: number) {
  const index = skipSpaces(line, afterName)
  if (index >= line.length) return -1
  if (line[index] === '\\') {
    let end = index + 1
    while (end < line.length && isAsciiLetter(line.charCodeAt(end))) end += 1
    return end === index + 1 ? end + 1 : end
  }
  return index + 1
}

function latexCommandName(line: string, start: number) {
  let index = start
  if (line[index] !== '\\') return ''
  index += 1
  if (line[index] === '\\' && isAsciiLetter(line.charCodeAt(index + 1))) index += 1
  const nameEnd = index
  let end = nameEnd
  while (end < line.length && isAsciiLetter(line.charCodeAt(end))) end += 1
  return line.slice(nameEnd, end)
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
  while (index < line.length && isAsciiLetter(line.charCodeAt(index))) {
    const afterScripts = readScripts(line, index + 1)
    if (afterScripts <= index + 1) break
    index = afterScripts
    parts += 1
  }
  if (parts === 0) return -1
  if (index < line.length && isAlnum(line.charCodeAt(index))) return -1
  return index
}

function readScripts(line: string, start: number) {
  let index = start
  let found = false
  while (index < line.length && (line[index] === '_' || line[index] === '^')) {
    const scriptEnd = readScriptAtom(line, index + 1)
    if (scriptEnd < 0) break
    index = scriptEnd
    found = true
  }
  return found ? index : start
}

function readScriptAtom(line: string, start: number) {
  if (line[start] === '{') return readBalanced(line, start)
  if (isDigit(line.charCodeAt(start))) {
    let index = start + 1
    while (index < line.length && isDigit(line.charCodeAt(index))) index += 1
    return index
  }
  if (isAsciiLetter(line.charCodeAt(start)) && !isAlnum(line.charCodeAt(start + 1))) return start + 1
  return -1
}

function canonicalizeMathSpan(span: string) {
  let result = restoreLatexCommandSlashes(span)
  result = result.replace(/\\(\\[A-Za-z])/g, '$1')
  result = result.replace(/(^|[^\\])%/g, '$1\\%')
  return result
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

const LATEX_TITLE_SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', theta: 'θ',
  lambda: 'λ', pi: 'π', sigma: 'σ', omega: 'ω', infty: '∞',
  sum: 'Σ', prod: 'Π', int: '∫', lim: 'lim',
  over: '/', left: '', right: '',
}

function readableMathTitle(text: string) {
  let value = text.replace(/\$\$/g, ' ').replace(/\$/g, '')
  value = value.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
  value = value.replace(/\\(?:boxed|text|mathrm|mathbf|mathit|overline|underline|vec|hat|sqrt|mathbb|mathcal)\s*\{([^{}]*)\}/g, '$1')
  value = value
    .replace(/\\times(?![A-Za-z])/g, '×')
    .replace(/\\cdot(?![A-Za-z])/g, '·')
    .replace(/\\(?:neq|ne)(?![A-Za-z])/g, '≠')
    .replace(/\\(?:leq|le)(?![A-Za-z])/g, '≤')
    .replace(/\\(?:geq|ge)(?![A-Za-z])/g, '≥')
    .replace(/\\pm(?![A-Za-z])/g, '±')
    .replace(/\\div(?![A-Za-z])/g, '÷')
    .replace(/\\over(?![A-Za-z])/g, '/')
    .replace(/\\%/g, '%')
  value = value.replace(/\\([A-Za-z]+)/g, (match, name: string) => Object.hasOwn(LATEX_TITLE_SYMBOLS, name)
    ? LATEX_TITLE_SYMBOLS[name]
    : MATH_COMMAND_NAME_SET.has(name) ? '' : match)
  value = value.replace(/\{([^{}]+)\}/g, '$1')
  for (let pass = 0; pass < 4; pass += 1) {
    const next = value
      .replace(/(?<![A-Za-z0-9])([A-Za-z])_(\d+)/g, (_match, letter: string, digits: string) => `${letter}${mapScriptDigits(digits, SUBSCRIPT_DIGIT_TABLE)}`)
      .replace(/(?<![A-Za-z0-9])([A-Za-z])\^(\d+)/g, (_match, letter: string, digits: string) => `${letter}${mapScriptDigits(digits, SUPERSCRIPT_DIGIT_TABLE)}`)
    if (next === value) break
    value = next
  }
  return value.replace(/\s+/g, ' ').trim()
}

function mapScriptDigits(digits: string, table: string) {
  return [...digits].map((digit) => table[Number(digit)] ?? digit).join('')
}

function readNumber(line: string, index: number) {
  if (!isDigit(line.charCodeAt(index))) return -1
  let cursor = index + 1
  while (cursor < line.length && isDigit(line.charCodeAt(cursor))) cursor += 1
  if (line[cursor] === '.' && isDigit(line.charCodeAt(cursor + 1))) {
    cursor += 1
    while (cursor < line.length && isDigit(line.charCodeAt(cursor))) cursor += 1
  }
  return cursor
}

function readPercent(line: string, index: number) {
  if (line[index] === '%') return index + 1
  if (line[index] === '\\' && line[index + 1] === '%') return index + 2
  return -1
}

function readDifferential(line: string, start: number) {
  if (line[start] !== 'd') return -1
  if (start > 0 && isAlnum(line.charCodeAt(start - 1))) return -1
  if (!isAsciiLetter(line.charCodeAt(start + 1)) || isAlnum(line.charCodeAt(start + 2))) return -1
  return start + 2
}

function isIsolatedLetter(line: string, index: number) {
  return isAsciiLetter(line.charCodeAt(index)) && !isAlnum(line.charCodeAt(index - 1)) && !isAlnum(line.charCodeAt(index + 1))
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
  const candidate = /^ {0,3}(`+|~+)[ \t]*\r?$/.exec(line)?.[1] ?? ''
  return candidate.length >= openingFence.length &&
    candidate.split('').every((character) => character === marker)
}
