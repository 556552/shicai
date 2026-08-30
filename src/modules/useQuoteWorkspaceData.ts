import { useMemo } from 'react'
import type { AppData } from './appSupport'

type QuoteWorkspaceOptions = {
  data: AppData | null
  currentQuoteId: number | null
  selectedQuoteGroupId: number | null
}

/** 首屏只派生顶栏所需数据；管理器的分页与筛选留在懒加载模块。 */
export function useQuoteWorkspaceData(options: QuoteWorkspaceOptions) {
  const selectedQuoteGroup = useMemo(
    () => options.data?.quoteGroups.find((group) => group.id === options.selectedQuoteGroupId) ?? null,
    [options.data?.quoteGroups, options.selectedQuoteGroupId],
  )
  const quoteItemsForGroup = useMemo(
    () => options.data?.quoteItems.filter((item) => item.groupId === options.selectedQuoteGroupId) ?? [],
    [options.data?.quoteItems, options.selectedQuoteGroupId],
  )
  const enabledQuoteItems = useMemo(
    () => quoteItemsForGroup.filter((item) => item.enabled && item.value.trim()),
    [quoteItemsForGroup],
  )
  const selectableQuoteItems = useMemo(
    () => enabledQuoteItems.filter((item) => Number.isFinite(item.weight) && item.weight > 0),
    [enabledQuoteItems],
  )
  const currentQuote = useMemo(
    () => options.data?.quoteItems.find((item) => item.id === options.currentQuoteId) ?? null,
    [options.currentQuoteId, options.data?.quoteItems],
  )

  return { currentQuote, enabledQuoteItems, quoteItemsForGroup, selectableQuoteItems, selectedQuoteGroup }
}
