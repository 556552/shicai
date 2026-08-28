import { Check, Copy, MoreHorizontal, Quote, RefreshCw } from 'lucide-react'
import { lazy, type MouseEvent as ReactMouseEvent, Suspense, useEffect, useRef, useState } from 'react'
import { NativeButton, NativePopover } from '../ui/native'
import type { QuoteGroup, QuoteItem } from './appSupport'
import {
  quoteSpotlightModeLabel,
  type QuoteSpotlightMode,
  type QuoteSpotlightVisibility,
} from './quoteSpotlightPreferences'
import { DEFAULT_ACTION_WORDS, useActionClickEffect } from './ActionClickEffect'

const QuoteSpotlightDetail = lazy(() => import('./QuoteSpotlightDetail'))

export type QuoteSpotlightProps = {
  busy: boolean
  currentQuote: QuoteItem | null
  enabledQuoteCount: number
  fixedQuoteId: number | null
  groups: QuoteGroup[]
  mode: QuoteSpotlightMode
  quotesPending: boolean
  selectedGroupId: number | null
  selectedGroupName: string
  statusOk: boolean
  visibility: QuoteSpotlightVisibility
  onCopy: () => void | Promise<void>
  onFixedQuoteChange: (quoteId: number | null) => void
  onManage: () => void
  onModeChange: (mode: QuoteSpotlightMode) => void
  onNext: () => void
  onOpenCurrentQuote: () => void | Promise<void>
  onSelectGroup: (groupId: number | null) => void
  onVisibilityChange: (visibility: QuoteSpotlightVisibility) => void
}

/** 内容优先的自适应语录浮带；窄屏详情自动切换为可访问 Sheet。 */
export function QuoteSpotlight(props: QuoteSpotlightProps) {
  const {
    busy,
    currentQuote,
    enabledQuoteCount,
    mode,
    quotesPending,
    selectedGroupName,
    visibility,
    onCopy,
    onNext,
    onOpenCurrentQuote,
  } = props
  const [copied, setCopied] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const detailRootRef = useRef<HTMLSpanElement | null>(null)
  const copyResetTimerRef = useRef<number | null>(null)
  const groupLabel = selectedGroupName || '语录库'
  const quoteEmpty = !currentQuote && !quotesPending && !enabledQuoteCount
  const { actionEffectLayer, triggerActionEffect } = useActionClickEffect(DEFAULT_ACTION_WORDS, Boolean(currentQuote))

  useEffect(() => () => {
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
  }, [])

  useEffect(() => {
    if (!detailOpen) return
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.quote-detail-sheet')) return
      if (!detailRootRef.current?.contains(event.target as Node)) setDetailOpen(false)
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setDetailOpen(false)
    }
    document.addEventListener('pointerdown', closeOnPointerDown, true)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnPointerDown, true)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [detailOpen])

  // 空语录不是故障：顶栏不再用红字当故障灯，入口仍在「更多 → 语录管理」。
  if (quoteEmpty) return null

  async function openDetails(event: ReactMouseEvent<HTMLButtonElement>) {
    setDetailOpen(true)
    if (currentQuote) {
      triggerActionEffect(event)
      await onOpenCurrentQuote()
    }
  }

  async function copyQuote() {
    if (!currentQuote) return
    await onCopy()
    setCopied(true)
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
    copyResetTimerRef.current = window.setTimeout(() => setCopied(false), 1200)
  }

  const detail = detailOpen ? (
    <Suspense fallback={<div className="quote-detail-loading" role="status">正在打开…</div>}>
      <QuoteSpotlightDetail
        {...props}
        copied={copied}
        onClose={() => setDetailOpen(false)}
        onCopy={() => void copyQuote()}
      />
    </Suspense>
  ) : null

  return (
    <section
      className={`quote-widget quote-widget-${visibility}`}
      aria-label="顶栏语录"
      data-empty={currentQuote ? undefined : 'true'}
      data-mode={mode}
    >
      <span
        className="quote-widget-detail-anchor"
        ref={detailRootRef}
        onKeyDown={(event) => { if (event.key === 'Escape') setDetailOpen(false) }}
      >
        <NativePopover
          className="quote-widget-popover-anchor"
          open={detailOpen}
          placement="bottom-start"
          aria-label="语录详情"
          anchor={(
            <NativeButton
              type="button"
              className="quote-widget-body quote-click-target"
              data-quote-action="detail"
              title={currentQuote ? '查看完整语录' : '打开语录详情'}
              aria-haspopup="dialog"
              aria-expanded={detailOpen}
              onClick={(event) => {
                if (detailOpen) setDetailOpen(false)
                else void openDetails(event)
              }}
            >
              <Quote className="quote-widget-icon" size={18} aria-hidden="true" />
              <span className="quote-widget-content">
                <span className="quote-widget-meta">
                  <small>{groupLabel}</small><em>{quoteSpotlightModeLabel(mode)}</em>
                </span>
                <strong>{currentQuote?.value ?? (quotesPending || enabledQuoteCount ? '正在选取语录…' : '当前还没有可用语录')}</strong>
              </span>
            </NativeButton>
          )}
        >
          {detail}
        </NativePopover>
      </span>
      <NativeButton
        className="native-icon-action quote-widget-refresh"
        data-quote-action="refresh"
        title="下一条语录"
        aria-label="下一条语录"
        onClick={onNext}
        disabled={busy || !(enabledQuoteCount || quotesPending || currentQuote)}
      >
        <RefreshCw size={17} />
      </NativeButton>
      <NativeButton
        className="native-icon-action quote-widget-copy"
        data-quote-action="copy"
        title={copied ? '已复制' : '复制当前语录'}
        aria-label={copied ? '已复制当前语录' : '复制当前语录'}
        onClick={() => void copyQuote()}
        disabled={!currentQuote}
      >
        {copied ? <Check size={17} /> : <Copy size={17} />}
      </NativeButton>
      <NativeButton
        className="native-icon-action quote-widget-more"
        data-quote-action="manage"
        title="语录选项"
        aria-label="语录选项"
        aria-haspopup="dialog"
        aria-expanded={detailOpen}
        onClick={(event) => {
          if (detailOpen) setDetailOpen(false)
          else void openDetails(event)
        }}
      >
        <MoreHorizontal size={18} />
      </NativeButton>
      {actionEffectLayer}
    </section>
  )
}
