import { hasChineseOutlineSignal, hasMathSignal, hasMermaidSignal, isStandaloneMermaidSource, normalizeMathDelimiters, unwrapHardWrappedMarkdown } from './markdownUtils'

export { hasChineseOutlineSignal }

const INVISIBLE_MARKDOWN_NOISE = /[\u200B\u200C\u200D\u200E\u200F\u2060\uFEFF\u00AD]/g
const MARKDOWN_LOOKING_PATTERN = /(?:^|\n)\s{0,3}(?:#{1,6}\s+\S|```|>\s+\S|\|.+\||[-*+]\s+\[[ xX]\]|[-*+]\s+\S|\d+[.)]\s+\S)/

export function looksLikeAuthoredMarkdown(text: string) {
  const source = String(text ?? '')
  if (!source.trim()) return false
  return MARKDOWN_LOOKING_PATTERN.test(source) ||
    hasMathSignal(source) ||
    hasMermaidSignal(source) ||
    /(?:\*\*|__|~~)[^\n]+?(?:\*\*|__|~~)/.test(source) ||
    /!\[[^\]]*\]\([^)]+\)/.test(source)
}

export function looksLikeLectureDocument(text: string) {
  const source = String(text ?? '')
  if (hasChineseOutlineSignal(source) || looksLikeAuthoredMarkdown(source)) return true
  const lines = source.split(/\r\n|\r|\n/).filter((line) => line.trim())
  const substantial = lines.filter((line) => line.trim().length >= 16)
  return substantial.length >= 3 && source.trim().length >= 120
}

export function stripInvisibleMarkdownNoise(text: string) {
  return String(text ?? '')
    .replace(INVISIBLE_MARKDOWN_NOISE, '')
    .replace(/\u00A0/g, ' ')
}

export function markdownFidelityScore(text: string) {
  const source = String(text ?? '')
  if (!source.trim()) return 0
  let score = 0
  if (/(^|\n)#{1,6} /.test(source)) score += 8
  if (/\$\$|\\\(|\\\[/.test(source)) score += 12
  score += Math.min(12, (source.match(/(^|[^\\])\$[^$\n]+\$/g) ?? []).length * 2)
  if (/```/.test(source)) score += 8
  if (/(^|\n)\s*[-*+] /.test(source)) score += 4
  if (/(^|\n)\s*\d+[.)] /.test(source)) score += 3
  if (/\|.+\|/.test(source)) score += 4
  if (/\*\*[^*\n]+\*\*/.test(source)) score += 3
  if (hasChineseOutlineSignal(source)) score += 6
  if (/<span class="(?:katex-html|MathJax)|flattened duplicate/i.test(source)) score -= 24
  if (/^\d+\s+\S/m.test(source) && /```/.test(source)) score -= 6
  score -= Math.min(8, (source.match(/\n{3,}/g) ?? []).length)
  return score
}

export function chooseConvertedClipboardText(htmlText: string, plainText: string, htmlMathCount = 0) {
  const htmlNormalized = finalizePastedMarkdown(htmlText)
  const plainNormalized = finalizePastedMarkdown(plainText)
  const htmlScore = markdownFidelityScore(htmlNormalized) + Math.max(0, htmlMathCount) * 8
  const plainScore = markdownFidelityScore(plainNormalized)
  // ChatGPT「复制」按钮的 text/plain 经常已经是干净 Markdown；全选网页则 HTML 更完整。
  if (plainNormalized && plainScore >= htmlScore && (plainScore >= 8 || looksLikeAuthoredMarkdown(plainNormalized))) {
    return { text: plainNormalized, usedHtml: false }
  }
  if (htmlNormalized.trim()) return { text: htmlNormalized, usedHtml: true }
  return { text: plainNormalized, usedHtml: false }
}

export function finalizePastedMarkdown(text: string) {
  const cleaned = collapseLooseListMarkdown(
    unwrapHardWrappedMarkdown(
      promoteMermaidFences(
        convertTaskListEmoji(
          wrapTikzAsCode(
            stripInvisibleMarkdownNoise(String(text ?? '')),
          ),
        ),
      ),
    ),
  )
    .replace(/^(\s*[-+*])\s{2,}/gm, '$1 ')
  return normalizeMathDelimiters(cleaned)
}

export function collapseLooseListMarkdown(text: string) {
  return String(text ?? '')
    .replace(/^(\s*(?:[-*+]|\d+[.)])\s+\S[^\n]*)\n\n+(?=\s*(?:[-*+]|\d+[.)])\s+)/gm, '$1\n')
    .replace(/\n{3,}/g, '\n\n')
}

function convertTaskListEmoji(text: string) {
  return text
    .replace(/^(\s*[-*+]\s+)(?:✅|☑️|✔|☒)\s+/gm, '$1[x] ')
    .replace(/^(\s*[-*+]\s+)(?:☐|⬜|□)\s+/gm, '$1[ ] ')
}

function wrapTikzAsCode(text: string) {
  return text.replace(/\\begin\{tikzpicture\}([\s\S]*?)\\end\{tikzpicture\}/g, (_match, body: string) => (
    `\n\n\`\`\`tikz\n\\begin{tikzpicture}${body}\\end{tikzpicture}\n\`\`\`\n\n`
  ))
}

function promoteMermaidFences(text: string) {
  return text.replace(/(^|\n)(```|~~~)([^\n]*)\n([\s\S]*?)\n\2/g, (match, prefix: string, fence: string, info: string, body: string) => {
    if (/\b(?:mermaid|mmd)\b/i.test(info) || !isStandaloneMermaidSource(body)) return match
    return `${prefix}${fence}mermaid\n${body}\n${fence}`
  })
}
