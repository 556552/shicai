import { Code2, Minus, Network, Plus, Scan } from 'lucide-react'
import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Code, Parent, Root, RootContent } from 'mdast'
import type { Plugin } from 'unified'
import './styles/apple-markdown.css'
import { CodeBlock } from './CodeBlock'
import { normalizeMarkdownConfig, type DisplayMarkdownConfig } from './displayEngine'
import { hasMermaidSignal, isStandaloneMermaidSource, normalizeMathDelimiters } from './markdownUtils'
import { NativeButton } from './ui/NativeButton'

type MarkdownDisplayProps = {
  source: string
  config?: DisplayMarkdownConfig | null
}

type MermaidState =
  | { key: string; status: 'rendering'; svg: string; error: string }
  | { key: string; status: 'rendered'; svg: string; error: string }
  | { key: string; status: 'failed'; svg: string; error: string }

type MermaidTheme = 'light' | 'dark'
type MermaidDimensions = { width: number; height: number }
type MermaidRemarkOptions = { enabled?: boolean }

const MERMAID_RENDER_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict' as const,
  // 统一使用可净化的 SVG 文本，避免为节点标签开放 foreignObject HTML。
  htmlLabels: false,
  flowchart: {
    curve: 'basis' as const,
    nodeSpacing: 32,
    padding: 14,
    rankSpacing: 44,
    useMaxWidth: false,
  },
  sequence: { useMaxWidth: false },
  gantt: { useMaxWidth: false },
}
const MERMAID_ZOOM_MIN = 0.35
const MERMAID_ZOOM_MAX = 2
const MERMAID_ZOOM_STEP = 0.15
const MERMAID_VIEWPORT_PADDING = 48
const MERMAID_MARKDOWN_MAX_DEPTH = 4
const MERMAID_CODE_LANGUAGES = new Set(['mermaid', 'mmd'])
const MERMAID_WRAPPER_LANGUAGES = new Set(['', 'md', 'markdown', 'plain', 'plaintext', 'text', 'txt'])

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
      const mermaidSource = markdownConfig.renderMermaid ? mermaidSourceFromCodeBlock(language, code) : ''
      if (mermaidSource) {
        return <MermaidDiagram source={mermaidSource} />
      }
      return <code className={className}>{children}</code>
    },
    pre({ children }) {
      const childArray = Children.toArray(children)
      const child = childArray.length === 1 ? childArray[0] : null
      if (isValidElement(child) && child.type === MermaidDiagram) return child
      const codeBlock = markdownPreCodeBlock(child)
      if (codeBlock) {
        const mermaidSource = markdownConfig.renderMermaid
          ? mermaidSourceFromCodeBlock(codeBlock.language, codeBlock.code)
          : ''
        if (mermaidSource) {
          return <MermaidDiagram source={mermaidSource} />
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
        remarkPlugins={[
          remarkGfm,
          remarkBreaks,
          [remarkMath, { singleDollarTextMath: true }],
          [remarkNormalizeMermaidCodeBlocks, { enabled: markdownConfig.renderMermaid }],
        ]}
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
  const reactId = useId()
  const diagramId = useMemo(() => `display-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [reactId])
  const theme = useMermaidTheme()
  const renderKey = useMemo(() => [diagramId, theme, source].join('\u0000'), [diagramId, source, theme])
  return <MermaidDiagramReader key={renderKey} diagramId={diagramId} renderKey={renderKey} source={source} theme={theme} />
}

function MermaidDiagramReader({
  diagramId,
  renderKey,
  source,
  theme,
}: {
  diagramId: string
  renderKey: string
  source: string
  theme: MermaidTheme
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const canRenderMermaid = typeof window !== 'undefined' && typeof document !== 'undefined'
  const [state, setState] = useState<MermaidState>({ key: renderKey, status: 'rendering', svg: '', error: '' })
  const [dimensions, setDimensions] = useState<MermaidDimensions | null>(null)
  const [scale, setScale] = useState(1)
  const [autoFit, setAutoFit] = useState(true)
  const [showSource, setShowSource] = useState(false)
  const activeState = state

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

  useEffect(() => {
    if (activeState.status !== 'rendered' || !hostRef.current) return
    const frame = window.requestAnimationFrame(() => {
      const svg = hostRef.current?.querySelector('svg')
      if (!svg) return
      const measured = measureMermaidSvg(svg)
      svg.setAttribute('aria-label', '流程图')
      svg.setAttribute('focusable', 'false')
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      svg.setAttribute('role', 'img')
      setDimensions(measured)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeState.status, activeState.svg, showSource])

  useEffect(() => {
    if (!autoFit || !dimensions || !viewportRef.current) return
    const viewport = viewportRef.current
    const fit = () => setScale(fitMermaidScale(viewport.clientWidth, dimensions.width))
    const frame = window.requestAnimationFrame(fit)
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', fit)
      return () => {
        window.cancelAnimationFrame(frame)
        window.removeEventListener('resize', fit)
      }
    }
    const observer = new ResizeObserver(fit)
    observer.observe(viewport)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [autoFit, dimensions])

  const updateScale = (offset: number) => {
    setAutoFit(false)
    setScale((current) => clampMermaidScale(current + offset))
  }
  const fitDiagram = () => {
    setAutoFit(true)
    if (dimensions && viewportRef.current) {
      setScale(fitMermaidScale(viewportRef.current.clientWidth, dimensions.width))
    }
  }
  const handleViewportKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      updateScale(MERMAID_ZOOM_STEP)
    } else if (event.key === '-') {
      event.preventDefault()
      updateScale(-MERMAID_ZOOM_STEP)
    } else if (event.key === '0') {
      event.preventDefault()
      fitDiagram()
    }
  }
  const stageStyle = dimensions
    ? {
        width: `${Math.ceil(dimensions.width * scale)}px`,
        height: `${Math.ceil(dimensions.height * scale)}px`,
      } satisfies CSSProperties
    : undefined
  const header = (
    <div className="display-mermaid-header">
      <figcaption className="display-mermaid-caption">
        <Network size={16} aria-hidden="true" />
        <span>流程图</span>
        {activeState.status === 'rendered' ? (
          <span className="display-mermaid-scale">{Math.round(scale * 100)}%</span>
        ) : null}
      </figcaption>
      {activeState.status === 'rendered' ? (
        <div className="display-mermaid-toolbar" role="toolbar" aria-label="流程图浏览工具">
          <NativeButton
            className="native-icon-action compact display-mermaid-action"
            aria-label={showSource ? '显示流程图' : '查看 Mermaid 源码'}
            aria-pressed={showSource}
            title={showSource ? '显示流程图' : '查看源码'}
            onClick={() => setShowSource((current) => !current)}
          >
            <Code2 size={15} aria-hidden="true" />
          </NativeButton>
          <NativeButton
            className="native-icon-action compact display-mermaid-action"
            aria-label="缩小流程图"
            title="缩小"
            disabled={showSource || scale <= MERMAID_ZOOM_MIN}
            onClick={() => updateScale(-MERMAID_ZOOM_STEP)}
          >
            <Minus size={15} aria-hidden="true" />
          </NativeButton>
          <NativeButton
            className="native-icon-action compact display-mermaid-action"
            aria-label="放大流程图"
            title="放大"
            disabled={showSource || scale >= MERMAID_ZOOM_MAX}
            onClick={() => updateScale(MERMAID_ZOOM_STEP)}
          >
            <Plus size={15} aria-hidden="true" />
          </NativeButton>
          <NativeButton
            className="native-icon-action compact display-mermaid-action"
            aria-label="使流程图适应宽度"
            aria-pressed={autoFit}
            title="适应宽度（快捷键 0）"
            disabled={showSource}
            onClick={fitDiagram}
          >
            <Scan size={15} aria-hidden="true" />
          </NativeButton>
        </div>
      ) : null}
    </div>
  )

  if (!canRenderMermaid) {
    return (
      <figure className="display-mermaid failed">
        {header}
        <div className="display-mermaid-error" role="status">
          <p>当前环境无法渲染流程图，已保留 Mermaid 源码。</p>
          <pre><code className="language-mermaid">{source}</code></pre>
        </div>
      </figure>
    )
  }

  if (activeState.status === 'failed') {
    return (
      <figure className="display-mermaid failed">
        {header}
        <div className="display-mermaid-error" role="alert">
          <p>{activeState.error}</p>
          <pre><code className="language-mermaid">{source}</code></pre>
        </div>
      </figure>
    )
  }

  return (
    <figure className={`display-mermaid ${activeState.status}`}>
      {header}
      {activeState.status === 'rendering' ? (
        <div className="display-mermaid-loading" role="status" aria-live="polite">
          <span className="display-mermaid-spinner" aria-hidden="true" />
          正在整理流程图…
        </div>
      ) : (
        <>
          <div
            ref={viewportRef}
            className="display-mermaid-viewport"
            hidden={showSource}
            tabIndex={0}
            aria-label="流程图画布，可滚动浏览，使用加号、减号和数字 0 调整缩放"
            onKeyDown={handleViewportKeyDown}
          >
            <div className="display-mermaid-scroll-content">
              <div className="display-mermaid-stage" style={stageStyle}>
                <div ref={hostRef} className="display-mermaid-svg" dangerouslySetInnerHTML={{ __html: activeState.svg }} />
              </div>
            </div>
          </div>
          <pre className="display-mermaid-source" hidden={!showSource}><code className="language-mermaid">{source}</code></pre>
        </>
      )}
    </figure>
  )
}

function normalizeNestedMarkdownFences(text: string) {
  const value = String(text ?? '')
  const newline = value.includes('\r\n') ? '\r\n' : '\n'
  const lines = value.split(/\r?\n/)
  const normalized: string[] = []

  for (let index = 0; index < lines.length;) {
    const outerOpening = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(?:text|plain|plaintext|markdown|md)[ \t]*$/i.exec(lines[index] ?? '')
    if (!outerOpening) {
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
      continue
    }

    normalized.push(lines[index])
    index += 1
  }

  return normalized.join(newline)
}

function findClosingFence(lines: string[], start: number, openingFence: string) {
  for (let index = start; index < lines.length; index += 1) {
    if (isClosingFence(lines[index], openingFence)) return index
  }
  return -1
}

function isClosingFence(line: string, openingFence: string) {
  const marker = openingFence[0]
  const candidate = /^[ \t]{0,3}(`+|~+)[ \t]*$/.exec(line)?.[1] ?? ''
  return candidate.length >= openingFence.length &&
    candidate.split('').every((character) => character === marker)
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
  return Children.toArray(children as ReactNode)
    .map((child) => typeof child === 'string' || typeof child === 'number' ? String(child) : '')
    .join('')
    .replace(/\n$/, '')
}

function markdownPreCodeBlock(child: ReactNode) {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null
  return {
    language: markdownCodeLanguage(child.props.className),
    code: markdownCodeText(child.props.children),
  }
}

function mermaidSourceFromCodeBlock(language: string, code: string) {
  if (language === 'mermaid' || language === 'mmd') return code.trim()
  if (!MERMAID_WRAPPER_LANGUAGES.has(language)) return ''
  const normalizedCode = code.replace(/^\uFEFF/, '')
  const nested = /^[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*(?:mermaid|mmd)[ \t]*\r?\n([\s\S]*?)(?:\r?\n[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*)?$/i.exec(normalizedCode)
  const candidate = nested?.[1]?.trim() ?? ''
  return candidate && isStandaloneMermaidSource(candidate) ? candidate : ''
}

// CommonMark 会把四空格缩进的 Mermaid 围栏解析成无语言代码块；在 AST 层重解析外壳可保留正文结构。
const remarkNormalizeMermaidCodeBlocks: Plugin<[MermaidRemarkOptions?], Root> = function(options = {}) {
  if (options.enabled === false) return
  return (tree) => {
    normalizeMermaidAstParent(tree, (source) => this.parse(source) as Root)
  }
}

function normalizeMermaidAstParent(
  parent: Parent,
  parse: (source: string) => Root,
  depth = 0,
) {
  const children: RootContent[] = []
  parent.children.forEach((child) => {
    if (child.type === 'code') {
      const replacement = normalizeMermaidAstCode(child, parse, depth)
      if (replacement) {
        children.push(...replacement)
        return
      }
    }
    if (hasMarkdownChildren(child)) normalizeMermaidAstParent(child, parse, depth)
    children.push(child)
  })
  parent.children = children
}

function normalizeMermaidAstCode(
  node: Code,
  parse: (source: string) => Root,
  depth: number,
) {
  const language = normalizeMarkdownLanguage(node.lang)
  if (MERMAID_CODE_LANGUAGES.has(language)) {
    node.lang = 'mermaid'
    node.value = normalizeMermaidSource(node.value)
    return [node]
  }
  if (depth >= MERMAID_MARKDOWN_MAX_DEPTH || !MERMAID_WRAPPER_LANGUAGES.has(language)) return null

  const wrappedSource = node.value.replace(/^\uFEFF/, '')
  if (isStandaloneMermaidSource(wrappedSource)) {
    node.lang = 'mermaid'
    node.value = normalizeMermaidSource(wrappedSource)
    return [node]
  }
  if (!hasMermaidSignal(wrappedSource)) return null

  const nested = parse(wrappedSource)
  normalizeMermaidAstParent(nested, parse, depth + 1)
  return containsMermaidCode(nested) ? nested.children : null
}

function normalizeMarkdownLanguage(language: string | null | undefined) {
  return String(language ?? '').trim().toLowerCase()
}

function normalizeMermaidSource(source: string) {
  return source.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').trim()
}

function hasMarkdownChildren(node: RootContent): node is RootContent & Parent {
  return 'children' in node && Array.isArray(node.children)
}

function containsMermaidCode(parent: Parent): boolean {
  return parent.children.some((child) =>
    child.type === 'code'
      ? MERMAID_CODE_LANGUAGES.has(normalizeMarkdownLanguage(child.lang))
      : hasMarkdownChildren(child) && containsMermaidCode(child),
  )
}

function useMermaidTheme(): MermaidTheme {
  const [theme, setTheme] = useState<MermaidTheme>(resolveMermaidTheme)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    const query = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
    const updateTheme = () => setTheme(resolveMermaidTheme())
    const observer = new MutationObserver(updateTheme)
    updateTheme()
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    query?.addEventListener('change', updateTheme)
    return () => {
      observer.disconnect()
      query?.removeEventListener('change', updateTheme)
    }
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
  mermaid.initialize({
    ...MERMAID_RENDER_CONFIG,
    theme: 'base',
    themeVariables: mermaidThemeVariables(theme),
  })
  const result = await mermaid.render(id, source)
  return DOMPurify.sanitize(result.svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  })
}

function resolveMermaidTheme(): MermaidTheme {
  if (typeof document !== 'undefined') {
    const explicitTheme = document.documentElement.dataset.theme
    if (explicitTheme === 'dark' || explicitTheme === 'light') return explicitTheme
  }
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function mermaidThemeVariables(theme: MermaidTheme) {
  const token = (name: string, defaultValue = '') => {
    if (typeof document === 'undefined') return defaultValue
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || defaultValue
  }

  return {
    darkMode: theme === 'dark',
    background: token('--apple-surface'),
    fontFamily: token('--apple-font', '-apple-system, BlinkMacSystemFont, sans-serif'),
    lineColor: token('--apple-text-tertiary'),
    mainBkg: token('--apple-surface-secondary'),
    nodeBorder: token('--apple-separator-strong'),
    primaryBorderColor: token('--apple-separator-strong'),
    primaryColor: token('--apple-surface-secondary'),
    primaryTextColor: token('--apple-text'),
    secondaryBorderColor: token('--apple-accent'),
    secondaryColor: token('--apple-action-soft'),
    secondaryTextColor: token('--apple-text'),
    tertiaryBorderColor: token('--apple-separator'),
    tertiaryColor: token('--apple-bg-elevated'),
    tertiaryTextColor: token('--apple-text-secondary'),
  }
}

function measureMermaidSvg(svg: SVGSVGElement): MermaidDimensions {
  const viewBox = svg.viewBox?.baseVal
  if (viewBox?.width > 0 && viewBox.height > 0) {
    return { width: viewBox.width, height: viewBox.height }
  }
  const width = Number.parseFloat(svg.getAttribute('width') ?? '')
  const height = Number.parseFloat(svg.getAttribute('height') ?? '')
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    return { width, height }
  }
  const bounds = svg.getBoundingClientRect()
  return {
    width: Math.max(bounds.width, 320),
    height: Math.max(bounds.height, 220),
  }
}

function fitMermaidScale(viewportWidth: number, diagramWidth: number) {
  const availableWidth = Math.max(viewportWidth - MERMAID_VIEWPORT_PADDING, 1)
  return clampMermaidScale(Math.min(availableWidth / Math.max(diagramWidth, 1), 1))
}

function clampMermaidScale(scale: number) {
  return Math.min(MERMAID_ZOOM_MAX, Math.max(MERMAID_ZOOM_MIN, Number(scale.toFixed(2))))
}
