import { BookOpen, Copy, Quote, RefreshCw } from 'lucide-react'
import { NativeButton, NativeMenu } from '../ui/native'
import type { QuoteGroup, QuoteItem } from './appSupport'

export type QuoteSpotlightProps = {
  busy: boolean
  currentQuote: QuoteItem | null
  enabledQuoteCount: number
  groups: QuoteGroup[]
  selectedGroupId: number | null
  selectedGroupName: string
  statusOk: boolean
  onCopy: () => void | Promise<void>
  onManage: () => void
  onRecordClick: () => void | Promise<void>
  onRefresh: () => void
  onSelectGroup: (groupId: number | null) => void
}

/** 常驻展示当前语录，完整管理界面仍按需加载，避免增加首屏体积。 */
export function QuoteSpotlight({
  busy,
  currentQuote,
  enabledQuoteCount,
  groups,
  selectedGroupId,
  selectedGroupName,
  statusOk,
  onCopy,
  onManage,
  onRecordClick,
  onRefresh,
  onSelectGroup,
}: QuoteSpotlightProps) {
  const unavailable = !statusOk || busy
  const groupLabel = selectedGroupName || '语录库'

  return (
    <section className="quote-widget" aria-label="随机语录" data-empty={currentQuote ? undefined : 'true'}>
      <Quote size={18} aria-hidden="true" />
      <NativeButton
        type="button"
        className="quote-widget-body quote-click-target"
        title={currentQuote ? '记录语录点击' : '打开语录管理'}
        onClick={() => { if (currentQuote) void onRecordClick(); else onManage() }}
        disabled={unavailable}
      >
        <span>{currentQuote ? `${groupLabel} · 点击 ${currentQuote.clickCount ?? 0}` : groupLabel}</span>
        <strong aria-live="polite">{currentQuote?.value ?? '暂无可用语录，点击添加'}</strong>
      </NativeButton>
      <NativeMenu
        className="quote-widget-group"
        aria-label="选择语录库"
        title="选择语录库"
        value={selectedGroupId ?? ''}
        onChange={(event) => onSelectGroup(Number(event.target.value) || null)}
        disabled={unavailable || !groups.length}
      >
        {groups.length ? groups.map((group) => (
          <option value={group.id} key={group.id}>{group.name}</option>
        )) : <option value="">暂无语录库</option>}
      </NativeMenu>
      <NativeButton
        className="native-icon-action quote-widget-refresh"
        data-quote-action="refresh"
        title="随机刷新语录"
        aria-label="随机刷新语录"
        onClick={onRefresh}
        disabled={unavailable || !enabledQuoteCount}
      >
        <RefreshCw size={17} />
      </NativeButton>
      <NativeButton
        className="native-icon-action quote-widget-copy"
        data-quote-action="copy"
        title="复制当前语录"
        aria-label="复制当前语录"
        onClick={() => void onCopy()}
        disabled={!currentQuote}
      >
        <Copy size={17} />
      </NativeButton>
      <NativeButton
        className="native-icon-action quote-widget-manage"
        data-quote-action="manage"
        title="管理语录库"
        aria-label="管理语录库"
        onClick={onManage}
        disabled={unavailable}
      >
        <BookOpen size={17} />
      </NativeButton>
    </section>
  )
}
