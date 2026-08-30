import { BookOpen, Check, Copy, Pin, Quote, RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  DialogPortal,
  NativeButton,
  NativeMenu,
  NativeSegmentedControl,
  NativeSheet,
} from '../ui/native'
import '../styles/apple-quote-spotlight-detail.css'
import { quoteTags } from './appSupport'
import { useDialogA11y } from './dialogA11y'
import type { QuoteSpotlightProps } from './QuoteSpotlight'
import {
  QUOTE_SPOTLIGHT_MODE_OPTIONS,
  quoteSpotlightModeLabel,
  type QuoteSpotlightVisibility,
} from './quoteSpotlightPreferences'

type QuoteSpotlightDetailProps = Pick<
  QuoteSpotlightProps,
  | 'currentQuote'
  | 'enabledQuoteCount'
  | 'fixedQuoteId'
  | 'groups'
  | 'mode'
  | 'quotesPending'
  | 'selectedGroupId'
  | 'selectedGroupName'
  | 'statusOk'
  | 'visibility'
  | 'onFixedQuoteChange'
  | 'onManage'
  | 'onModeChange'
  | 'onNext'
  | 'onSelectGroup'
  | 'onVisibilityChange'
> & {
  copied: boolean
  onClose: () => void
  onCopy: () => void
}

const QUOTE_DETAIL_COMPACT_QUERY = '(max-width: 1023px)'

function useCompactQuoteDetail() {
  const [compact, setCompact] = useState(() => window.matchMedia(QUOTE_DETAIL_COMPACT_QUERY).matches)

  useEffect(() => {
    const query = window.matchMedia(QUOTE_DETAIL_COMPACT_QUERY)
    const sync = () => setCompact(query.matches)
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  return compact
}

function QuoteDetailContent({
  copied,
  currentQuote,
  enabledQuoteCount,
  fixedQuoteId,
  groups,
  mode,
  quotesPending,
  selectedGroupId,
  selectedGroupName,
  statusOk,
  visibility,
  onClose,
  onCopy,
  onFixedQuoteChange,
  onManage,
  onModeChange,
  onNext,
  onSelectGroup,
  onVisibilityChange,
}: QuoteSpotlightDetailProps) {
  const tags = currentQuote ? quoteTags(currentQuote) : []
  const currentIsFixed = Boolean(currentQuote && fixedQuoteId === currentQuote.id && mode === 'fixed')
  const selectedGroupHasItems = Boolean(groups.find((group) => group.id === selectedGroupId)?.itemCount)

  return (
    <div className="quote-detail-content">
      <header className="quote-detail-header">
        <span><Quote size={17} /><strong>{selectedGroupName || '语录'}</strong></span>
        <NativeButton className="native-icon-action compact" title="关闭语录详情" aria-label="关闭语录详情" onClick={onClose}>
          <X size={16} />
        </NativeButton>
      </header>

      {currentQuote ? (
        <>
          <blockquote>{currentQuote.value}</blockquote>
          {tags.length ? (
            <div className="quote-detail-tags" aria-label="语录标签">
              {tags.map((tag) => <span key={tag}>#{tag}</span>)}
            </div>
          ) : null}
          <div className="quote-detail-actions">
            <NativeButton className="native-action-button" onClick={onCopy}>
              {copied ? <Check size={17} /> : <Copy size={17} />}<span>{copied ? '已复制' : '复制'}</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={onNext} disabled={!(enabledQuoteCount || quotesPending || currentQuote || selectedGroupHasItems)}>
              <RefreshCw size={17} /><span>下一条</span>
            </NativeButton>
            <NativeButton
              className={currentIsFixed ? 'native-action-button primary' : 'native-action-button'}
              title={currentIsFixed ? '取消所有设备的固定展示' : '固定到所有设备的顶栏'}
              onClick={() => onFixedQuoteChange(currentIsFixed ? null : currentQuote.id)}
              disabled={!currentQuote.enabled}
            >
              <Pin size={17} fill={currentIsFixed ? 'currentColor' : 'none'} /><span>{currentIsFixed ? '取消固定' : '固定'}</span>
            </NativeButton>
          </div>
        </>
      ) : (
        <div className="quote-detail-empty">
          <Quote size={24} />
          <strong>{quotesPending ? '正在载入语录…' : groups.length ? '当前还没有可用语录' : '先创建语录库'}</strong>
          <span>{quotesPending ? '语录条目还在同步，稍后会自动出现。' : groups.length ? '当前语录库还没有可用内容。' : '创建语录库并添加第一条语录。'}</span>
        </div>
      )}

      <section className="quote-detail-settings" aria-label="语录展示设置">
        <label>
          <span>语录库</span>
          <NativeMenu
            aria-label="选择语录库"
            value={selectedGroupId ?? ''}
            onChange={(event) => onSelectGroup(Number(event.target.value) || null)}
            disabled={!statusOk || !groups.length}
          >
            {groups.length ? groups.map((group) => (
              <option value={group.id} key={group.id}>{group.name}</option>
            )) : <option value="">暂无语录库</option>}
          </NativeMenu>
        </label>
        <div className="quote-detail-mode-row">
          <span>展示方式</span>
          <NativeSegmentedControl
            label="语录展示方式"
            value={mode}
            onChange={onModeChange}
            options={QUOTE_SPOTLIGHT_MODE_OPTIONS.map((option) => ({
              ...option,
              disabled: option.value === 'fixed' && !currentQuote?.enabled,
            }))}
          />
        </div>
        <label>
          <span>顶栏密度</span>
          <NativeMenu
            aria-label="顶栏语录密度"
            value={visibility}
            onChange={(event) => onVisibilityChange(event.target.value as QuoteSpotlightVisibility)}
          >
            <option value="auto">自适应</option>
            <option value="compact">紧凑</option>
            <option value="hidden">隐藏</option>
          </NativeMenu>
        </label>
      </section>

      <NativeButton
        className="native-action-button quote-detail-manage"
        onClick={() => { onClose(); onManage() }}
        disabled={!statusOk}
      >
        <BookOpen size={17} /><span>管理语录库</span>
      </NativeButton>
      <span className="visually-hidden" role="status" aria-live="polite">{copied ? '已复制当前语录' : ''}</span>
    </div>
  )
}

/** 详情与其样式只在用户打开语录时加载，避免增加首屏成本。 */
export default function QuoteSpotlightDetail(props: QuoteSpotlightDetailProps) {
  const compact = useCompactQuoteDetail()
  useDialogA11y({
    active: compact,
    activeKey: `quote-detail:${props.currentQuote?.id ?? 'empty'}`,
    onEscape: props.onClose,
    rootSelectors: ['.quote-detail-overlay'],
  })

  const content = <QuoteDetailContent {...props} />
  if (!compact) return content

  const groupLabel = props.selectedGroupName || '语录库'
  return (
    <DialogPortal>
      <NativeSheet
        className="quote-detail-sheet"
        overlayClassName="quote-detail-overlay"
        label="语录详情"
        onClose={props.onClose}
        title="当前语录"
        description={`${groupLabel} · ${quoteSpotlightModeLabel(props.mode)}`}
      >
        {content}
      </NativeSheet>
    </DialogPortal>
  )
}
