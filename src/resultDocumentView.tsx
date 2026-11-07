import { MoreHorizontal } from 'lucide-react'
import { Component, lazy, type ReactNode, Suspense, useMemo, useState } from 'react'
import {
  markdownFallbackNotice,
  markdownRenderDecision,
  normalizeDisplayConfig,
  type DisplayItem,
  type DisplayMarkdownConfig,
} from './displayEngine'
import { copyRenderedElement, DISPLAY_CARD_SELECTOR } from './richCopy'
import { runUiAction } from './ui/asyncAction'
import { NativeButton, NativePopover } from './ui/native'

const LazyMarkdownDisplay = lazy(() =>
  import('./MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)
const LazyDisplayPlainBody = lazy(() =>
  import('./DisplayLinkifiedText').then((module) => ({ default: module.DisplayPlainBody })),
)

export function ResultDocumentItem({
  display,
  rawText,
  heading,
  plain = false,
  markdownConfig,
  allowComplexMarkdown = false,
  readerClassName = '',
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
  heading?: string
  plain?: boolean
  markdownConfig?: DisplayMarkdownConfig
  allowComplexMarkdown?: boolean
  /** 阅读字号与行距档位的类名；连续阅读同样要跟随素材库的阅读设置。 */
  readerClassName?: string
  safeRenderer: boolean
  actionsOpen: boolean
  children?: ReactNode
  onActionsOpenChange: (open: boolean) => void
  onFeedback?: () => void
  onCopyDisplay?: () => void
  measureRef?: (element: HTMLElement | null) => void
}) {
  const [forcedMarkdownText, setForcedMarkdownText] = useState('')
  const normalizedMarkdownConfig = useMemo(
    () => normalizeDisplayConfig({ markdown: markdownConfig }).markdown,
    [markdownConfig],
  )
  const documentMarkdownConfig = useMemo(
    () => ({
      ...normalizedMarkdownConfig,
      // 连续阅读以正文为主，不显示编辑器式行号；其余代码选项继续服从素材库配置。
      showLineNumbers: false,
    }),
    [normalizedMarkdownConfig],
  )
  const markdownDecision = useMemo(
    () => markdownRenderDecision(rawText, display.kind, normalizedMarkdownConfig, {
      allowComplex: allowComplexMarkdown || forcedMarkdownText === rawText,
      force: forcedMarkdownText === rawText,
    }),
    [allowComplexMarkdown, display.kind, forcedMarkdownText, normalizedMarkdownConfig, rawText],
  )
  const rendererResetKey = `${forcedMarkdownText === rawText ? 'forced' : 'auto'}:${JSON.stringify(documentMarkdownConfig)}`
  const fallbackNotice = plain ? null : markdownFallbackNotice(markdownDecision)
  const document = (
    <article className={['result-document-item', `kind-${display.kind}`, readerClassName].filter(Boolean).join(' ')} ref={measureRef} aria-label={`第 ${display.index + 1} 条生成内容`}>
      {heading ? <h3 className="result-document-heading">{heading}</h3> : null}
      {fallbackNotice ? (
        <div className="display-markdown-fallback" role="status">
          <span>{fallbackNotice.message}</span>
          {fallbackNotice.canForce ? (
            <NativeButton className="native-action-button compact" type="button" onClick={() => setForcedMarkdownText(rawText)}>尝试排版</NativeButton>
          ) : null}
        </div>
      ) : null}
      {rawText ? (
        !plain && markdownDecision.render ? (
          <Suspense fallback={<pre className="result-document-raw">{rawText}</pre>}>
            <LazyMarkdownDisplay source={rawText} config={documentMarkdownConfig} />
          </Suspense>
        ) : (
          <Suspense fallback={<pre className="result-document-raw">{rawText}</pre>}>
            <LazyDisplayPlainBody
              className="result-document-raw"
              enabled={!plain && documentMarkdownConfig.linkify !== false && display.kind !== 'code'}
              text={rawText}
            />
          </Suspense>
        )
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
              {/* 复制排版取这一条渲染后的 DOM，粘到文档里保留标题、列表与表格。 */}
              <NativeButton type="button" onClick={(event) => {
                const article = event.currentTarget.closest(DISPLAY_CARD_SELECTOR)
                onActionsOpenChange(false)
                runUiAction(() => copyRenderedElement(article, rawText))
              }}>复制排版</NativeButton>
              {onFeedback ? <NativeButton type="button" onClick={() => { onActionsOpenChange(false); onFeedback() }}>展示反馈</NativeButton> : null}
            </div>
          </NativePopover>
        </span>
      ) : null}
    </article>
  )
  return safeRenderer ? <ResultDocumentBoundary rawText={rawText} resetKey={rendererResetKey}>{document}</ResultDocumentBoundary> : document
}

class ResultDocumentBoundary extends Component<{ rawText: string; resetKey: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidUpdate(previous: Readonly<{ rawText: string; resetKey: string; children: ReactNode }>) {
    if (this.state.failed && (previous.rawText !== this.props.rawText || previous.resetKey !== this.props.resetKey)) {
      this.setState({ failed: false })
    }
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
