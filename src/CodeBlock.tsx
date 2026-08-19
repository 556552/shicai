import { Check, ChevronDown, ChevronUp, Copy, WrapText } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from 'shiki/core'
import {
  codeLineNumbers,
  codeThemeForColorScheme,
  normalizeCodeLanguage,
  normalizeCodeSource,
  preferredDarkColorSchemeSnapshot,
  subscribePreferredColorScheme,
  writeCodeBlockClipboardText,
} from './codeBlockUtils'
import { measureDisplayTask } from './displayTelemetry'
import { NativeButton } from './ui/NativeButton'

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
  const lineNumbers = useMemo(() => codeLineNumbers(normalizedSource), [normalizedSource])
  // diff 走自己的逐行渲染而不是语法高亮：需要的是行级增删着色，Shiki 的 token 着色反而看不出结构。
  const isDiff = DIFF_LANGUAGES.has(displayLanguage)
  const diffLines = useMemo(
    () => isDiff ? normalizedSource.split('\n').map((line) => ({ kind: diffLineKind(line), text: line })) : [],
    [isDiff, normalizedSource],
  )
  const shouldHighlight = highlightCode && !isDiff && normalizedSource.length <= maxHighlightChars
  const shikiTheme = codeThemeForColorScheme(usePreferredDarkColorScheme())
  const highlightKey = useMemo(
    () => [shikiTheme, displayLanguage || 'text', normalizedSource].join('\u0000'),
    [displayLanguage, normalizedSource, shikiTheme],
  )
  const [highlight, setHighlight] = useState<HighlightState | null>(null)
  const activeHighlight = shouldHighlight && highlight?.key === highlightKey ? highlight : null
  const [copied, setCopied] = useState(false)
  const [softWrap, setSoftWrap] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const collapsible = lineNumbers.length > CODE_COLLAPSE_MIN_LINES
  const collapsed = collapsible && !expanded

  useEffect(() => {
    if (!shouldHighlight) return
    let cancelled = false

    void highlightCodeSource(normalizedSource, displayLanguage || 'text', shikiTheme)
      .then((html) => {
        // html 为 null 表示语言不在高亮白名单内，保持纯文本回退展示
        if (!cancelled && html !== null) setHighlight({ key: highlightKey, status: 'highlighted', html })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [displayLanguage, highlightKey, normalizedSource, shouldHighlight, shikiTheme])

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
            <NativeButton
              className="display-code-copy"
              type="button"
              aria-label={softWrap ? '关闭自动换行' : '自动换行'}
              aria-pressed={softWrap}
              title={softWrap ? '关闭自动换行' : '自动换行，长行不再横向滚动'}
              onClick={() => setSoftWrap((current) => !current)}
            >
              <WrapText size={14} aria-hidden="true" />
            </NativeButton>
            <NativeButton
              className="display-code-copy"
              type="button"
              aria-label={copied ? '已复制代码' : '复制代码'}
              title={copied ? '已复制代码' : '复制代码'}
              onClick={copyCode}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </NativeButton>
          </span>
        </figcaption>
      ) : null}
      <div className="display-code-body" style={bodyStyle}>
        {showLineNumbers && !softWrap ? (
          <ol className="display-code-lines" aria-hidden="true">
            {lineNumbers.map(
              (line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        ) : null}
        {isDiff ? (
          <pre className="display-code-plain display-code-diff"><code>{diffLines.map((line, index) => (
            <span className={`display-code-diff-line kind-${line.kind}`} key={index}>{line.text}{'\n'}</span>
          ))}</code></pre>
        ) : activeHighlight ? (
          <div className="display-code-html" dangerouslySetInnerHTML={{ __html: activeHighlight.html }} />
        ) : (
          <pre className="display-code-plain"><code>{normalizedSource}</code></pre>
        )}
      </div>
      {collapsible ? (
        <NativeButton
          className="display-code-expand"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          <span>{expanded ? '收起代码' : `展开全部 ${lineNumbers.length} 行`}</span>
        </NativeButton>
      ) : null}
    </figure>
  )
}

function usePreferredDarkColorScheme() {
  return useSyncExternalStore(subscribePreferredColorScheme, preferredDarkColorSchemeSnapshot, () => false)
}

// —— Shiki 按需加载配置 ——
// 语言白名单：规范 id → 细粒度语法包 loader。只有白名单内的语言会加载语法并高亮，
// 其余语言保持纯文本回退展示；需要支持新语言时在此表追加条目即可。
const SHIKI_LANGUAGE_LOADERS: Record<string, () => Promise<{ default: LanguageRegistration[] }>> = {
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  css: () => import('@shikijs/langs/css'),
  diff: () => import('@shikijs/langs/diff'),
  go: () => import('@shikijs/langs/go'),
  html: () => import('@shikijs/langs/html'),
  java: () => import('@shikijs/langs/java'),
  javascript: () => import('@shikijs/langs/javascript'),
  json: () => import('@shikijs/langs/json'),
  jsx: () => import('@shikijs/langs/jsx'),
  markdown: () => import('@shikijs/langs/markdown'),
  python: () => import('@shikijs/langs/python'),
  rust: () => import('@shikijs/langs/rust'),
  shellscript: () => import('@shikijs/langs/shellscript'),
  sql: () => import('@shikijs/langs/sql'),
  tsx: () => import('@shikijs/langs/tsx'),
  typescript: () => import('@shikijs/langs/typescript'),
  xml: () => import('@shikijs/langs/xml'),
  yaml: () => import('@shikijs/langs/yaml'),
}

// 别名 → 白名单规范 id，与各语法包自带的 aliases 元数据一致，保持旧全量入口的别名解析行为
const SHIKI_LANGUAGE_ALIASES: Record<string, string> = {
  bash: 'shellscript',
  'c#': 'csharp',
  'c++': 'cpp',
  cjs: 'javascript',
  cs: 'csharp',
  cts: 'typescript',
  js: 'javascript',
  md: 'markdown',
  mjs: 'javascript',
  mts: 'typescript',
  py: 'python',
  rs: 'rust',
  sh: 'shellscript',
  shell: 'shellscript',
  ts: 'typescript',
  yml: 'yaml',
  zsh: 'shellscript',
}

// 主题白名单：与 codeThemeForColorScheme 的取值对应的细粒度主题包 loader
const SHIKI_THEME_LOADERS: Record<string, () => Promise<{ default: ThemeRegistration }>> = {
  'github-dark': () => import('@shikijs/themes/github-dark'),
  'github-light': () => import('@shikijs/themes/github-light'),
}

// shiki core 内置的纯文本特殊语言，无需加载语法包即可渲染
const SHIKI_PLAIN_LANGUAGES = new Set(['text', 'plain', 'plaintext', 'txt', 'ansi'])

// 单例 highlighter 与语言/主题加载缓存，跨组件实例共享避免重复请求
let shikiHighlighterPromise: Promise<HighlighterCore> | null = null
const shikiLanguageLoads = new Map<string, Promise<void>>()
const shikiThemeLoads = new Map<string, Promise<void>>()

// 创建细粒度 highlighter：JS 正则引擎替代 oniguruma wasm，语言与主题均按需加载
function acquireShikiHighlighter() {
  if (!shikiHighlighterPromise) {
    shikiHighlighterPromise = Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
      createHighlighterCore({ themes: [], langs: [], engine: createJavaScriptRegexEngine() }),
    )
    // 创建失败时清空缓存，后续渲染可重试
    shikiHighlighterPromise.catch(() => {
      shikiHighlighterPromise = null
    })
  }
  return shikiHighlighterPromise
}

// 将展示语言解析为可高亮的规范 id；不在白名单内时返回 null（走纯文本回退）
function resolveShikiLanguage(language: string) {
  if (SHIKI_PLAIN_LANGUAGES.has(language)) return language
  const canonical = SHIKI_LANGUAGE_ALIASES[language] ?? language
  return SHIKI_LANGUAGE_LOADERS[canonical] ? canonical : null
}

// 按需加载语言语法包，用 Promise 缓存去重并在失败后允许重试
function ensureShikiLanguage(highlighter: HighlighterCore, language: string) {
  if (SHIKI_PLAIN_LANGUAGES.has(language)) return Promise.resolve()
  let load = shikiLanguageLoads.get(language)
  if (!load) {
    load = highlighter.loadLanguage(SHIKI_LANGUAGE_LOADERS[language])
    load.catch(() => shikiLanguageLoads.delete(language))
    shikiLanguageLoads.set(language, load)
  }
  return load
}

// 按需加载高亮主题，同样带去重与失败重试
function ensureShikiTheme(highlighter: HighlighterCore, theme: string) {
  const loader = SHIKI_THEME_LOADERS[theme]
  if (!loader) return Promise.reject(new Error(`Unknown shiki theme: ${theme}`))
  let load = shikiThemeLoads.get(theme)
  if (!load) {
    load = highlighter.loadTheme(loader)
    load.catch(() => shikiThemeLoads.delete(theme))
    shikiThemeLoads.set(theme, load)
  }
  return load
}

// 高亮入口：白名单语言经细粒度 shiki core 渲染；白名单外返回 null 由调用方保持纯文本
async function highlightCodeSource(source: string, language: string, theme: ReturnType<typeof codeThemeForColorScheme>) {
  const resolvedLanguage = resolveShikiLanguage(language)
  if (!resolvedLanguage) return null
  return measureDisplayTask('code-highlight', () => runShikiHighlight(source, resolvedLanguage, theme))
}

async function runShikiHighlight(source: string, resolvedLanguage: string, theme: ReturnType<typeof codeThemeForColorScheme>) {
  const [highlighter, { default: DOMPurify }] = await Promise.all([
    acquireShikiHighlighter(),
    import('dompurify'),
  ])
  await Promise.all([
    ensureShikiTheme(highlighter, theme),
    ensureShikiLanguage(highlighter, resolvedLanguage),
  ])
  const html = highlighter.codeToHtml(source, {
    lang: resolvedLanguage,
    theme,
  })
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  })
}
