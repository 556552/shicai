import { createElement, type SetStateAction } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppData, AppDataResourceResponse } from './appSupport'
import type { useAppResourceRefresh } from './useAppResourceRefresh'
import { defaultMaterialQueryKey } from './appStateHelpers'
import { useAppDataResourceSync } from './useAppDataResourceSync'

type Refresh = Parameters<typeof useAppResourceRefresh>[0]['onResourceRefresh']
const harness = vi.hoisted(() => ({ refresh: null as Refresh | null, snapshot: vi.fn() }))
vi.mock('./useAppResourceRefresh', () => ({
  useAppResourceRefresh: (options: { onResourceRefresh: Refresh }) => { harness.refresh = options.onResourceRefresh },
}))
vi.mock('./offlineDatabase', () => ({ scheduleOfflineAppDataSnapshot: harness.snapshot }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
function setup(pageKey = defaultMaterialQueryKey(1)) {
  const reading = deferred<AppDataResourceResponse>()
  const request = { current: 1 }
  let data = { activeGroupId: 1, quoteItems: [{ id: 7, clickCount: 1, lastClickedAt: null }] } as AppData
  const setData = vi.fn((update: SetStateAction<AppData | null>) => {
    const next = typeof update === 'function' ? update(data) : update
    if (next) data = next
  })
  const noop = vi.fn()
  const options: Parameters<typeof useAppDataResourceSync>[0] = {
    browserMode: true, enabled: true, selectedGroupId: 1,
    historyQueryPayload: { groupId: 1, selectedGroupId: 1, groupFilter: 'all', searchTerm: '', date: '', favoriteOnly: false, sortMode: 'newest' },
    materialQueryPayload: { groupId: 1, searchTerm: '', statusFilter: 'all', typeFilter: 'all', weightFilter: 'all', tagFilter: '', sortMode: 'created_desc' },
    loaders: {
      loadAppResources: vi.fn(() => reading.promise), loadFullAppData: noop,
      loadRandomStats: vi.fn().mockResolvedValue([]), loadSmartViews: vi.fn().mockResolvedValue([]),
    },
    refs: {
      bulkInputGroup: { current: 1 }, bulkInputReloadGroup: { current: null }, bulkInputSnapshot: { current: '' }, dataLoadRequest: request,
      setBulkInputGroup: noop, setBulkInputReloadGroup: noop, setBulkInputSnapshot: noop,
      loadedMaterialQueryKey: { current: pageKey },
      setLoadedHistoryQueryKey: noop, setLoadedMaterialQueryKey: noop,
    },
    setters: {
      setData, setAllowRepeat: noop, setAutoDeduplicate: noop, setBulkInput: noop,
      setGenerationSourceScope: noop, setGroupQuotas: noop, setGroupRatios: noop, setIncludeIndex: noop,
      setNotice: noop, setOutputFormat: noop, setRandomStatsLoading: noop, setRandomStatsRows: noop,
      setResultDensity: noop, setResultDisplayMode: noop, setSelectedGroupId: noop, setSelectedItemIds: noop,
      setSelectedMixedGroupIds: noop, setSelectedQuoteGroupId: noop, setSmartViews: noop,
    },
  }
  function Probe() { useAppDataResourceSync(options); return null }
  renderToStaticMarkup(createElement(Probe))
  const refresh = harness.refresh!
  const resources: Parameters<Refresh>[0] = [
    { name: 'quote-usage', version: 3, groupIds: null, patches: [{ quoteClick: { id: 7, clickCount: 5, lastClickedAt: '2026-11-08' } }] },
    { name: 'materials', version: 4, groupIds: [1] },
  ]
  return { reading, request, setData, refresh, resources, data: () => data }
}

beforeEach(() => { vi.clearAllMocks(); harness.refresh = null })

describe('quote usage patch freshness', () => {
  it('does not apply an old batch after the complete app snapshot changes', async () => {
    const probe = setup()
    const pending = probe.refresh(probe.resources, () => true)
    probe.request.current += 1
    probe.reading.resolve({ resources: {}, versions: {} })
    await pending
    expect(probe.data().quoteItems[0].clickCount).toBe(1)
    expect(probe.setData).not.toHaveBeenCalled()
    expect(harness.snapshot).not.toHaveBeenCalled()
  })

  it('drops a usage patch superseded by a newer resource invalidation', async () => {
    const probe = setup()
    let current = true
    const pending = probe.refresh(probe.resources, (name) => name !== 'quote-usage' || current)
    current = false
    probe.reading.resolve({ resources: {}, versions: {} })
    await pending
    expect(probe.setData).not.toHaveBeenCalled()
    expect(harness.snapshot).not.toHaveBeenCalled()
  })

  it.each(['', 'filtered'])('keeps a pending or filtered page (%s) out of the default snapshot', async (pageKey) => {
    const probe = setup(pageKey)
    const pending = probe.refresh(probe.resources, () => true)
    probe.reading.resolve({ resources: {}, versions: {} })
    await pending
    expect(probe.data().quoteItems[0].clickCount).toBe(5)
    expect(harness.snapshot).not.toHaveBeenCalled()
  })

  it('applies a current usage patch and persists the matching snapshot', async () => {
    const probe = setup()
    const pending = probe.refresh(probe.resources, () => true)
    probe.reading.resolve({ resources: {}, versions: {} })
    await pending
    expect(probe.data().quoteItems[0]).toMatchObject({ clickCount: 5, lastClickedAt: '2026-11-08' })
    expect(probe.setData).toHaveBeenCalledTimes(1)
    expect(harness.snapshot).toHaveBeenCalledWith(probe.data())
  })
})