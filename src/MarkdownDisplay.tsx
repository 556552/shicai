import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CodeBlock } from './CodeBlock'
import { normalizeMarkdownConfig, type DisplayMarkdownConfig } from './displayEngine'
import { isStandaloneMermaidSource } from './markdownUtils'

type MarkdownDisplayProps = {
  source: string
  config?: DisplayMarkdownConfig | null
}

type MermaidState =
  | { status: 'rendering'; svg: string; error: string }
  | { status: 'rendered'; svg: string; error: string }
  | { status: 'failed'; svg: string; error: string }

type MermaidTheme = 'default' | 'dark'

const MERMAID_RENDER_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict' as const,
  flowchart: { htmlLabels: false, useMaxWidth: true },
  sequence: { useMaxWidth: true },
  gantt: { useMaxWidth: true },
}

let mermaidRenderQueue = Promise.resolve()

export function MarkdownDisplay({ source, config }: MarkdownDisplayProps) {
  const markdownConfig = useMemo(() => normalizeMarkdownConfig(config), [config])
  const markdownSource = useMemo(
    () => markdownConfig.renderMermaid && isStandaloneMermaidSource(source)
      ? `\`\`\`mermaid\n${source.trim()}\n\`\`\``
      : source,
    [markdownConfig.renderMermaid, source],
  )
  const components = useMemo<Components>(() => ({
    a({ href, children }) {
      const safeHref = safeMarkdownUrl(href ?? '')
      if (!safeHref) return <span>{children}</span>
      return <a href={safeHref} target="_blank" rel="noreferrer">{children}</a>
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
        remarkPlugins={[remarkGfm]}
        skipHtml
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
  const [state, setState] = useState<MermaidState>({ status: 'rendering', svg: '', error: '' })

  useEffect(() => {
    let cancelled = false
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      setState({ status: 'failed', svg: '', error: '当前环境无法渲染 Mermaid' })
      return () => {
        cancelled = true
      }
    }

    setState({ status: 'rendering', svg: '', error: '' })

    async function renderDiagram() {
      try {
        const svg = await enqueueMermaidRender(diagramId, source, theme)
        if (cancelled) return
        setState({ status: 'rendered', svg, error: '' })
      } catch (error) {
        if (cancelled) return
        setState({
          status: 'failed',
          svg: '',
          error: error instanceof Error ? error.message : 'Mermaid 渲染失败',
        })
      }
    }

    renderDiagram()
    return () => {
      cancelled = true
      if (hostRef.current) hostRef.current.replaceChildren()
    }
  }, [diagramId, source, theme])

  if (state.status === 'failed') {
    return (
      <figure className="display-mermaid failed">
        <figcaption>{state.error}</figcaption>
        <pre><code className="language-mermaid">{source}</code></pre>
      </figure>
    )
  }

  return (
    <figure className={`display-mermaid ${state.status}`}>
      {state.status === 'rendering' ? (
        <figcaption>流程图渲染中</figcaption>
      ) : (
        <div ref={hostRef} dangerouslySetInnerHTML={{ __html: state.svg }} />
      )}
    </figure>
  )
}

function safeMarkdownUrl(value: string) {
  const transformed = defaultUrlTransform(value)
  if (!transformed) return ''
  try {
    const url = new URL(transformed, window.location.href)
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:' ? String(transformed) : ''
  } catch {
    return ''
  }
}

function markdownCodeLanguage(className: string | undefined) {
  const match = /(?:^|\s)language-([A-Za-z0-9_-]+)/.exec(className ?? '')
  return match?.[1]?.toLowerCase() ?? ''
}

function markdownCodeText(children: unknown) {
  return Children.toArray(children as ReactNode).map((child) => String(child)).join('').replace(/\n$/, '')
}

function markdownPreCodeBlock(child: ReactNode) {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child) || child.type !== 'code') return null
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
