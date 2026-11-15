import { describe, expect, it, vi } from 'vitest'
import { captureSearchReturnPoint, restoreSearchReturnPoint } from './useSearchResultReturn'
import { useWorkspaceNavigationActions, type WorkspaceNavigationActionDependencies } from './useWorkspaceNavigationActions'

const identity = vi.hoisted(() => ({ scope: 'dataset-a' }))
vi.mock('./offlineQueueScope', () => ({ offlineQueueScope: () => identity.scope, OFFLINE_QUEUE_SCOPE_CHANGED_EVENT: 'scope-changed' }))
vi.mock('./useWorkspaceBrowserHistory', () => ({ useWorkspaceBrowserHistory: vi.fn() }))
vi.mock('./appRuntime', () => ({ mobileViewForWorkspace: (value: string) => value }))
vi.mock('./userExperience', () => ({ workspaceModuleLabel: (value: string) => value }))
vi.mock('./workspaceRegistry', () => ({ preloadWorkspaceModule: vi.fn(), workspaceRegistration: () => ({ section: '' }) }))

describe('search result continuity', () => {
  it('opens a material without clearing the query, switching the library or resetting filters', async () => {
    const setQuery = vi.fn()
    const selectGroup = vi.fn().mockResolvedValue(true)
    const resetFilter = vi.fn()
    const openDetail = vi.fn()
    const updateActiveModule = vi.fn()
    const setMobileView = vi.fn()
    const dependencies = {
      globalSearch: { query: 'tag:复习 内容', setQuery, result: { syntax: { terms: ['内容'] } } },
      materials: {
        groups: [], selectGroup, openDetail, setSearchImmediate: resetFilter, setStatusFilter: resetFilter,
        setTypeFilter: resetFilter, setWeightFilter: resetFilter, setTagFilter: resetFilter,
        setSourceFilter: resetFilter, setCreatedWithinDays: resetFilter,
      },
      overlays: {
        setMaterialLibraryOpen: vi.fn(), closeBackgroundLibrary: vi.fn(), closeResultFullscreen: vi.fn(),
        closeCommandPalette: vi.fn(), closeMemoryStudy: vi.fn(),
      },
      workspace: { activeModule: 'materials', mobileView: 'groups', updateActiveModule, setMobileView, rememberRecentOpen: vi.fn() },
      quotes: { setManagerOpen: vi.fn() }, settings: { setOpen: vi.fn() }, setNotice: vi.fn(),
    } as unknown as WorkspaceNavigationActionDependencies
    await Promise.resolve(useWorkspaceNavigationActions(dependencies).openGlobalSearchResult({ id: 'material:17', kind: 'material', targetId: 17, groupId: 99, title: '结果', snippet: '内容', subtitle: '', sourceLabel: '素材', createdAt: null, updatedAt: null }))
    expect(openDetail).toHaveBeenCalledWith(expect.objectContaining({ id: 17, groupId: 99 }))
    expect(setQuery).not.toHaveBeenCalled()
    expect(selectGroup).not.toHaveBeenCalled()
    expect(resetFilter).not.toHaveBeenCalled()
    expect(updateActiveModule).not.toHaveBeenCalled()
    expect(setMobileView).not.toHaveBeenCalled()
  })

  it('restores the original result focus and scroll, but never restores another dataset', () => {
    identity.scope = 'dataset-a'
    const parent = { parentElement: null, scrollTop: 260, scrollLeft: 9, isConnected: true }
    const trigger = { parentElement: parent, isConnected: true, focus: vi.fn() }
    const point = captureSearchReturnPoint(trigger as unknown as HTMLElement)
    parent.scrollTop = 0
    expect(restoreSearchReturnPoint(point)).toBe(true)
    expect(parent.scrollTop).toBe(260)
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true })
    identity.scope = 'dataset-b'
    parent.scrollTop = 0
    expect(restoreSearchReturnPoint(point)).toBe(false)
    expect(parent.scrollTop).toBe(0)
    identity.scope = 'dataset-a'
  })
})