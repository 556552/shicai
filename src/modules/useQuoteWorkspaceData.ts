import { useMemo } from 'react'
import {
  normalizedWeight,
  quoteTags,
  timeValue,
  uniqueTags,
  type AppData,
  type QuoteSortMode,
  type QuoteStatusFilter,
} from './appSupport'

type QuoteWorkspaceOptions = {
  data: AppData | null
  currentQuoteId: number | null
  selectedQuoteGroupId: number | null
  quoteSearchTerm: string
  quoteSortMode: QuoteSortMode
  quoteStatusFilter: QuoteStatusFilter
  quoteTagFilter: string
}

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
  const quoteTagOptions = useMemo(() => uniqueTags(quoteItemsForGroup.flatMap(quoteTags)), [quoteItemsForGroup])
  const quoteWeightSummary = useMemo(() => {
    const enabled = quoteItemsForGroup.filter((item) => item.enabled)
    return {
      totalWeight: enabled.reduce((sum, item) => sum + normalizedWeight(item.weight), 0),
      pinnedCount: quoteItemsForGroup.filter((item) => item.pinned).length,
    }
  }, [quoteItemsForGroup])
  const filteredQuoteItems = useMemo(() => {
    const keyword = options.quoteSearchTerm.trim().toLowerCase()
    return quoteItemsForGroup
      .filter((item) => {
        if (options.quoteStatusFilter === 'enabled' && !item.enabled) return false
        if (options.quoteStatusFilter === 'disabled' && item.enabled) return false
        if (options.quoteStatusFilter === 'pinned' && !item.pinned) return false
        const tags = quoteTags(item)
        if (options.quoteTagFilter && !tags.includes(options.quoteTagFilter)) return false
        return !keyword || item.value.toLowerCase().includes(keyword) || tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
      })
      .sort((left, right) => {
        if (options.quoteSortMode === 'created_desc') return timeValue(right.createdAt) - timeValue(left.createdAt)
        if (options.quoteSortMode === 'weight_desc') return normalizedWeight(right.weight) - normalizedWeight(left.weight)
        if (options.quoteSortMode === 'weight_asc') return normalizedWeight(left.weight) - normalizedWeight(right.weight)
        if (options.quoteSortMode === 'pinned_first') return Number(right.pinned) - Number(left.pinned)
        return timeValue(right.updatedAt) - timeValue(left.updatedAt)
      })
  }, [options.quoteSearchTerm, options.quoteSortMode, options.quoteStatusFilter, options.quoteTagFilter, quoteItemsForGroup])
  const currentQuote = useMemo(
    () => options.data?.quoteItems.find((item) => item.id === options.currentQuoteId) ?? null,
    [options.currentQuoteId, options.data?.quoteItems],
  )

  return { currentQuote, enabledQuoteItems, filteredQuoteItems, quoteItemsForGroup, quoteTagOptions, quoteWeightSummary, selectedQuoteGroup }
}
