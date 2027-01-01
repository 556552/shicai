import { Code2, Minimize2, Minus, Network, Plus, Scan, StretchHorizontal } from 'lucide-react'
import { Children, createContext, createElement, isValidElement, memo, useCallback, useContext, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type AudioHTMLAttributes, type CSSProperties, type ImgHTMLAttributes, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type VideoHTMLAttributes } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Code, Parent, Root, RootContent } from 'mdast'
import type { Plugin } from 'unified'
import './styles/apple-markdown.css'
import { DisplayCopyField } from './DisplayLinkifiedText'
import { displayHoldCopy } from './displayHoldCopy'
import { CodeBlock } from './CodeBlock'
import { resolvedColorSchemeSnapshot, subscribeResolvedColorScheme, type ResolvedColorScheme } from './colorScheme'
import { measureDisplayTask, recordDisplayDuration } from './displayTelemetry'
import { markdownFallbackNotice, markdownRenderDecision, normalizeMarkdownConfig, type DisplayMarkdownConfig } from './displayEngine'
import { segmentMarkdownSource } from './markdownSegmentation'
import {
  advanceMarkdownSegmentProgress,
  createMarkdownSegmentProgress,
  markdownSegmentProgressForRevision,
} from './markdownSegmentProgress'
import DOMPurify from 'dompurify'
import { canUseKatexWorker, KATEX_SYNC_MAX_CHARS, renderKatexOnMainThread, renderKatexSource } from './katexRenderClient'
import { hasFencedMermaidSignal, isStandaloneMermaidSource, prepareMarkdownDisplaySource } from './markdownUtils'
import { safeMarkdownUrl } from './markdownSecurity'
import { remarkDisplayAutolink } from './remarkDisplayAutolink'
import { enqueueCancelableTask } from './mermaidRenderQueue'
import { useDialogA11y } from './modules/dialogA11y'
import { MarkdownImageViewer } from './modules/markdownImageViewer'
import { DialogPortal } from './ui/DialogPortal'
import { NativeButton } from './ui/NativeButton'
import { NativeTooltip } from './ui/NativeTooltip'
import { scrollableKeyDown } from './ui/scrollableKeyboard'

type MarkdownDisplayProps = {
  source: string
  /** 文件入口与素材入口共用复杂度上限；原文始终完整可读。 */
  guardComplexity?: boolean
  config?: DisplayMarkdownConfig | null
  /** 文件包使用受控资源映射；原始 Markdown 和普通素材的默认 URL 行为保持不变。 */
  resourceResolver?: (url: string, key: string) => string
  headingAnchorPrefix?: string
  headingTargetLine?: number
  /** 文件查看器按原 AST 映射规范化后的标题位置，普通素材不解析额外 AST。 */
  sourceLineMapping?: (source: string, prepared: string) => ReadonlyMap<number, number>
  onResourceLink?: (url: string) => boolean
}

type MermaidState =
  | { key: string; status: 'rendering'; svg: string; error: string }
  | { key: string; status: 'rendered'; svg: string; error: string }
  | { key: string; status: 'failed'; svg: string; error: string }

type MermaidTheme = ResolvedColorScheme
type MermaidDimensions = { width: number; height: number }
type MermaidDiagramMeta = { kind: string; label: string }
type MermaidRemarkOptions = { enabled?: boolean }

const MERMAID_RENDER_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict' as const,
  // Mermaid 11 的 neo 外观提供更轻量的节点几何，颜色仍由产品语义 token 统一控制。
  look: 'neo' as const,
  // 统一使用可净化的 SVG 文本，避免为节点标签开放 foreignObject HTML。
  htmlLabels: false,
  flowchart: {
    curve: 'basis' as const,
    nodeSpacing: 32,
    padding: 14,
    rankSpacing: 44,
    useMaxWidth: false,
  },
  sequence: {
    useMaxWidth: false,
    actorFontSize: 15,
    actorFontWeight: 500,
    noteFontSize: 15,
    noteFontWeight: 500,
    messageFontSize: 15,
    messageFontWeight: 500,
    wrapPadding: 12,
  },
  gantt: { useMaxWidth: false },
}
const MERMAID_ZOOM_MIN = 0.35
const MERMAID_ZOOM_MAX = 2
const MERMAID_ZOOM_STEP = 0.15
const MERMAID_VIEWPORT_PADDING = 48
const MERMAID_MARKDOWN_MAX_DEPTH = 4
const MERMAID_SOURCE_MAX_CHARS = 100_000
const MERMAID_SOURCE_MAX_LINES = 1500
const MERMAID_SOURCE_MAX_STATEMENTS = 1500
const MERMAID_SOURCE_MAX_RELATIONS = 1500
const MERMAID_SOURCE_MAX_BATCH_LINKS = 1500
const MERMAID_SOURCE_MAX_TOKENS = 6000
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
    span: [...(defaultSchema.attributes?.span ?? []), ['className', 'display-copy-field']],
    audio: ['controls', 'preload', 'src'],
    h2: [...(defaultSchema.attributes?.h2 ?? []), ['id', 'user-content-footnote-label']],
    li: [...(defaultSchema.attributes?.li ?? []), ['id', /^user-content-fn-[\w-]+$/]],
    ol: [...(defaultSchema.attributes?.ol ?? []), 'start', 'type'],
    td: [...(defaultSchema.attributes?.td ?? []), 'align', 'colspan', 'rowspan'],
    th: [...(defaultSchema.attributes?.th ?? []), 'align', 'colspan', 'rowspan'],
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
let initializedMermaidTheme: MermaidTheme | null = null
const mermaidThemeVariableCache = new Map<MermaidTheme, ReturnType<typeof readMermaidThemeVariables>>()

export const MarkdownDisplay = memo(function MarkdownDisplay(props: MarkdownDisplayProps) {
  const revision = useMemo(() => Symbol(`markdown-file:${props.source.length}`), [props.source])
  const [forcedRevision, setForcedRevision] = useState<symbol | null>(null)
  const decision = useMemo(() => props.guardComplexity
    ? markdownRenderDecision(props.source, 'mixed', props.config, { force: true, allowComplex: revision === forcedRevision })
    : null, [props.guardComplexity, props.source, props.config, revision, forcedRevision])
  const notice = decision ? markdownFallbackNotice(decision) : null
  if (decision && !decision.render) return <>
    {notice ? <div className="display-markdown-fallback" role="status"><span>{notice.message}</span>{notice.canForce ? <NativeButton onClick={() => setForcedRevision(revision)}>尝试排版</NativeButton> : null}</div> : null}
    <pre className="library-file-source">{props.source}</pre>
  </>
  return <MarkdownContent {...props} />
})

const MarkdownInsideLinkContext = createContext(false)

const MarkdownContent = memo(function MarkdownContent({ source, config, resourceResolver, headingAnchorPrefix, headingTargetLine, sourceLineMapping, onResourceLink }: MarkdownDisplayProps) {
  const deferredSource = useDeferredValue(source)
  const markdownConfig = useMemo(() => normalizeMarkdownConfig(config), [config])
  const markdownSource = useMemo(
    () => (
      markdownConfig.renderMermaid && isStandaloneMermaidSource(deferredSource)
        ? `\`\`\`mermaid\n${deferredSource.trim()}\n\`\`\``
        : deferredSource
    ),
    [deferredSource, markdownConfig.renderMermaid],
  )
  const components = useMemo<Components>(() => ({
    a({ node, href, children, ...props }) {
      void node
      const safeHref = safeMarkdownUrl(href ?? '')
      if (!safeHref) return <span>{children}</span>
      const samePageFragment = safeHref.startsWith('#')
      return (
        <MarkdownInsideLinkContext.Provider value={true}>
          <a
            {...props}
            {...(!samePageFragment && typeof children === 'string' ? displayHoldCopy : {})}
            href={safeHref}
            target={samePageFragment ? undefined : '_blank'}
            rel={samePageFragment ? undefined : 'noreferrer'}
            onClick={(event) => { if (onResourceLink?.(safeHref)) event.preventDefault(); else if (samePageFragment) handleMarkdownFragmentClick(event) }}
          >
            {children}
          </a>
        </MarkdownInsideLinkContext.Provider>
      )
    },
    img({ node, ...props }) {
      void node
      return <MarkdownImage {...props} />
    },
    table({ node, children, ...props }) {
      void node
      // 表格自己是一块可横向滚动的区域，给它 tabindex 与 role 才能被键盘滚动、被读屏当作区域宣告。
      return (
        <div className="display-markdown-table" role="region" aria-label="表格" tabIndex={0} onKeyDown={scrollableKeyDown}>
          <table {...props}>{children}</table>
        </div>
      )
    },
    th({ node, children, ...props }) {
      void node
      // GFM 表格只有列表头；显式声明 scope 才能让读屏在念单元格时带上对应的列名。
      return <th scope="col" {...props}>{children}</th>
    },
    audio({ node, ...props }) {
      void node
      return <MarkdownAudio {...props} />
    },
    video({ node, ...props }) {
      void node
      return <MarkdownVideo {...props} />
    },
    code({ className, children }) {
      const language = markdownCodeLanguage(className)
      const code = markdownCodeText(children)
      // remark-math 在没有 rehype-katex 时把公式编成 language-math，交给已有的异步/同步 KaTeX 路径。
      if (language === 'math') {
        return <MarkdownKatex tex={code} display={false} />
      }
      const mermaidSource = markdownConfig.renderMermaid ? mermaidSourceFromCodeBlock(language, code) : ''
      if (mermaidSource) {
        return <MermaidDiagram source={mermaidSource} />
      }
      return <code className={className}>{children}</code>
    },
    span({ className, children, ...props }) {
      if (className === 'display-copy-field') return <DisplayCopyField>{children}</DisplayCopyField>
      if (typeof className === 'string' && className.includes('math-inline')) {
        return <MarkdownKatex tex={mathChildrenText(children)} display={false} />
      }
      return <span className={className} {...props}>{children}</span>
    },
    div({ className, children, ...props }) {
      if (typeof className === 'string' && className.includes('math-display')) {
        return <MarkdownKatex tex={mathChildrenText(children)} display />
      }
      return <div className={className} {...props}>{children}</div>
    },
    pre({ children }) {
      const childArray = Children.toArray(children)
      const child = childArray.length === 1 ? childArray[0] : null
      if (isValidElement(child) && child.type === MermaidDiagram) return child
      if (isValidElement(child) && child.type === MarkdownKatex) {
        return <MarkdownKatex tex={(child.props as { tex: string }).tex} display />
      }
      const codeBlock = markdownPreCodeBlock(child)
      if (codeBlock?.language === 'math') {
        return <MarkdownKatex tex={codeBlock.code} display />
      }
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
  }), [markdownConfig.highlightCode, markdownConfig.maxHighlightChars, markdownConfig.renderMermaid, markdownConfig.showCodeHeader, markdownConfig.showLineNumbers, onResourceLink])
  return (
    <div className="display-markdown">
      <MarkdownSegments components={components} config={markdownConfig} source={markdownSource} resourceResolver={resourceResolver} headingAnchorPrefix={headingAnchorPrefix} headingTargetLine={headingTargetLine} sourceLineMapping={sourceLineMapping} />
    </div>
  )
}, (previous, next) => previous.source === next.source && sameMarkdownConfig(previous.config, next.config) && previous.resourceResolver === next.resourceResolver && previous.headingAnchorPrefix === next.headingAnchorPrefix && previous.headingTargetLine === next.headingTargetLine && previous.sourceLineMapping === next.sourceLineMapping && previous.onResourceLink === next.onResourceLink)

/**
 * 超长正文的渐进渲染。
 *
 * 整篇一次性解析时，一份几百 KB 的文稿会把主线程占住到全部解析完才出现第一行字。这里先渲染第一段，其余
 * 在空闲时逐段追加——读者从最上面开始读，后面的段落在他读完第一屏之前就已经就位。
 *
 * 分片只在 segmentMarkdownSource 判定安全时发生（不含脚注与链接引用定义、不切进代码围栏、只切在真正的
 * 段落边界）；它返回单段时这里就是原来的整篇渲染，没有额外开销。
 * 每段各自输出顶层元素而不套容器，所以 .display-markdown 的垂直节奏规则照旧生效。
 */
function MarkdownSegments({
  components,
  config,
  source,
  resourceResolver,
  headingAnchorPrefix,
  headingTargetLine,
  sourceLineMapping,
}: {
  components: Components
  config: DisplayMarkdownConfig
  source: string
  resourceResolver?: MarkdownDisplayProps['resourceResolver']
  headingAnchorPrefix?: string
  headingTargetLine?: number
  sourceLineMapping?: MarkdownDisplayProps['sourceLineMapping']
}) {
  const segments = useMemo(() => segmentMarkdownSource(source), [source])
  const lineOffsets = useMemo(() => {
    if (!headingAnchorPrefix) return segments.map(() => 0)
    let offset = 0
    return segments.map((segment) => {
      const start = offset
      for (const character of segment) if (character === '\n') offset += 1
      return start
    })
  }, [segments, headingAnchorPrefix])
  const revision = useMemo(() => Symbol(`markdown-source:${source.length}`), [source])
  const [progress, setProgress] = useState(() => createMarkdownSegmentProgress(revision))
  // 只在 state 里保留轻量版本，不让上一份超长正文因渐进进度而滞留内存。
  let currentProgress = markdownSegmentProgressForRevision(progress, revision)
  // 目录可直接跳到尚未渐进排版的标题；只推进显示进度，不截断或改写原文。
  if (headingTargetLine && currentProgress.visibleCount < segments.length) {
    const targetIndex = lineOffsets.findLastIndex((offset) => offset < headingTargetLine)
    if (targetIndex >= currentProgress.visibleCount) currentProgress = { revision, visibleCount: targetIndex + 1 }
  }
  if (currentProgress !== progress) setProgress(currentProgress)
  const visibleCount = currentProgress.visibleCount
  const pending = visibleCount < segments.length

  useEffect(() => {
    if (!pending) return
    const release = () => setProgress((current) => advanceMarkdownSegmentProgress(current, revision, segments.length))
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = window.setTimeout(release, 32)
      return () => window.clearTimeout(timer)
    }
    const idle = window.requestIdleCallback(release, { timeout: 600 })
    return () => window.cancelIdleCallback(idle)
  }, [pending, revision, segments.length, visibleCount])

  if (segments.length === 1) {
    return <MarkdownSegment components={components} config={config} source={source} resourceResolver={resourceResolver} headingAnchorPrefix={headingAnchorPrefix} sourceLineMapping={sourceLineMapping} />
  }
  return (
    <>
      {segments.slice(0, visibleCount).map((segment, index) => (
        <MarkdownSegment components={components} config={config} key={index} source={segment} resourceResolver={resourceResolver} headingAnchorPrefix={headingAnchorPrefix} sourceLineOffset={lineOffsets[index]} sourceLineMapping={sourceLineMapping} />
      ))}
      {pending ? (
        <p className="display-markdown-pending" role="status" aria-live="polite">
          正在排版后续内容（{visibleCount} / {segments.length}）…
        </p>
      ) : null}
    </>
  )
}

const MARKDOWN_CONFIG_KEYS = [
  'enabled',
  'autoDetect',
  'renderMermaid',
  'maxRenderChars',
  'highlightCode',
  'showLineNumbers',
  'showCodeHeader',
  'maxHighlightChars',
  'linkify',
] as const satisfies ReadonlyArray<keyof DisplayMarkdownConfig>

const EMPTY_MARKDOWN_CONFIG: DisplayMarkdownConfig = {}

// 配置只有九个标量字段。逐字段比较比序列化整个对象便宜得多，而父组件几乎每次渲染都会传入新的对象引用。
function sameMarkdownConfig(previous?: DisplayMarkdownConfig | null, next?: DisplayMarkdownConfig | null) {
  if (previous === next) return true
  const left = previous ?? EMPTY_MARKDOWN_CONFIG
  const right = next ?? EMPTY_MARKDOWN_CONFIG
  return MARKDOWN_CONFIG_KEYS.every((key) => left[key] === right[key])
}

function MarkdownImage({ alt, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const insideLink = useContext(MarkdownInsideLinkContext)
  const [retryKey, setRetryKey] = useState(0)
  const [failedRequest, setFailedRequest] = useState<{ src: string | undefined; retryKey: number } | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [zoomed, setZoomed] = useState(false)
  // 作者没写 alt 时给空串而不是漏掉这个属性：漏掉时读屏会把整串文件名念出来。
  const description = alt ?? ''
  const requestKey = `${props.src ?? ''}:${retryKey}`
  const loaded = loadedKey === requestKey

  // 受控文件资源尚未上传或地址被拒绝时，不用空 src 请求整个页面；补充资源后自动恢复。
  if (!props.src) return <MarkdownMediaFallback label="图片地址不可用" />
  if (failedRequest && failedRequest.src === props.src && failedRequest.retryKey === retryKey) {
    return <MarkdownMediaFallback label="图片加载失败" onRetry={() => setRetryKey((key) => key + 1)} />
  }
  const frameClass = loaded ? 'display-markdown-image-frame is-loaded' : 'display-markdown-image-frame is-loading'
  const imageNode = (
    <img
      {...props}
      alt={description}
      key={retryKey}
      className="display-markdown-image"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={(event) => { props.onLoad?.(event); setLoadedKey(requestKey) }}
      onError={(event) => { props.onError?.(event); setFailedRequest({ src: props.src, retryKey }) }}
    />
  )
  // 带外链的图片 [![alt](img)](url) 保持外链语义，避免 <a> 内再嵌套交互按钮。
  if (insideLink) {
    return <span className={frameClass}>{imageNode}</span>
  }
  return (
    <>
      <NativeButton
        className={frameClass}
        type="button"
        aria-label={description ? `放大图片：${description}` : '放大图片'}
        onClick={() => setZoomed(true)}
      >
        {imageNode}
      </NativeButton>
      {zoomed && props.src ? (
        <MarkdownImageViewer src={props.src} alt={description} onClose={() => setZoomed(false)} />
      ) : null}
    </>
  )
}

function MarkdownAudio(props: AudioHTMLAttributes<HTMLAudioElement>) {
  const [retryKey, setRetryKey] = useState(0)
  const [failedRequest, setFailedRequest] = useState<{ src: string | undefined; retryKey: number } | null>(null)

  if (failedRequest && failedRequest.src === props.src && failedRequest.retryKey === retryKey) {
    return <MarkdownMediaFallback label="音频加载失败" onRetry={() => setRetryKey((key) => key + 1)} />
  }
  return <audio {...props} key={retryKey} controls preload="metadata" onError={(event) => { props.onError?.(event); setFailedRequest({ src: props.src, retryKey }) }} />
}

function MarkdownVideo(props: VideoHTMLAttributes<HTMLVideoElement>) {
  const [retryKey, setRetryKey] = useState(0)
  const [failedRequest, setFailedRequest] = useState<{ src: string | undefined; retryKey: number } | null>(null)

  if (failedRequest && failedRequest.src === props.src && failedRequest.retryKey === retryKey) {
    return <MarkdownMediaFallback label="视频加载失败" onRetry={() => setRetryKey((key) => key + 1)} />
  }
  return <video {...props} key={retryKey} controls preload="metadata" playsInline onError={(event) => { props.onError?.(event); setFailedRequest({ src: props.src, retryKey }) }} />
}

function MarkdownMediaFallback({ label, onRetry }: { label: string; onRetry?: () => void }) {
  return (
    <span className="display-markdown-media-error" role="status">
      <span>{label}</span>
      {onRetry ? <NativeButton className="native-action-button compact" type="button" onClick={onRetry}>重试</NativeButton> : null}
    </span>
  )
}

function handleMarkdownFragmentClick(event: ReactMouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const fragment = event.currentTarget.getAttribute('href') ?? ''
  const markdownRoot = event.currentTarget.closest<HTMLElement>('.display-markdown')
  if (!markdownRoot || !fragment.startsWith('#')) return
  // 同一页面可同时显示多张卡片，脚注 ID 会重复；目标必须限定在当前 Markdown 根节点内。
  const targetId = fragment.slice(1)
  const target = Array.from(markdownRoot.querySelectorAll<HTMLElement>('[id]')).find((element) => element.id === targetId)
  if (!target) return

  event.preventDefault()
  const scrollRoot = nearestMarkdownScrollRoot(markdownRoot)
  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (scrollRoot) {
    const top = scrollRoot.scrollTop + target.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top
    scrollRoot.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' })
  } else {
    target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
  }
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1
  target.focus({ preventScroll: true })
}

function nearestMarkdownScrollRoot(start: HTMLElement) {
  let element: HTMLElement | null = start
  while (element) {
    const overflowY = window.getComputedStyle(element).overflowY
    if (/(?:auto|scroll|overlay)/.test(overflowY) && element.scrollHeight > element.clientHeight) return element
    element = element.parentElement
  }
  return null
}

const MarkdownSegment = memo(function MarkdownSegment({
  components,
  config,
  source,
  resourceResolver,
  headingAnchorPrefix,
  sourceLineOffset = 0,
  sourceLineMapping,
}: {
  components: Components
  config: DisplayMarkdownConfig
  source: string
  resourceResolver?: MarkdownDisplayProps['resourceResolver']
  headingAnchorPrefix?: string
  sourceLineOffset?: number
  sourceLineMapping?: MarkdownDisplayProps['sourceLineMapping']
}) {
  const preparedSource = useMemo(() => prepareMarkdownDisplaySource(source), [source])
  const sourceLines = useMemo(() => headingAnchorPrefix ? sourceLineMapping?.(source, preparedSource) : undefined, [headingAnchorPrefix, sourceLineMapping, source, preparedSource])
  const anchoredComponents = useMemo<Components>(() => {
    if (!headingAnchorPrefix) return components
    const headings: Components = {}
    for (const tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const) {
      headings[tag] = ({ node, children, ...props }) => {
        if (!node?.position?.start.line) return createElement(tag, props, children)
        const line = (sourceLines?.get(node.position.start.line) ?? node.position.start.line) + sourceLineOffset
        return createElement(tag, { ...props, id: `${headingAnchorPrefix}-line-${line}`, 'data-source-line': line }, children)
      }
    }
    const dataLine = (line?: number) => line ? { 'data-source-line': (sourceLines?.get(line) ?? line) + sourceLineOffset } : {}
    return { ...components, ...headings,
      p({ node, children, ...props }) { return <p {...props} {...dataLine(node?.position?.start.line)}>{children}</p> },
      li({ node, children, ...props }) { return <li {...props} {...dataLine(node?.position?.start.line)}>{children}</li> },
      tr({ node, children, ...props }) { return <tr {...props} {...dataLine(node?.position?.start.line)}>{children}</tr> },
    }
  }, [components, headingAnchorPrefix, sourceLineOffset, sourceLines])
  const transformUrl = useCallback((url: string, key: string, node: { tagName?: string }) =>
    safeMarkdownUrl(resourceResolver ? resourceResolver(url, key) : url, key, node), [resourceResolver])
  // 标题行映射独立于展示归一化，文件与普通素材共用公式、代码围栏及硬换行规则。
  // 这是生产环境渲染耗时探针：Profiler 在标准生产构建中不回调，因此这里必须在 render/commit 两侧取样。
  const renderStartedAt = useRef(0)
  // eslint-disable-next-line react-hooks/refs, react-hooks/purity -- 仅写入遥测时间戳，不参与渲染结果或组件状态。
  renderStartedAt.current = performance.now()
  useLayoutEffect(() => {
    recordDisplayDuration('markdown-render', performance.now() - renderStartedAt.current)
  })
  return (
    <ReactMarkdown
      components={anchoredComponents}
      remarkPlugins={[
        [remarkGfm, { singleTilde: false }],
        remarkBreaks,
        [remarkMath, { singleDollarTextMath: true }],
        [remarkNormalizeMermaidCodeBlocks, { enabled: config.renderMermaid }],
        [remarkDisplayAutolink, { enabled: config.linkify !== false }],
      ]}
      rehypePlugins={[
        rehypeRaw,
        [rehypeSanitize, MARKDOWN_SANITIZE_SCHEMA],
      ]}
      urlTransform={transformUrl}
    >
      {preparedSource}
    </ReactMarkdown>
  )
})

function mathChildrenText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(mathChildrenText).join('')
  if (isValidElement<{ children?: ReactNode }>(children) && children.props.children != null) {
    return mathChildrenText(children.props.children)
  }
  return ''
}

function MarkdownKatex({ tex, display }: { tex: string; display: boolean }) {
  const renderKey = useMemo(() => `${display ? 'display' : 'inline'}:${tex}`, [display, tex])
  const syncHtml = useMemo(() => tex.length < KATEX_SYNC_MAX_CHARS
    ? renderKatexOnMainThread(tex, display)
    : null, [display, tex])
  const [attempt, setAttempt] = useState(0)
  const [asyncResult, setAsyncResult] = useState<{ key: string; attempt: number; html: string | null; failed: boolean } | null>(null)
  const currentResult = asyncResult?.key === renderKey && asyncResult.attempt === attempt ? asyncResult : null
  const html = syncHtml ?? currentResult?.html ?? null
  useEffect(() => {
    if (syncHtml !== null) return
    let cancelled = false
    const controller = new AbortController()
    void renderKatexSource(tex, display, controller.signal).then((result) => {
      if (!cancelled) setAsyncResult({ key: renderKey, attempt, html: result, failed: false })
    }).catch(() => {
      if (!cancelled) setAsyncResult({ key: renderKey, attempt, html: null, failed: true })
    })
    return () => { cancelled = true; controller.abort() }
  }, [attempt, display, renderKey, syncHtml, tex])
  if (!html) {
    const source = <>{tex}{currentResult?.failed ? <>
      <span role="status">（暂未完成公式渲染，已保留原文）</span>
      {canUseKatexWorker() ? <NativeButton type="button" className="native-action-button compact" onClick={() => setAttempt((current) => current + 1)}>重试公式渲染</NativeButton> : null}
    </> : null}</>
    return display ? <div className="katex-display">{source}</div> : <span>{source}</span>
  }
  // KaTeX displayMode 的 HTML 自带 katex-display，外层再套一层会让选择器和测试重复计数。
  return <span className={display ? undefined : 'display-inline-math'} dangerouslySetInnerHTML={{ __html: sanitizeKatexHtml(html) }} />
}

function sanitizeKatexHtml(html: string) {
  if (typeof window === 'undefined') return html
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  })
}

function mermaidDiagramMeta(source: string): MermaidDiagramMeta {
  const normalized = source.replace(/^\uFEFF/, '').replace(/^(?:\s*%%[^\n]*\n)*/, '').trimStart()
  const types: Array<[RegExp, string, string]> = [
    [/^(?:flowchart(?:-elk)?|graph)\b/i, 'flowchart', '流程图'],
    [/^sequenceDiagram\b/i, 'sequence', '时序图'],
    [/^classDiagram(?:-v2)?\b/i, 'class', '类图'],
    [/^stateDiagram(?:-v2)?\b/i, 'state', '状态图'],
    [/^gantt\b/i, 'gantt', '甘特图'],
    [/^erDiagram\b/i, 'er', '实体关系图'],
  ]
  const match = types.find(([pattern]) => pattern.test(normalized))
  return match ? { kind: match[1], label: match[2] } : { kind: 'diagram', label: 'Mermaid 图表' }
}

function MermaidDiagram({ source }: { source: string }) {
  const reactId = useId()
  const diagramId = useMemo(() => `display-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [reactId])
  const diagramMeta = useMemo(() => mermaidDiagramMeta(source), [source])
  const { theme, revision } = useMermaidTheme()
  const renderKey = useMemo(() => [diagramId, theme, revision, source].join('\u0000'), [diagramId, source, theme, revision])
  if (mermaidSourceExceedsLimit(source)) {
    return (
      <figure className="display-mermaid failed" data-mermaid-kind={diagramMeta.kind}>
        <figcaption className="display-mermaid-caption">
          <Network size={16} aria-hidden="true" />
          <span>{diagramMeta.label}</span>
        </figcaption>
        <div className="display-mermaid-error" role="status">
          <p>{diagramMeta.label}超过安全渲染上限，已保留 Mermaid 源码。</p>
          <pre><code className="language-mermaid">{source}</code></pre>
        </div>
      </figure>
    )
  }
  return <MermaidDiagramReader key={renderKey} diagramId={diagramId} diagramMeta={diagramMeta} renderKey={renderKey} source={source} theme={theme} />
}

function mermaidSourceExceedsLimit(source: string) {
  if (source.length > MERMAID_SOURCE_MAX_CHARS) return true
  let lines = 1
  let statements = 1
  let tokens = 0
  let insideToken = false
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index)
    if (code === 10) lines += 1
    else if (code === 59) statements += 1
    const whitespace = code === 9 || code === 10 || code === 13 || code === 32
    if (!whitespace && !insideToken) tokens += 1
    insideToken = !whitespace
    if (lines > MERMAID_SOURCE_MAX_LINES || statements > MERMAID_SOURCE_MAX_STATEMENTS || tokens > MERMAID_SOURCE_MAX_TOKENS) return true
  }
  // 一条语句可以串联大量节点；额外限制常见 Mermaid 关系运算符，避免单行链式图绕过行数和语句预算。
  let relations = 0
  const relationPattern = /-\.+-?>|--+|==+|\.\.+|->+|~{3,}/g
  while (relationPattern.exec(source)) {
    relations += 1
    if (relations > MERMAID_SOURCE_MAX_RELATIONS) return true
  }
  // flowchart 的 `A & B --> C` 会在一个关系符里批量展开节点，需单独限制批连接数量。
  let batchLinks = 0
  const batchLinkPattern = /(?<!\\)&(?![A-Za-z][A-Za-z0-9]+;|#\d+;)/g
  while (batchLinkPattern.exec(source)) {
    batchLinks += 1
    if (batchLinks > MERMAID_SOURCE_MAX_BATCH_LINKS) return true
  }
  return false
}

function MermaidDiagramReader({
  diagramId,
  diagramMeta,
  renderKey,
  source,
  theme,
}: {
  diagramId: string
  diagramMeta: MermaidDiagramMeta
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
  const [fullscreen, setFullscreen] = useState(false)
  const figureRef = useRef<HTMLElement | null>(null)
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null)
  const [fullscreenPlaceholderHeight, setFullscreenPlaceholderHeight] = useState(0)
  const restoreFullscreenFocusRef = useRef(false)
  const fullscreenScrollRef = useRef<{ element: HTMLElement; top: number; left: number } | null>(null)
  const activeState = state
  const closeFullscreen = useCallback(() => {
    restoreFullscreenFocusRef.current = true
    setFullscreen(false)
  }, [])
  const openFullscreen = useCallback(() => {
    const scrollRoot = figureRef.current ? nearestMarkdownScrollRoot(figureRef.current) : null
    fullscreenScrollRef.current = scrollRoot ? { element: scrollRoot, top: scrollRoot.scrollTop, left: scrollRoot.scrollLeft } : null
    setFullscreenPlaceholderHeight(Math.ceil(figureRef.current?.getBoundingClientRect().height ?? 0))
    setFullscreen(true)
  }, [])

  useDialogA11y({
    active: fullscreen,
    activeKey: `mermaid-fullscreen:${renderKey}`,
    onEscape: closeFullscreen,
  })

  useEffect(() => {
    if (!canRenderMermaid) return
    let cancelled = false
    let idleId: number | null = null
    let delayTimer: number | null = null

    async function renderDiagram() {
      try {
        const svg = await enqueueMermaidRender(diagramId, source, theme, () => cancelled)
        if (cancelled || svg === null) return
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

    const heavyDiagram = source.length > 12_000 || source.split('\n').length > 150
    if (heavyDiagram && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(() => { void renderDiagram() }, { timeout: 1500 })
    } else if (heavyDiagram) {
      delayTimer = window.setTimeout(() => { void renderDiagram() }, 32)
    } else {
      void renderDiagram()
    }
    return () => {
      cancelled = true
      if (idleId !== null) window.cancelIdleCallback(idleId)
      if (delayTimer !== null) window.clearTimeout(delayTimer)
    }
  }, [canRenderMermaid, diagramId, renderKey, source, theme])

  useEffect(() => {
    if (activeState.status !== 'rendered' || !hostRef.current) return
    const frame = window.requestAnimationFrame(() => {
      const svg = hostRef.current?.querySelector('svg')
      if (!svg) return
      const measured = measureMermaidSvg(svg)
      setDimensions(measured)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeState.status, activeState.svg, fullscreen, showSource])

  useEffect(() => {
    if (activeState.status !== 'rendered' || !hostRef.current) return
    const svg = hostRef.current.querySelector('svg')
    if (!svg) return
    svg.setAttribute('aria-label', diagramMeta.label)
    svg.setAttribute('focusable', 'false')
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    svg.setAttribute('role', 'img')
  }, [activeState.status, activeState.svg, diagramMeta.label, dimensions, fullscreen, scale, showSource])

  useEffect(() => {
    if (!autoFit || !dimensions || !viewportRef.current) return
    const viewport = viewportRef.current
    let frame = 0
    // WebKit 会在 ResizeObserver 回调内同步改尺寸时报告循环更新，统一延后到下一帧并跳过相同值。
    const fit = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        const nextScale = fitMermaidScale(viewport.clientWidth, dimensions.width)
        setScale((current) => current === nextScale ? current : nextScale)
      })
    }
    fit()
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
  }, [autoFit, dimensions, fullscreen])

  useEffect(() => {
    if (fullscreen || !restoreFullscreenFocusRef.current) return
    const frame = window.requestAnimationFrame(() => {
      fullscreenButtonRef.current?.focus({ preventScroll: true })
      // WebKit 在占位与图表换回时仍可能调整滚动锚点，随焦点一起恢复原阅读位置。
      const scroll = fullscreenScrollRef.current
      if (scroll?.element.isConnected) {
        scroll.element.scrollTop = scroll.top
        scroll.element.scrollLeft = scroll.left
      }
      fullscreenScrollRef.current = null
      restoreFullscreenFocusRef.current = false
    })
    return () => window.cancelAnimationFrame(frame)
  }, [fullscreen])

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
  // 中文注释：总览可以缩小超宽图；原始字号停止自动适宽，调整窗口后仍可滚动逐节点阅读。
  const readOriginalDiagram = () => {
    setAutoFit(false)
    setScale(1)
  }
  const scalePercent = scale < 0.1 ? Math.round(scale * 10_000) / 100 : Math.round(scale * 100)
  const handleViewportKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.defaultPrevented || event.nativeEvent.isComposing
      || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      updateScale(MERMAID_ZOOM_STEP)
    } else if (event.key === '-') {
      event.preventDefault()
      updateScale(-MERMAID_ZOOM_STEP)
    } else if (event.key === '0') {
      event.preventDefault()
      fitDiagram()
    } else if (event.key === '1') {
      event.preventDefault()
      readOriginalDiagram()
    } else {
      scrollableKeyDown(event)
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
        <span>{diagramMeta.label}</span>
        {activeState.status === 'rendered' ? (
          <span className="display-mermaid-scale" role="status" aria-label={`当前缩放 ${scalePercent}%`} aria-live="polite">{scalePercent}%</span>
        ) : null}
      </figcaption>
      {activeState.status === 'rendered' ? (
        <div className="display-mermaid-toolbar" role="toolbar" aria-label={`${diagramMeta.label}浏览工具`}>
          <NativeTooltip label={showSource ? `显示${diagramMeta.label}` : '查看源码'}>
            <NativeButton
              className="native-icon-action compact display-mermaid-action"
              aria-label={showSource ? `显示${diagramMeta.label}` : '查看 Mermaid 源码'}
              aria-pressed={showSource}
              onClick={() => setShowSource((current) => !current)}
            >
              <Code2 size={15} aria-hidden="true" />
            </NativeButton>
          </NativeTooltip>
          <NativeTooltip label="缩小">
            <NativeButton
              className="native-icon-action compact display-mermaid-action"
              aria-label={`缩小${diagramMeta.label}`}
              disabled={showSource || scale <= MERMAID_ZOOM_MIN}
              onClick={() => updateScale(-MERMAID_ZOOM_STEP)}
            >
              <Minus size={15} aria-hidden="true" />
            </NativeButton>
          </NativeTooltip>
          <NativeTooltip label="放大">
            <NativeButton
              className="native-icon-action compact display-mermaid-action"
              aria-label={`放大${diagramMeta.label}`}
              disabled={showSource || scale >= MERMAID_ZOOM_MAX}
              onClick={() => updateScale(MERMAID_ZOOM_STEP)}
            >
              <Plus size={15} aria-hidden="true" />
            </NativeButton>
          </NativeTooltip>
          <NativeTooltip label="原始字号（快捷键 1）">
            <NativeButton
              className="native-icon-action compact display-mermaid-action"
              aria-label={`按原始字号阅读${diagramMeta.label}`}
              aria-pressed={!autoFit && scale === 1}
              disabled={showSource}
              onClick={readOriginalDiagram}
            >
              1:1
            </NativeButton>
          </NativeTooltip>
          <NativeTooltip label="适应宽度（快捷键 0）">
            <NativeButton
              className="native-icon-action compact display-mermaid-action"
              aria-label={`使${diagramMeta.label}适应宽度`}
              aria-pressed={autoFit}
              disabled={showSource}
              onClick={fitDiagram}
            >
              <StretchHorizontal size={15} aria-hidden="true" />
            </NativeButton>
          </NativeTooltip>
          <NativeTooltip label={fullscreen ? '退出全屏（Esc）' : '全屏查看'}>
            <NativeButton
              ref={fullscreenButtonRef}
              className="native-icon-action compact display-mermaid-action"
              aria-label={fullscreen ? `退出${diagramMeta.label}全屏` : `全屏查看${diagramMeta.label}`}
              aria-pressed={fullscreen}
              onClick={fullscreen ? closeFullscreen : openFullscreen}
            >
              {fullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Scan size={15} aria-hidden="true" />}
            </NativeButton>
          </NativeTooltip>
        </div>
      ) : null}
    </div>
  )

  if (!canRenderMermaid) {
    return (
      <figure className="display-mermaid failed" data-mermaid-kind={diagramMeta.kind}>
        {header}
        <div className="display-mermaid-error" role="status">
          <p>当前环境无法渲染{diagramMeta.label}，已保留 Mermaid 源码。</p>
          <pre><code className="language-mermaid">{source}</code></pre>
        </div>
      </figure>
    )
  }

  if (activeState.status === 'failed') {
    return (
      <figure className="display-mermaid failed" data-mermaid-kind={diagramMeta.kind}>
        {header}
        <div className="display-mermaid-error" role="alert">
          <p>{activeState.error}</p>
          <pre><code className="language-mermaid">{source}</code></pre>
        </div>
      </figure>
    )
  }

  const diagram = (
    <figure
      ref={figureRef}
      className={`display-mermaid ${activeState.status}${fullscreen ? ' is-fullscreen' : ''}`}
      data-mermaid-kind={diagramMeta.kind}
      data-mermaid-fullscreen={fullscreen ? '' : undefined}
      role={fullscreen ? 'dialog' : undefined}
      aria-label={fullscreen ? `${diagramMeta.label}全屏预览` : undefined}
      aria-modal={fullscreen ? true : undefined}
    >
      {header}
      {activeState.status === 'rendering' ? (
        <div className="display-mermaid-loading" role="status" aria-live="polite">
          <span className="display-mermaid-spinner" aria-hidden="true" />
          正在整理{diagramMeta.label}…
        </div>
      ) : (
        <>
          <div
            ref={viewportRef}
            className="display-mermaid-viewport"
            role="region"
            hidden={showSource}
            tabIndex={0}
            aria-label={`${diagramMeta.label}画布，可滚动浏览，加号和减号调整缩放，数字 0 查看总览，数字 1 恢复原始字号`}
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
  if (!fullscreen) return diagram
  const placeholderStyle = fullscreenPlaceholderHeight
    ? { height: `${fullscreenPlaceholderHeight}px` } satisfies CSSProperties
    : undefined
  return (
    <>
      <div className="display-mermaid-placeholder" style={placeholderStyle} aria-hidden="true" />
      <DialogPortal>{diagram}</DialogPortal>
    </>
  )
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
  if (!language && isStandaloneMermaidSource(wrappedSource)) {
    node.lang = 'mermaid'
    node.value = normalizeMermaidSource(wrappedSource)
    return [node]
  }
  if (!hasFencedMermaidSignal(wrappedSource)) return null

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

function mermaidThemeSnapshot() {
  return { theme: resolvedColorSchemeSnapshot(), revision: typeof document === 'undefined' ? '' : document.documentElement.dataset.appearanceRevision ?? '' }
}

function useMermaidTheme() {
  const [theme, setTheme] = useState(mermaidThemeSnapshot)

  useEffect(() => {
    const updateTheme = () => {
      // 主题变了，上一套解析出来的具体颜色全部作废。
      mermaidThemeVariableCache.clear()
      // 明暗不变时用户仍可更换配色：具体颜色、SVG 缓存与 Mermaid 初始化必须一起失效。
      initializedMermaidTheme = null
      const next = mermaidThemeSnapshot()
      setTheme((current) => current.theme === next.theme && current.revision === next.revision ? current : next)
    }
    updateTheme()
    return subscribeResolvedColorScheme(updateTheme)
  }, [])

  return theme
}

function enqueueMermaidRender(id: string, source: string, theme: MermaidTheme, isCancelled: () => boolean) {
  const queued = enqueueCancelableTask(
    mermaidRenderQueue,
    () => renderMermaidSvg(id, source, theme),
    isCancelled,
  )
  mermaidRenderQueue = queued.tail
  return queued.result
}

function renderMermaidSvg(id: string, source: string, theme: MermaidTheme) {
  return measureDisplayTask('mermaid-render', () => renderMermaidSvgSource(id, source, theme))
}

async function renderMermaidSvgSource(id: string, source: string, theme: MermaidTheme) {
  const { default: mermaid } = await import('mermaid')
  const themeVariables = mermaidThemeVariables(theme)
  if (initializedMermaidTheme !== theme) {
    mermaid.initialize({
      ...MERMAID_RENDER_CONFIG,
      fontFamily: themeVariables.fontFamily,
      fontSize: 15,
      theme: 'base',
      themeVariables,
      sequence: {
        ...MERMAID_RENDER_CONFIG.sequence,
        actorFontFamily: themeVariables.fontFamily,
        messageFontFamily: themeVariables.fontFamily,
        noteFontFamily: themeVariables.fontFamily,
      },
    })
    initializedMermaidTheme = theme
  }
  const result = await mermaid.render(id, source)
  return DOMPurify.sanitize(result.svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  })
}

function mermaidThemeVariables(theme: MermaidTheme) {
  const cached = mermaidThemeVariableCache.get(theme)
  if (cached) return cached
  const variables = readMermaidThemeVariables(theme)
  mermaidThemeVariableCache.set(theme, variables)
  return variables
}

// 一个探针元素上每个颜色属性能承载一个令牌。逐个「写一次、读一次」会让每个令牌都强制一次样式重算，
// 分批写满这些属性再统一读回，三十来个令牌的解析成本就从三十次重算降到三次。
const COLOR_PROBE_PROPERTIES = [
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
  'text-decoration-color',
  'caret-color',
  'column-rule-color',
] as const

function resolveThemeColorTokens(names: readonly string[]) {
  const resolved = new Map<string, string>()
  if (typeof document === 'undefined') return resolved
  const unique = [...new Set(names)]
  const probe = document.createElement('span')
  probe.style.display = 'none'
  document.documentElement.append(probe)
  const probeStyles = getComputedStyle(probe)
  for (let start = 0; start < unique.length; start += COLOR_PROBE_PROPERTIES.length) {
    const batch = unique.slice(start, start + COLOR_PROBE_PROPERTIES.length)
    batch.forEach((name, index) => probe.style.setProperty(COLOR_PROBE_PROPERTIES[index], `var(${name})`))
    batch.forEach((name, index) => {
      const value = probeStyles.getPropertyValue(COLOR_PROBE_PROPERTIES[index]).trim()
      if (value) resolved.set(name, value)
    })
  }
  probe.remove()
  return resolved
}

function readMermaidThemeVariables(theme: MermaidTheme) {
  const styles = typeof document === 'undefined' ? null : getComputedStyle(document.documentElement)
  const token = (name: string, defaultValue = '') => {
    return styles?.getPropertyValue(name).trim() || defaultValue
  }
  // 色板是 light-dark(浅, 深)，而 light-dark() 只在真正当成颜色使用时才挑边——
  // 直接读自定义属性拿到的是未解析的 light-dark(...) 字面量，mermaid 不认识。
  // 把令牌喂给隐藏探针的颜色属性，再读回计算值，就是当前主题下的实际颜色。
  //
  // 构建跑两遍：第一遍只登记用到了哪些令牌（纯对象拼装，不碰样式），批量解析后第二遍照表取值。
  // 这样新增令牌不需要同步维护一份名单，也不会为每个令牌各付一次强制样式重算。
  const requested: string[] = []
  buildMermaidThemeVariables(theme, token, (name) => {
    requested.push(name)
    return ''
  })
  const resolved = resolveThemeColorTokens(requested)
  return buildMermaidThemeVariables(
    theme,
    token,
    (name, defaultValue = 'transparent') => resolved.get(name) || defaultValue,
  )
}

function buildMermaidThemeVariables(
  theme: MermaidTheme,
  token: (name: string, defaultValue?: string) => string,
  color: (name: string, defaultValue?: string) => string,
) {
  return {
    darkMode: theme === 'dark',
    background: color('--apple-surface'),
    fontFamily: token('--apple-font', '-apple-system, BlinkMacSystemFont, sans-serif'),
    fontSize: '15px',
    fontWeight: '500',
    radius: 10,
    strokeWidth: 1,
    useGradient: false,
    dropShadow: `drop-shadow(0 3px 7px ${color('--apple-separator')})`,
    lineColor: color('--apple-accent'),
    arrowheadColor: color('--apple-accent'),
    defaultLinkColor: color('--apple-accent'),
    textColor: color('--apple-text'),
    mainBkg: color('--apple-surface-solid'),
    nodeBorder: color('--apple-separator-strong'),
    primaryBorderColor: color('--apple-separator-strong'),
    primaryColor: color('--apple-surface-solid'),
    primaryTextColor: color('--apple-text'),
    secondaryBorderColor: color('--apple-accent'),
    secondaryColor: color('--apple-action-soft'),
    secondaryTextColor: color('--apple-text'),
    tertiaryBorderColor: color('--apple-separator'),
    tertiaryColor: color('--apple-surface-secondary'),
    tertiaryTextColor: color('--apple-text-secondary'),
    clusterBkg: color('--apple-bg-elevated'),
    clusterBorder: color('--apple-separator'),
    edgeLabelBackground: color('--apple-surface-solid'),
    actorBkg: color('--apple-surface-solid'),
    actorBorder: color('--apple-accent'),
    actorTextColor: color('--apple-text'),
    actorLineColor: color('--apple-separator-strong'),
    signalColor: color('--apple-accent'),
    signalTextColor: color('--apple-text'),
    labelBoxBkgColor: color('--apple-surface-solid'),
    labelBoxBorderColor: color('--apple-separator-strong'),
    activationBkgColor: color('--apple-action-soft'),
    activationBorderColor: color('--apple-accent'),
    noteBkgColor: color('--apple-yellow-soft'),
    noteBorderColor: color('--semantic-status-warning-border'),
    noteTextColor: color('--semantic-status-warning'),
    stateBkg: color('--apple-surface-solid'),
    stateLabelColor: color('--apple-text'),
    transitionColor: color('--apple-accent'),
    transitionLabelColor: color('--apple-text-secondary'),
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
  return Math.min(availableWidth / Math.max(diagramWidth, 1), 1)
}

function clampMermaidScale(scale: number) {
  return Math.min(MERMAID_ZOOM_MAX, Math.max(MERMAID_ZOOM_MIN, Number(scale.toFixed(2))))
}
