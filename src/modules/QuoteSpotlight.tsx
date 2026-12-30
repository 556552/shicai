import { Check } from 'lucide-react'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import bookAsset from '../assets/generator/book-open-text.svg'
import historyAsset from '../assets/generator/history.svg'
import fileAsset from '../assets/system/file-text.svg'
import moreAsset from '../assets/common/more-horizontal.svg'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { NativeButton, NativePopover } from '../ui/native'
import type { QuoteGroup, QuoteItem } from './appSupport'
import {
  type QuoteSpotlightMode,
  type QuoteSpotlightVisibility,
} from './quoteSpotlightPreferences'

const QUOTE_DETAIL_COMPACT_QUERY = '(max-width: 1023px)'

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
    groups,
    mode,
    quotesPending,
    selectedGroupId,
    visibility,
    onCopy,
    onNext,
    onOpenCurrentQuote,
  } = props
  const [copied, setCopied] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [compactDetail, setCompactDetail] = useState(() => typeof window !== 'undefined' && window.matchMedia(QUOTE_DETAIL_COMPACT_QUERY).matches)
  const detailRootRef = useRef<HTMLSpanElement | null>(null)
  const copyResetTimerRef = useRef<number | null>(null)
  const selectedGroupHasItems = Boolean(groups.find((group) => group.id === selectedGroupId)?.itemCount)
  const quoteEmpty = !currentQuote && !quotesPending && !enabledQuoteCount && !selectedGroupHasItems

  useEffect(() => {
    const query = window.matchMedia(QUOTE_DETAIL_COMPACT_QUERY)
    const sync = () => setCompactDetail(query.matches)
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  useEffect(() => () => {
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
  }, [])

  useEffect(() => {
    if (!detailOpen) return
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && (event.target.closest('.quote-detail-sheet') || event.target.closest('.quote-widget-more'))) return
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

  async function openDetails() {
    setDetailOpen(true)
    if (currentQuote) await onOpenCurrentQuote()
  }

  async function copyQuote() {
    if (!currentQuote) return
    await onCopy()
    setCopied(true)
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
    copyResetTimerRef.current = window.setTimeout(() => setCopied(false), 1200)
  }

  const detail = detailOpen ? (
    <Suspense fallback={compactDetail ? null : <div className="quote-detail-loading native-loading-status" role="status">正在打开…</div>}>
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
          open={detailOpen && !compactDetail}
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
              onClick={() => {
                if (detailOpen) setDetailOpen(false)
                else void openDetails()
              }}
            >
              <NativeAssetIcon className="quote-widget-icon" asset={bookAsset} size={22} />
              <span className="quote-widget-content">
                <strong>{currentQuote ? `${currentQuote.value}${currentQuote.tags?.length ? ` ${currentQuote.tags.map((tag) => `#${tag}`).join(' ')}` : ''}` : (quotesPending || enabledQuoteCount ? '正在选取语录…' : '当前还没有可用语录')}</strong>
              </span>
            </NativeButton>
          )}
        >
          {compactDetail ? null : detail}
        </NativePopover>
        {compactDetail ? detail : null}
      </span>
      <NativeButton
        className="native-icon-action quote-widget-refresh"
        data-quote-action="refresh"
        title="下一条语录"
        aria-label="下一条语录"
        onClick={onNext}
        disabled={busy || !(enabledQuoteCount || quotesPending || currentQuote || selectedGroupHasItems)}
      >
        <NativeAssetIcon asset={historyAsset} size={18} />
      </NativeButton>
      <NativeButton
        className="native-icon-action quote-widget-copy"
        data-quote-action="copy"
        title={copied ? '已复制' : '复制当前语录'}
        aria-label={copied ? '已复制当前语录' : '复制当前语录'}
        onClick={() => void copyQuote()}
        disabled={!currentQuote}
      >
        {copied ? <Check size={18} /> : <NativeAssetIcon asset={fileAsset} size={18} />}
      </NativeButton>
      <NativeButton
        className="native-icon-action quote-widget-more"
        data-quote-action="manage"
        title="语录选项"
        aria-label="语录选项"
        aria-haspopup="dialog"
        aria-expanded={detailOpen}
        onClick={() => {
          if (detailOpen) setDetailOpen(false)
          else void openDetails()
        }}
      >
        <NativeAssetIcon asset={moreAsset} size={18} />
      </NativeButton>
    </section>
  )
}
