import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import './styles/apple-markdown.css'
import { CodeBlock } from './CodeBlock'
import { normalizeMarkdownConfig, type DisplayMarkdownConfig } from './displayEngine'
import { isStandaloneMermaidSource, normalizeMathDelimiters } from './markdownUtils'

type MarkdownDisplayProps = {
  source: string
  config?: DisplayMarkdownConfig | null
}

type MermaidState =
  | { key: string; status: 'rendering'; svg: string; error: string }
  | { key: string; status: 'rendered'; svg: string; error: string }
  | { key: string; status: 'failed'; svg: string; error: string }

type MermaidTheme = 'default' | 'dark'

const MERMAID_RENDER_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict' as const,
  flowchart: { htmlLabels: false, useMaxWidth: true },
  sequence: { useMaxWidth: true },
  gantt: { useMaxWidth: true },
}

const SANITIZED_GLOBAL_ATTRIBUTES = (defaultSchema.attributes?.['*'] ?? [])
  .filter((attribute) => attribute !== 'id')
const MARKDOWN_SANITIZE_SCHEMA = {
  ...defaultSchema,
  clobberPrefix: '',
  tagNames: [...(defaultSchema.tagNames ?? []), 'audio', 'mark', 'source', 'u', 'video'],
  attributes: {
    ...defaultSchema.attributes,
    '*': SANITIZED_GLOBAL_ATTRIBUTES,
    a: [...(defaultSchema.attributes?.a ?? []), ['id', /^user-content-fnref-[\w-]+$/]],
    audio: ['controls', 'preload', 'src'],
    h2: [...(defaultSchema.attributes?.h2 ?? []), ['id', 'user-content-footnote-label']],
    li: [...(defaultSchema.attributes?.li ?? []), ['id', /^user-content-fn-[\w-]+$/]],
    video: ['controls', 'height', 'poster', 'preload', 'src', 'width'],
    source: [...(defaultSchema.attributes?.source ?? []), 'src', 'type'],
  },
  protocols: {
    ...defaultSchema.protocols,
    poster: ['http', 'https', 'data', 'blob', 'asset'],
    src: ['http', 'https', 'data', 'blob', 'asset'],
  },
}

let mermaidRenderQueue = Promise.resolve()

export function MarkdownDisplay({ source, config }: MarkdownDisplayProps) {
  const markdownConfig = useMemo(() => normalizeMarkdownConfig(config), [config])
  const markdownSource = useMemo(
    () => {
      const normalizedSource = normalizeNestedMarkdownFences(source)
      return normalizeMathDelimiters(markdownConfig.renderMermaid && isStandaloneMermaidSource(normalizedSource)
        ? `\`\`\`mermaid\n${normalizedSource.trim()}\n\`\`\``
        : normalizedSource)
    },
    [markdownConfig.renderMermaid, source],
  )
  const components = useMemo<Components>(() => ({
    a({ href, children }) {
      const safeHref = safeMarkdownUrl(href ?? '')
      if (!safeHref) return <span>{children}</span>
      return <a href={safeHref} target="_blank" rel="noreferrer">{children}</a>
    },
    img({ node, ...props }) {
      void node
      return <img {...props} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    },
    table({ node, children, ...props }) {
      void node
      return <div className="display-markdown-table"><table {...props}>{children}</table></div>
    },
    audio({ node, ...props }) {
      void node
      return <audio {...props} controls preload="metadata" />
    },
    video({ node, ...props }) {
      void node
      return <video {...props} controls preload="metadata" playsInline />
    },
    code({ className, children }) {
      const language = markdownCodeLanguage(className)
      const code = markdownCodeText(children)
      if (markdownConfig.renderMermaid && language === 'mermaid') {
        return <MermaidDiagram source={code} />
      }
      return <code className={className}>{children}</code>
    },
    pre({ children }) {
      const childArray = Children.toArray(children)
      const child = childArray.length === 1 ? childArray[0] : null
      if (isValidElement(child) && child.type === MermaidDiagram) return child
      const codeBlock = markdownPreCodeBlock(child)
      if (codeBlock) {
        if (markdownConfig.renderMermaid && codeBlock.language === 'mermaid') {
          return <MermaidDiagram source={codeBlock.code} />
        }
        return (
          <CodeBlock
            source={codeBlock.code}
            language={codeBlock.language}
            highlightCode={markdownConfig.highlightCode}
            showLineNumbers={markdownConfig.showLineNumbers}
            showCodeHeader={markdownConfig.showCodeHeader}
            maxHighlightChars={markdownConfig.maxHighlightChars}
          />
        )
      }
      return <pre>{children}</pre>
    },
  }), [markdownConfig.highlightCode, markdownConfig.maxHighlightChars, markdownConfig.renderMermaid, markdownConfig.showCodeHeader, markdownConfig.showLineNumbers])

  return (
    <div className="display-markdown">
      <ReactMarkdown
        components={components}
        remarkPlugins={[remarkGfm, remarkBreaks, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, MARKDOWN_SANITIZE_SCHEMA],
          [rehypeKatex, { output: 'htmlAndMathml', strict: 'ignore', throwOnError: false, trust: false }],
        ]}
        urlTransform={safeMarkdownUrl}
      >
        {markdownSource}
      </ReactMarkdown>
    </div>
  )
}

function MermaidDiagram({ source }: { source: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const reactId = useId()
  const diagramId = useMemo(() => `display-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [reactId])
  const theme = useMermaidTheme()
  const renderKey = useMemo(() => [diagramId, theme, source].join('\u0000'), [diagramId, source, theme])
  const canRenderMermaid = typeof window !== 'undefined' && typeof document !== 'undefined'
  const [state, setState] = useState<MermaidState>({ key: '', status: 'rendering', svg: '', error: '' })
  const activeState: MermaidState = state.key === renderKey
    ? state
    : { key: renderKey, status: 'rendering', svg: '', error: '' }

  useEffect(() => {
    if (!canRenderMermaid) return
    let cancelled = false

    async function renderDiagram() {
      try {
        const svg = await enqueueMermaidRender(diagramId, source, theme)
        if (cancelled) return
        setState({ key: renderKey, status: 'rendered', svg, error: '' })
      } catch (error) {
        if (cancelled) return
        setState({
          key: renderKey,
          status: 'failed',
          svg: '',
          error: error instanceof Error ? error.message : 'Mermaid 渲染失败',
        })
      }
    }

    void renderDiagram()
    return () => {
      cancelled = true
    }
  }, [canRenderMermaid, diagramId, renderKey, source, theme])

  if (!canRenderMermaid) {
    return (
      <figure className="display-mermaid failed">
        <figcaption>当前环境无法渲染 Mermaid</figcaption>
        <pre><code className="language-mermaid">{source}</code></pre>
      </figure>
    )
  }

  if (activeState.status === 'failed') {
    return (
      <figure className="display-mermaid failed">
        <figcaption>{activeState.error}</figcaption>
        <pre><code className="language-mermaid">{source}</code></pre>
      </figure>
    )
  }

  return (
    <figure className={`display-mermaid ${activeState.status}`}>
      {activeState.status === 'rendering' ? (
        <figcaption>流程图渲染中</figcaption>
      ) : (
        <div ref={hostRef} dangerouslySetInnerHTML={{ __html: activeState.svg }} />
      )}
    </figure>
  )
}

function normalizeNestedMarkdownFences(text: string) {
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

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function safeMarkdownUrl(value: string, key = 'href', node?: { tagName?: string }) {
  const mediaSource = key === 'src' && ['audio', 'img', 'source', 'video'].includes(node?.tagName ?? '')
  if (mediaSource && /^(?:asset:|blob:|data:(?:audio|image|video)\/|https?:)/i.test(value)) return value
  const transformed = defaultUrlTransform(value)
  if (!transformed) return ''
  try {
    const baseUrl = typeof window === 'undefined' ? 'http://localhost/' : window.location.href
    const url = new URL(transformed, baseUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:' ? String(transformed) : ''
  } catch {
    return ''
  }
}

function markdownCodeLanguage(className: string | undefined) {
  const match = /(?:^|\s)language-([^\s]+)/.exec(className ?? '')
  return match?.[1]?.toLowerCase() ?? ''
}

function markdownCodeText(children: unknown) {
  return Children.toArray(children as ReactNode).map((child) => String(child)).join('').replace(/\n$/, '')
}

function markdownPreCodeBlock(child: ReactNode) {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null
  return {
    language: markdownCodeLanguage(child.props.className),
    code: markdownCodeText(child.props.children),
  }
}

function useMermaidTheme(): MermaidTheme {
  const [theme, setTheme] = useState<MermaidTheme>(() => prefersDarkColorScheme() ? 'dark' : 'default')

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const updateTheme = () => setTheme(query.matches ? 'dark' : 'default')
    updateTheme()
    query.addEventListener('change', updateTheme)
    return () => query.removeEventListener('change', updateTheme)
  }, [])

  return theme
}

function enqueueMermaidRender(id: string, source: string, theme: MermaidTheme) {
  const task = () => renderMermaidSvg(id, source, theme)
  const next = mermaidRenderQueue.then(task, task)
  mermaidRenderQueue = next.then(() => undefined, () => undefined)
  return next
}

async function renderMermaidSvg(id: string, source: string, theme: MermaidTheme) {
  const [{ default: mermaid }, { default: DOMPurify }] = await Promise.all([
    import('mermaid'),
    import('dompurify'),
  ])
  mermaid.initialize({ ...MERMAID_RENDER_CONFIG, theme })
  const result = await mermaid.render(id, source)
  return DOMPurify.sanitize(result.svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  })
}

function prefersDarkColorScheme() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
}
