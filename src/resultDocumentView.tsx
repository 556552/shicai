import { MoreHorizontal } from 'lucide-react'
import { Component, lazy, type ReactNode, Suspense } from 'react'
import {
  DEFAULT_MARKDOWN_RENDER_CHARS,
  normalizeDisplayConfig,
  type DisplayItem,
  type DisplayMarkdownConfig,
} from './displayEngine'
import { NativeButton, NativePopover } from './ui/native'

const LazyMarkdownDisplay = lazy(() =>
  import('./MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)

export function ResultDocumentItem({
  display,
  rawText,
  markdownConfig,
  safeRenderer,
  actionsOpen,
  children,
  onActionsOpenChange,
  onFeedback,
  onCopyDisplay,
  measureRef,
}: {
  display: DisplayItem
  rawText: string
  markdownConfig?: DisplayMarkdownConfig
  safeRenderer: boolean
  actionsOpen: boolean
  children?: ReactNode
  onActionsOpenChange: (open: boolean) => void
  onFeedback?: () => void
  onCopyDisplay?: () => void
  measureRef?: (element: HTMLElement | null) => void
}) {
  const normalizedMarkdownConfig = normalizeDisplayConfig({ markdown: markdownConfig }).markdown
  const documentMarkdownConfig = {
    ...normalizedMarkdownConfig,
    // 连续阅读以正文为主，不显示编辑器式行号；其余代码选项继续服从素材库配置。
    showLineNumbers: false,
  }
  const usesMarkdown = normalizedMarkdownConfig.enabled && rawText.length <= (normalizedMarkdownConfig.maxRenderChars ?? DEFAULT_MARKDOWN_RENDER_CHARS)
  const document = (
    <article className={`result-document-item kind-${display.kind}`} ref={measureRef} aria-label={`第 ${display.index + 1} 条生成内容`}>
      {rawText ? (
        usesMarkdown ? (
          <Suspense fallback={<pre className="result-document-raw">{rawText}</pre>}>
            <LazyMarkdownDisplay source={rawText} config={documentMarkdownConfig} />
          </Suspense>
        ) : <pre className="result-document-raw">{rawText}</pre>
      ) : null}
      {children}
      {onCopyDisplay || onFeedback ? (
        <span className="display-document-menu-anchor" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onActionsOpenChange(false)
        }}>
          <NativePopover
            open={actionsOpen}
            placement="bottom-end"
            aria-label={`第 ${display.index + 1} 条结果操作`}
            anchor={(
              <NativeButton className="native-icon-action compact" type="button" aria-label={`第 ${display.index + 1} 条结果更多操作`} aria-expanded={actionsOpen} onClick={() => onActionsOpenChange(!actionsOpen)}>
                <MoreHorizontal size={17} />
              </NativeButton>
            )}
          >
            <div className="display-card-menu">
              {onCopyDisplay ? <NativeButton type="button" onClick={() => { onActionsOpenChange(false); onCopyDisplay() }}>复制</NativeButton> : null}
              {onFeedback ? <NativeButton type="button" onClick={() => { onActionsOpenChange(false); onFeedback() }}>展示反馈</NativeButton> : null}
            </div>
          </NativePopover>
        </span>
      ) : null}
    </article>
  )
  return safeRenderer ? <ResultDocumentBoundary rawText={rawText}>{document}</ResultDocumentBoundary> : document
}

class ResultDocumentBoundary extends Component<{ rawText: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <article className="result-document-item display-document-error">
        <strong>展示失败，已切换原文</strong>
        <pre className="result-document-raw">{this.props.rawText}</pre>
      </article>
    )
  }
}
