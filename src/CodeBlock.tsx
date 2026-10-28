import { Check, ChevronDown, ChevronUp, Copy, WrapText } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  codeLineNumbers,
  codeThemeForColorScheme,
  normalizeCodeLanguage,
  normalizeCodeSource,
  preferredDarkColorSchemeSnapshot,
  subscribePreferredColorScheme,
  writeCodeBlockClipboardText,
} from './codeBlockUtils'
import { highlightCodeSource } from './codeHighlightClient'
import { NativeButton } from './ui/NativeButton'
import { NativeTooltip } from './ui/NativeTooltip'
import { scrollableKeyDown } from './ui/scrollableKeyboard'

export type CodeBlockProps = {
  source: string
  language?: string
  highlightCode: boolean
  showLineNumbers: boolean
  showCodeHeader: boolean
  maxHighlightChars: number
}

type HighlightState =
  | { key: string; status: 'highlighted'; html: string }

const CODE_COPY_FEEDBACK_MS = 1400
// 超过这个行数才值得折叠：为十几行代码挂一个展开按钮，比让它直接铺开更碍事。
const CODE_COLLAPSE_MIN_LINES = 24
// 折叠后保留的行数，足够看出这段代码是什么。
const CODE_COLLAPSE_VISIBLE_LINES = 14
// 超长代码保留全文和行号，用纯文本承载内容，避免逐行装饰制造数万 DOM 节点。
const CODE_DECORATED_LINE_LIMIT = 2000
const DIFF_LANGUAGES = new Set(['diff', 'patch'])

/** diff 的每一行按首字符归类。diff 本身不需要语法高亮，需要的是「哪行加了、哪行删了」一眼可辨。 */
function diffLineKind(line: string) {
  if (line.startsWith('+++') || line.startsWith('---')) return 'meta'
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+')) return 'added'
  if (line.startsWith('-')) return 'removed'
  return 'context'
}

export function CodeBlock({
  source,
  language = '',
  highlightCode,
  showLineNumbers,
  showCodeHeader,
  maxHighlightChars,
}: CodeBlockProps) {
  const normalizedSource = useMemo(() => normalizeCodeSource(source), [source])
  const displayLanguage = useMemo(() => normalizeCodeLanguage(language), [language])
  const sourceLines = useMemo(() => normalizedSource.split('\n'), [normalizedSource])
  const [expanded, setExpanded] = useState(false)
  const collapsible = sourceLines.length > CODE_COLLAPSE_MIN_LINES
  const collapsed = collapsible && !expanded
  const displayedSource = useMemo(() => collapsed ? sourceLines.slice(0, CODE_COLLAPSE_VISIBLE_LINES).join('\n') : normalizedSource, [collapsed, normalizedSource, sourceLines])
  const lineNumbers = useMemo(() => codeLineNumbers(displayedSource), [displayedSource])
  const decorateLines = lineNumbers.length <= CODE_DECORATED_LINE_LIMIT
  // diff 走自己的逐行渲染而不是语法高亮：需要的是行级增删着色，Shiki 的 token 着色反而看不出结构。
  const isDiff = DIFF_LANGUAGES.has(displayLanguage)
  const diffLines = useMemo(
    () => isDiff && decorateLines ? displayedSource.split('\n').map((line) => ({ kind: diffLineKind(line), text: line })) : [],
    [decorateLines, displayedSource, isDiff],
  )
  const shouldHighlight = highlightCode && !isDiff && decorateLines && displayedSource.length <= maxHighlightChars
  const shikiTheme = codeThemeForColorScheme(usePreferredDarkColorScheme())
  const highlightKey = useMemo(
    () => [shikiTheme, displayLanguage || 'text', displayedSource].join('\u0000'),
    [displayLanguage, displayedSource, shikiTheme],
  )
  const [highlight, setHighlight] = useState<HighlightState | null>(null)
  const activeHighlight = shouldHighlight && highlight?.key === highlightKey ? highlight : null
  const [copied, setCopied] = useState(false)
  const [softWrap, setSoftWrap] = useState(false)

  useEffect(() => {
    if (!shouldHighlight) return
    let cancelled = false
    const controller = new AbortController()

    void highlightSanitizedCode(displayedSource, displayLanguage || 'text', shikiTheme, controller.signal)
      .then((html) => {
        // html 为 null 表示语言不在高亮白名单内，保持纯文本回退展示
        if (!cancelled && html !== null) setHighlight({ key: highlightKey, status: 'highlighted', html })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [displayLanguage, displayedSource, highlightKey, shouldHighlight, shikiTheme])

  useEffect(() => {
    if (!copied) return
    const timeout = window.setTimeout(() => setCopied(false), CODE_COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timeout)
  }, [copied])

  const copyCode = async () => {
    try {
      await writeCodeBlockClipboardText(normalizedSource)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  // 折叠高度按「保留行数 × 行高」算，因此和实际字号、阅读档位一起缩放，不会写死像素。
  const bodyStyle = collapsed
    ? { '--display-code-visible-lines': `${CODE_COLLAPSE_VISIBLE_LINES}` } as CSSProperties
    : undefined

  return (
    <figure
      className={[
        'display-code-block',
        // 软换行下行号无法与折行后的视觉行对齐，因此那时不显示行号列。
        showLineNumbers && !softWrap ? 'with-lines' : 'without-lines',
        shikiTheme === 'github-dark' ? 'theme-dark' : 'theme-light',
        activeHighlight ? 'highlighted' : 'plain',
        softWrap ? 'soft-wrap' : '',
        collapsed ? 'is-collapsed' : '',
        isDiff ? 'is-diff' : '',
      ].filter(Boolean).join(' ')}
    >
      {showCodeHeader ? (
        <figcaption className="display-code-header">
          <span className="display-code-language">{displayLanguage || 'text'}</span>
          <span className="display-code-tools">
            <NativeTooltip label={softWrap ? '关闭自动换行' : '自动换行，长行不再横向滚动'}>
              <NativeButton
                className="display-code-copy"
                type="button"
                aria-label={softWrap ? '关闭自动换行' : '自动换行'}
                aria-pressed={softWrap}
                onClick={() => setSoftWrap((current) => !current)}
              >
                <WrapText size={14} aria-hidden="true" />
              </NativeButton>
            </NativeTooltip>
            <NativeTooltip label={copied ? '已复制代码' : '复制代码'}>
              <NativeButton
                className="display-code-copy"
                type="button"
                aria-label={copied ? '已复制代码' : '复制代码'}
                onClick={copyCode}
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              </NativeButton>
            </NativeTooltip>
          </span>
        </figcaption>
      ) : null}
      {/* 可滚动代码区承接键盘焦点，行号、折叠和高亮共用同一滚动入口。 */}
      <div className="display-code-body" style={bodyStyle} role="region" aria-label={`${displayLanguage || 'text'} 代码内容`} tabIndex={0} onKeyDown={scrollableKeyDown}>
        {showLineNumbers && !softWrap ? (
          decorateLines ? <ol className="display-code-lines" aria-hidden="true">
            {lineNumbers.map(
              (line) => (
              <li key={line}>{line}</li>
            ))}
          </ol> : <div className="display-code-lines" style={{ whiteSpace: 'pre' }} aria-hidden="true">{lineNumbers.join('\n')}</div>
        ) : null}
        {isDiff && decorateLines ? (
          <pre className="display-code-plain display-code-diff"><code>{diffLines.map((line, index) => (
            <span className={`display-code-diff-line kind-${line.kind}`} key={index}>{line.text}{'\n'}</span>
          ))}</code></pre>
        ) : activeHighlight ? (
          <div className="display-code-html" dangerouslySetInnerHTML={{ __html: activeHighlight.html }} />
        ) : (
          <pre className="display-code-plain"><code>{displayedSource}</code></pre>
        )}
      </div>
      {/* 屏幕只挂载折叠片段；打印仍读取完整源码，避免截断长代码。 */}
      {collapsed ? <pre className="display-code-print display-code-plain" hidden><code>{normalizedSource}</code></pre> : null}
      {collapsible ? (
        <NativeButton
          className="display-code-expand"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          <span>{expanded ? '收起代码' : `展开全部 ${sourceLines.length} 行`}</span>
        </NativeButton>
      ) : null}
    </figure>
  )
}

function usePreferredDarkColorScheme() {
  return useSyncExternalStore(subscribePreferredColorScheme, preferredDarkColorSchemeSnapshot, () => false)
}

/**
 * 净化 Shiki 的产物。
 *
 * 高亮本身已经移到 Worker，这里只做净化——它需要 DOM，而且比高亮便宜得多。
 */
async function highlightSanitizedCode(source: string, language: string, theme: string, signal: AbortSignal) {
  const [html, { default: DOMPurify }] = await Promise.all([
    highlightCodeSource(source, language, theme, signal),
    import('dompurify'),
  ])
  if (html === null || signal.aborted) return null
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  })
}
