import mermaid from 'mermaid'
import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { normalizeMarkdownConfig, type DisplayMarkdownConfig } from './displayEngine'

type MarkdownDisplayProps = {
  source: string
  config?: DisplayMarkdownConfig | null
}

type MermaidState =
  | { status: 'rendering'; svg: string; error: string }
  | { status: 'rendered'; svg: string; error: string }
  | { status: 'failed'; svg: string; error: string }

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
      return <pre>{children}</pre>
    },
  }), [markdownConfig.renderMermaid])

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
  const [state, setState] = useState<MermaidState>({ status: 'rendering', svg: '', error: '' })

  useEffect(() => {
    let cancelled = false
    const renderingTimer = window.setTimeout(() => {
      if (!cancelled) setState({ status: 'rendering', svg: '', error: '' })
    }, 0)

    async function renderDiagram() {
      try {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: prefersDarkColorScheme() ? 'dark' : 'default',
          flowchart: { htmlLabels: false, useMaxWidth: true },
          sequence: { useMaxWidth: true },
          gantt: { useMaxWidth: true },
        })
        const result = await mermaid.render(diagramId, source)
        if (cancelled) return
        setState({ status: 'rendered', svg: result.svg, error: '' })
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
      window.clearTimeout(renderingTimer)
    }
  }, [diagramId, source])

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

function isStandaloneMermaidSource(value: string) {
  const text = value.trim()
  return /^(?:(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph)\b/i.test(text)
}

function prefersDarkColorScheme() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}
