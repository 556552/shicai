export function remapRestoredQuoteSpotlightSettings(restoredSettings, backupSettings, {
  quoteGroupKeyToId,
  quoteItemKeyToId,
  quoteItemKeyToGroupId,
}) {
  const source = backupSettings && typeof backupSettings === 'object' && !Array.isArray(backupSettings)
    ? backupSettings
    : {}
  const groupKey = `${source.quoteSpotlightGroupBackupId ?? ''}`.trim()
  const fixedQuoteKey = `${source.quoteSpotlightFixedQuoteBackupId ?? ''}`.trim()
  const fixedQuoteId = fixedQuoteKey ? quoteItemKeyToId.get(fixedQuoteKey) ?? null : null
  const fixedQuoteGroupId = fixedQuoteKey ? quoteItemKeyToGroupId.get(fixedQuoteKey) ?? null : null
  const firstGroupId = quoteGroupKeyToId.values().next().value ?? null
  const selectedGroupId = restoredSettings.quoteSpotlightMode === 'fixed' && fixedQuoteId
    ? fixedQuoteGroupId ?? firstGroupId
    : (groupKey ? quoteGroupKeyToId.get(groupKey) ?? null : null) ?? firstGroupId
  return {
    ...restoredSettings,
    quoteSpotlightMode: restoredSettings.quoteSpotlightMode === 'fixed' && !fixedQuoteId
      ? 'daily'
      : restoredSettings.quoteSpotlightMode,
    quoteSpotlightGroupId: selectedGroupId,
    quoteSpotlightFixedQuoteId: fixedQuoteId,
  }
}