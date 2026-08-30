import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { AppData, AppSettings, QuoteItem } from './appSupport'
import {
  writeQuoteSpotlightPreference,
  type QuoteSpotlightMode,
  type QuoteSpotlightPreference,
} from './quoteSpotlightPreferences'

const loadQuoteSpotlightSelection = () => import('./quoteSpotlightSelection')
const loadQuoteSpotlightSync = () => import('./quoteSpotlightSync')
const QUOTE_RECENT_LIMIT = 20

type QuoteSpotlightControllerOptions = {
  currentQuote: QuoteItem | null
  currentQuoteId: number | null
  appSettings: AppSettings | null
  /** 启用条目可用于固定展示，权重为 0 时仍然有效。 */
  enabledQuoteItems: QuoteItem[]
  onNotice: (message: string) => void
  pickQuote: (payload: {
    groupId: number
    mode: QuoteSpotlightMode
    dayKey: string
    recentIds: number[]
    fixedQuoteId: number | null
  }) => Promise<QuoteItem | null>
  preference: QuoteSpotlightPreference
  savePreference: (preference: QuoteSpotlightPreference) => Promise<QuoteSpotlightPreference>
  /** 随机与每日模式只从正权重条目中抽取。 */
  selectableQuoteItems: QuoteItem[]
  selectedGroupId: number | null
  setAppData: Dispatch<SetStateAction<AppData | null>>
  setCurrentQuoteId: Dispatch<SetStateAction<number | null>>
  setPreference: Dispatch<SetStateAction<QuoteSpotlightPreference>>
  setSelectedGroupId: Dispatch<SetStateAction<number | null>>
}

/** 统一处理语录展示偏好、每日稳定选择、近期去重与语录库切换。 */
export function useQuoteSpotlightController({
  currentQuote,
  currentQuoteId,
  appSettings,
  enabledQuoteItems,
  onNotice,
  pickQuote,
  preference,
  savePreference,
  selectableQuoteItems,
  selectedGroupId,
  setAppData,
  setCurrentQuoteId,
  setPreference,
  setSelectedGroupId,
}: QuoteSpotlightControllerOptions) {
  const recentQuoteIdsRef = useRef<number[]>([])
  const automaticSelectionRef = useRef<{
    key: string
    promise: Promise<{ fixedMissing: boolean; quote: QuoteItem | null }>
  } | null>(null)

  const cacheQuote = useCallback((quote: QuoteItem) => {
    void loadQuoteSpotlightSelection().then(({ cache }) => {
      setAppData((current) => cache(current, quote))
    })
  }, [setAppData])

  const updatePreference = useCallback((
    partial: Partial<Pick<QuoteSpotlightPreference, 'fixedQuoteId' | 'mode' | 'visibility'>>,
  ) => {
    setPreference((current) => {
      return { ...current, ...partial, updatedAt: new Date().toISOString() }
    })
  }, [setPreference])

  useEffect(() => {
    const fixedQuote = enabledQuoteItems.find((item) => item.id === preference.fixedQuoteId)
    if (preference.mode === 'fixed' && fixedQuote) {
      if (fixedQuote.id === currentQuoteId) return
      queueMicrotask(() => setCurrentQuoteId(fixedQuote.id))
      return
    }
    if (preference.mode === 'random' && selectableQuoteItems.some((item) => item.id === currentQuoteId)) return
    if (preference.mode === 'daily' && selectableQuoteItems.some((item) => item.id === currentQuoteId)) return
    if (!selectedGroupId) {
      queueMicrotask(() => setCurrentQuoteId(null))
      return
    }

    let cancelled = false
    const selectionKey = JSON.stringify([
      selectedGroupId,
      preference.mode,
      preference.fixedQuoteId,
      preference.mode === 'daily' ? new Date().toLocaleDateString('en-CA') : '',
      recentQuoteIdsRef.current,
      enabledQuoteItems.map((item) => item.id),
      selectableQuoteItems.map((item) => item.id),
    ])
    // React 严格模式会重放 Effect；相同选择上下文复用同一请求，避免重复抽取并保持结果一致。
    if (automaticSelectionRef.current?.key !== selectionKey) {
      automaticSelectionRef.current = {
        key: selectionKey,
        promise: loadQuoteSpotlightSelection().then(({ resolve }) => resolve({
          fixedItems: enabledQuoteItems,
          fixedQuoteId: preference.fixedQuoteId,
          groupId: selectedGroupId,
          mode: preference.mode,
          pickQuote,
          recentIds: recentQuoteIdsRef.current,
          selectableItems: selectableQuoteItems,
        })),
      }
    }
    void automaticSelectionRef.current.promise.then(({ fixedMissing, quote }) => {
      if (quote) cacheQuote(quote)
      if (fixedMissing) updatePreference({ fixedQuoteId: null, mode: 'daily' })
      if (!cancelled) {
        if (quote && quote.groupId !== selectedGroupId) {
          setSelectedGroupId(quote.groupId)
          setPreference((current) => ({
            ...current,
            selectedGroupId: quote.groupId,
            updatedAt: new Date().toISOString(),
          }))
        }
        setCurrentQuoteId(quote?.id ?? null)
      }
    }).catch(() => {
      if (!cancelled) setCurrentQuoteId(selectableQuoteItems[0]?.id ?? null)
    })
    return () => { cancelled = true }
  }, [cacheQuote, currentQuoteId, enabledQuoteItems, pickQuote, preference.fixedQuoteId, preference.mode, selectableQuoteItems, selectedGroupId, setCurrentQuoteId, setPreference, setSelectedGroupId, updatePreference])

  useEffect(() => {
    writeQuoteSpotlightPreference({ ...preference, selectedGroupId })
  }, [preference, selectedGroupId])

  useEffect(() => {
    const cancelled = { current: false }
    void loadQuoteSpotlightSync().then(({ schedule }) => schedule({
      cancelled,
      currentQuotePreference: preference,
      selectedGroupId,
      settings: appSettings,
      savePreference,
      setPreference,
      setSelectedGroupId,
      setCurrentQuoteId,
    }))
    return () => { cancelled.current = true }
  }, [appSettings, preference, savePreference, selectedGroupId, setCurrentQuoteId, setPreference, setSelectedGroupId])

  useEffect(() => {
    if (preference.mode !== 'daily') return
    const tomorrow = new Date()
    tomorrow.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setCurrentQuoteId(null), tomorrow.getTime() - Date.now() + 100)
    return () => window.clearTimeout(timer)
  }, [preference.mode, selectedGroupId, setCurrentQuoteId])

  function selectGroup(groupId: number | null) {
    recentQuoteIdsRef.current = []
    automaticSelectionRef.current = null
    setPreference((current) => {
      return { ...current, selectedGroupId: groupId, updatedAt: new Date().toISOString() }
    })
    setSelectedGroupId(groupId)
    setCurrentQuoteId(null)
  }

  async function refresh() {
    if (!selectedGroupId) {
      onNotice('请先选择语录库')
      return
    }
    if (currentQuoteId) {
      recentQuoteIdsRef.current = [...recentQuoteIdsRef.current, currentQuoteId].slice(-QUOTE_RECENT_LIMIT)
    }
    const { quote: nextQuote } = await loadQuoteSpotlightSelection().then(({ resolve }) => resolve({
      fixedItems: enabledQuoteItems,
      fixedQuoteId: null,
      groupId: selectedGroupId,
      mode: 'random',
      pickQuote,
      recentIds: recentQuoteIdsRef.current,
      selectableItems: selectableQuoteItems,
    }))
    if (nextQuote) cacheQuote(nextQuote)
    if (!nextQuote) {
      onNotice('当前语录库没有可用语录')
      return
    }
    if (nextQuote.groupId !== selectedGroupId) {
      setSelectedGroupId(nextQuote.groupId)
      setPreference((current) => ({
        ...current,
        selectedGroupId: nextQuote.groupId,
        updatedAt: new Date().toISOString(),
      }))
    }
    updatePreference({ mode: 'random' })
    setCurrentQuoteId(nextQuote.id)
  }

  function changeMode(mode: QuoteSpotlightMode) {
    if (mode === 'fixed') {
      if (!currentQuote?.enabled) return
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

  return { changeFixedQuote, changeMode, refresh, selectGroup, updatePreference }
}
