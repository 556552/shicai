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

let mermaidRenderQueue = Promise.resolve()

// 中文注释：是什么：MarkdownDisplay 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MarkdownDisplay({ source, config }: MarkdownDisplayProps) {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const markdownConfig = useMemo(() => normalizeMarkdownConfig(config), [config])
  const markdownSource = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => markdownConfig.renderMermaid && isStandaloneMermaidSource(source)
      ? `\`\`\`mermaid\n${source.trim()}\n\`\`\``
      : source,
    [markdownConfig.renderMermaid, source],
  )
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const components = useMemo<Components>(() => ({
    // 中文注释：是什么：a 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 a 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    a({ href, children }) {
      const safeHref = safeMarkdownUrl(href ?? '')
      if (!safeHref) return <span>{children}</span>
      return <a href={safeHref} target="_blank" rel="noreferrer">{children}</a>
    },
    // 中文注释：是什么：code 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 code 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    code({ className, children }) {
      const language = markdownCodeLanguage(className)
      const code = markdownCodeText(children)
      if (markdownConfig.renderMermaid && language === 'mermaid') {
        return <MermaidDiagram source={code} />
      }
      return <code className={className}>{children}</code>
    },
    // 中文注释：是什么：pre 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pre 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        remarkPlugins={[remarkGfm]}
        skipHtml
        urlTransform={safeMarkdownUrl}
      >
        {markdownSource}
      </ReactMarkdown>
    </div>
  )
}

// 中文注释：是什么：MermaidDiagram 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
function MermaidDiagram({ source }: { source: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const reactId = useId()
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const diagramId = useMemo(() => `display-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [reactId])
  const theme = useMermaidTheme()
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const renderKey = useMemo(() => [diagramId, theme, source].join('\u0000'), [diagramId, source, theme])
  const canRenderMermaid = typeof window !== 'undefined' && typeof document !== 'undefined'
  const [state, setState] = useState<MermaidState>({ key: '', status: 'rendering', svg: '', error: '' })
  const activeState: MermaidState = state.key === renderKey
    ? state
    : { key: renderKey, status: 'rendering', svg: '', error: '' }

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!canRenderMermaid) return
    let cancelled = false

    // 中文注释：是什么：renderDiagram 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renderDiagram 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    renderDiagram()
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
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

// 中文注释：是什么：safeMarkdownUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeMarkdownUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：markdownCodeLanguage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 markdownCodeLanguage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function markdownCodeLanguage(className: string | undefined) {
  const match = /(?:^|\s)language-([^\s]+)/.exec(className ?? '')
  return match?.[1]?.toLowerCase() ?? ''
}

// 中文注释：是什么：markdownCodeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 markdownCodeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function markdownCodeText(children: unknown) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return Children.toArray(children as ReactNode).map((child) => String(child)).join('').replace(/\n$/, '')
}

// 中文注释：是什么：markdownPreCodeBlock 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 markdownPreCodeBlock 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function markdownPreCodeBlock(child: ReactNode) {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null
  return {
    language: markdownCodeLanguage(child.props.className),
    code: markdownCodeText(child.props.children),
  }
}

// 中文注释：是什么：useMermaidTheme 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMermaidTheme 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
function useMermaidTheme(): MermaidTheme {
  // 中文注释：是什么：useState 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useState 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const [theme, setTheme] = useState<MermaidTheme>(() => prefersDarkColorScheme() ? 'dark' : 'default')

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    // 中文注释：是什么：updateTheme 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 updateTheme 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const updateTheme = () => setTheme(query.matches ? 'dark' : 'default')
    updateTheme()
    query.addEventListener('change', updateTheme)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => query.removeEventListener('change', updateTheme)
  }, [])

  return theme
}

// 中文注释：是什么：enqueueMermaidRender 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enqueueMermaidRender 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function enqueueMermaidRender(id: string, source: string, theme: MermaidTheme) {
  // 中文注释：是什么：task 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 task 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const task = () => renderMermaidSvg(id, source, theme)
  const next = mermaidRenderQueue.then(task, task)
  // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  mermaidRenderQueue = next.then(() => undefined, () => undefined)
  return next
}

// 中文注释：是什么：renderMermaidSvg 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renderMermaidSvg 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：prefersDarkColorScheme 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 prefersDarkColorScheme 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function prefersDarkColorScheme() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
}
