import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { QuoteItem } from './appSupport'
import {
  writeQuoteSpotlightPreference,
  type QuoteSpotlightMode,
  type QuoteSpotlightPreference,
  type QuoteSpotlightVisibility,
} from './quoteSpotlightPreferences'

const loadQuoteSpotlightSelection = () => import('./quoteSpotlightSelection')
const QUOTE_RECENT_LIMIT = 20

type QuoteSpotlightControllerOptions = {
  currentQuote: QuoteItem | null
  currentQuoteId: number | null
  enabledQuoteItems: QuoteItem[]
  onNotice: (message: string) => void
  preference: QuoteSpotlightPreference
  selectedGroupId: number | null
  setCurrentQuoteId: Dispatch<SetStateAction<number | null>>
  setPreference: Dispatch<SetStateAction<QuoteSpotlightPreference>>
  setSelectedGroupId: Dispatch<SetStateAction<number | null>>
}

/** 统一处理语录展示偏好、每日稳定选择、近期去重与语录库切换。 */
export function useQuoteSpotlightController({
  currentQuote,
  currentQuoteId,
  enabledQuoteItems,
  onNotice,
  preference,
  selectedGroupId,
  setCurrentQuoteId,
  setPreference,
  setSelectedGroupId,
}: QuoteSpotlightControllerOptions) {
  const recentQuoteIdsRef = useRef<number[]>([])

  useEffect(() => {
    const fixedQuote = enabledQuoteItems.find((item) => item.id === preference.fixedQuoteId)
    if (preference.mode === 'fixed' && fixedQuote) {
      if (fixedQuote.id === currentQuoteId) return
      const timer = window.setTimeout(() => setCurrentQuoteId(fixedQuote.id), 0)
      return () => window.clearTimeout(timer)
    }
    if (preference.mode === 'random' && enabledQuoteItems.some((item) => item.id === currentQuoteId)) return

    let cancelled = false
    void loadQuoteSpotlightSelection().then(({ dailyWeightedQuote, localQuoteDayKey, nextWeightedQuote }) => {
      const nextQuote = preference.mode === 'random'
        ? nextWeightedQuote(enabledQuoteItems, new Set(recentQuoteIdsRef.current))
        : dailyWeightedQuote(enabledQuoteItems, localQuoteDayKey(), selectedGroupId)
      if (!cancelled) setCurrentQuoteId(nextQuote?.id ?? null)
    }).catch(() => {
      if (!cancelled) setCurrentQuoteId(enabledQuoteItems[0]?.id ?? null)
    })
    return () => { cancelled = true }
  }, [currentQuoteId, enabledQuoteItems, preference.fixedQuoteId, preference.mode, selectedGroupId, setCurrentQuoteId])

  useEffect(() => {
    writeQuoteSpotlightPreference({ ...preference, selectedGroupId })
  }, [preference, selectedGroupId])

  useEffect(() => {
    if (preference.mode !== 'fixed') return
    if (enabledQuoteItems.some((item) => item.id === preference.fixedQuoteId)) return
    const timer = window.setTimeout(() => {
      setPreference((current) => {
        if (current.mode !== 'fixed') return current
        const next = { ...current, fixedQuoteId: null, mode: 'daily' as const }
        writeQuoteSpotlightPreference(next)
        return next
      })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [enabledQuoteItems, preference.fixedQuoteId, preference.mode, setPreference])

  useEffect(() => {
    if (preference.mode !== 'daily') return
    const tomorrow = new Date()
    tomorrow.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setCurrentQuoteId(null), tomorrow.getTime() - Date.now() + 100)
    return () => window.clearTimeout(timer)
  }, [preference.mode, selectedGroupId, setCurrentQuoteId])

  function updatePreference(
    partial: Partial<Pick<QuoteSpotlightPreference, 'fixedQuoteId' | 'mode' | 'visibility'>>,
  ) {
    setPreference((current) => {
      const next = { ...current, ...partial }
      writeQuoteSpotlightPreference(next)
      return next
    })
  }

  function selectGroup(groupId: number | null) {
    recentQuoteIdsRef.current = []
    setPreference((current) => {
      const next = { ...current, selectedGroupId: groupId }
      writeQuoteSpotlightPreference(next)
      return next
    })
    setSelectedGroupId(groupId)
    setCurrentQuoteId(null)
  }

  async function refresh() {
    if (!enabledQuoteItems.length) {
      onNotice('当前语录库没有可用语录')
      return
    }
    if (currentQuoteId) {
      recentQuoteIdsRef.current = [...recentQuoteIdsRef.current, currentQuoteId].slice(-QUOTE_RECENT_LIMIT)
    }
    const nextQuote = await loadQuoteSpotlightSelection()
      .then(({ nextWeightedQuote }) => nextWeightedQuote(enabledQuoteItems, new Set(recentQuoteIdsRef.current)))
      .catch(() => enabledQuoteItems.find((item) => item.id !== currentQuoteId) ?? enabledQuoteItems[0])
    if (!nextQuote) return
    updatePreference({ mode: 'random' })
    setCurrentQuoteId(nextQuote.id)
  }

  function changeMode(mode: QuoteSpotlightMode) {
    if (mode === 'fixed') {
      if (!currentQuote) return
      updatePreference({ fixedQuoteId: currentQuote.id, mode })
      return
    }
    updatePreference({ mode })
    if (mode === 'daily') setCurrentQuoteId(null)
  }

  function changeFixedQuote(quoteId: number | null) {
    if (quoteId) {
      updatePreference({ fixedQuoteId: quoteId, mode: 'fixed' })
      setCurrentQuoteId(quoteId)
      return
    }
    updatePreference({ fixedQuoteId: null, mode: 'daily' })
    setCurrentQuoteId(null)
  }

  function changeVisibility(visibility: QuoteSpotlightVisibility) {
    updatePreference({ visibility })
  }

  return { changeFixedQuote, changeMode, changeVisibility, refresh, selectGroup, updatePreference }
}
