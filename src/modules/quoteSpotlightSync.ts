import type { AppSettings } from './appSupport'
import {
  normalizeQuoteSpotlightPreference,
  type QuoteSpotlightPreference,
} from './quoteSpotlightPreferences'
import type { Dispatch, SetStateAction } from 'react'

export function quoteSpotlightPreferenceFromSettings(settings: AppSettings | null | undefined) {
  if (!settings) return null
  return normalizeQuoteSpotlightPreference({
    fixedQuoteId: settings.quoteSpotlightFixedQuoteId,
    mode: settings.quoteSpotlightMode,
    selectedGroupId: settings.quoteSpotlightGroupId,
    updatedAt: settings.quoteSpotlightUpdatedAt,
    visibility: settings.quoteSpotlightVisibility,
  })
}

export function newerQuoteSpotlightPreference(
  local: QuoteSpotlightPreference,
  remote: QuoteSpotlightPreference | null,
) {
  if (!remote?.updatedAt) return local
  if (!local.updatedAt) return remote
  return remote.updatedAt > local.updatedAt ? remote : local
}

export function applyRemoteQuoteSpotlightPreference(options: {
  settings: AppSettings | null
  preference: QuoteSpotlightPreference
  setPreference: Dispatch<SetStateAction<QuoteSpotlightPreference>>
  setSelectedGroupId: Dispatch<SetStateAction<number | null>>
  setCurrentQuoteId: Dispatch<SetStateAction<number | null>>
}) {
  const winner = newerQuoteSpotlightPreference(
    options.preference,
    quoteSpotlightPreferenceFromSettings(options.settings),
  )
  if (winner === options.preference || winner.updatedAt === options.preference.updatedAt) return
  options.setPreference(winner)
  options.setSelectedGroupId(winner.selectedGroupId)
  options.setCurrentQuoteId(null)
}

export function persistQuoteSpotlightPreference(options: {
  settings: AppSettings | null
  preference: QuoteSpotlightPreference
  savePreference: (preference: QuoteSpotlightPreference) => Promise<QuoteSpotlightPreference>
}) {
  const remote = quoteSpotlightPreferenceFromSettings(options.settings)
  if (!options.preference.updatedAt || options.preference.updatedAt <= (remote?.updatedAt ?? '')) return
  void options.savePreference(options.preference).catch(() => undefined)
}

export function schedule(options: {
  cancelled: { current: boolean }
  currentQuotePreference: QuoteSpotlightPreference
  selectedGroupId: number | null
  settings: AppSettings | null
  savePreference: (preference: QuoteSpotlightPreference) => Promise<QuoteSpotlightPreference>
  setPreference: Dispatch<SetStateAction<QuoteSpotlightPreference>>
  setSelectedGroupId: Dispatch<SetStateAction<number | null>>
  setCurrentQuoteId: Dispatch<SetStateAction<number | null>>
}) {
  window.setTimeout(() => {
    if (options.cancelled.current) return
    applyRemoteQuoteSpotlightPreference({
      settings: options.settings,
      preference: options.currentQuotePreference,
      setPreference: options.setPreference,
      setSelectedGroupId: options.setSelectedGroupId,
      setCurrentQuoteId: options.setCurrentQuoteId,
    })
    persistQuoteSpotlightPreference({
      settings: options.settings,
      preference: { ...options.currentQuotePreference, selectedGroupId: options.selectedGroupId },
      savePreference: options.savePreference,
    })
  }, 450)
}
