import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { BackendRequestOptions } from '../backend'
import { subscribeServerChanges } from '../serverEvents'
import { IMPORT_SESSION_POLL_MS } from './appRuntimeConstants'
import { materialQueryKey } from './appStateHelpers'
import {
  errorMessage,
  materialsTextForGroup,
  type AppData,
  type AppDataResourceRequest,
  type AppDataResourceResponse,
  type ImportTaskSession,
  type MaterialQueryPayload,
} from './appSupport'
import { scheduleOfflineAppDataSnapshot } from './offlineDatabase'
import type { SmartView } from './smartViews'

type MutableValue<T> = { current: T }
const IMPORT_RESOURCE_EVENT_GRACE_MS = 5000
const IMPORT_RESOURCE_NAMES = ['materials', 'smart-views', 'tags'] as const

type CompletedImportSyncOptions = {
  appBackend: {
    loadAppResources: (request: AppDataResourceRequest, options?: BackendRequestOptions) => Promise<AppDataResourceResponse>
  }
  automationCenter: {
    isEnabled: (kind: 'post_import_rules') => boolean
    runNow: (kind: 'post_import_rules') => Promise<boolean>
  }
  browserMode: boolean
  importSessions: ImportTaskSession[]
  materialQueryPayload: MaterialQueryPayload
  refs: {
    bulkInputGroup: MutableValue<number | null>
    bulkInputSnapshot: MutableValue<string>
    loadedMaterialQueryKey: MutableValue<string>
    synchronizedImports: MutableValue<Set<string>>
  }
  selectedGroupId: number | null
  setters: {
    setBulkInput: (value: string) => void
    setData: Dispatch<SetStateAction<AppData | null>>
    setNotice: (message: string) => void
    setSelectedItemIds: (value: Set<number>) => void
    setSmartViews: (views: SmartView[]) => void
  }
  smartViewBackend: { listSmartViews: () => Promise<SmartView[]> }
  statusOk: boolean
}

/** 导入轮询只刷新受影响资源，并在成功应用后记录同步游标。 */
export function useCompletedImportSync({
  appBackend,
  automationCenter,
  browserMode,
  importSessions,
  materialQueryPayload,
  refs,
  selectedGroupId,
  setters,
  smartViewBackend,
  statusOk,
}: CompletedImportSyncOptions) {
  const { bulkInputGroup, bulkInputSnapshot, loadedMaterialQueryKey, synchronizedImports } = refs
  const { setBulkInput, setData, setNotice, setSelectedItemIds, setSmartViews } = setters
  const recentResourceEventAt = useRef(0)

  useEffect(() => subscribeServerChanges(IMPORT_RESOURCE_NAMES, () => {
    recentResourceEventAt.current = Date.now()
  }), [])

  useEffect(() => {
    if (!statusOk) return
    const pendingSyncKeys = importSessions
      .filter((session) => session.status === 'completed' && session.savedCount > 0)
      .map((session) => `${session.id}:${session.savedCount}:${session.completedAt ?? session.updatedAt}`)
      .filter((syncKey) => !synchronizedImports.current.has(syncKey))
    if (!pendingSyncKeys.length) return
    let cancelled = false
    const runPostImportRules = async () => {
      if (!automationCenter.isEnabled('post_import_rules')) return
      try {
        await automationCenter.runNow('post_import_rules')
      } catch (error) {
        if (!cancelled) setNotice(`导入后规则执行失败：${errorMessage(error)}`)
      }
    }
    // 同一条 SSE 已触发资源级刷新时不再发起重复查询；无 SSE 的轮询回退仍立即补齐数据。
    if (Date.now() - recentResourceEventAt.current < IMPORT_RESOURCE_EVENT_GRACE_MS) {
      pendingSyncKeys.forEach((syncKey) => synchronizedImports.current.add(syncKey))
      void runPostImportRules()
      return () => {
        cancelled = true
      }
    }
    let retryTimer = 0
    const syncCompletedImports = async () => {
      const [response, refreshedSmartViews] = await Promise.all([
        appBackend.loadAppResources({
          resources: ['materials', 'tags'],
          versions: {},
          groupId: selectedGroupId,
          includeMaterialPage: true,
          materialQuery: materialQueryPayload,
        }).catch(() => null),
        smartViewBackend.listSmartViews().catch(() => null),
      ])
      if (cancelled) return
      const materials = response?.resources.materials
      if (!materials) {
        retryTimer = window.setTimeout(() => void syncCompletedImports(), IMPORT_SESSION_POLL_MS)
        return
      }
      setData((current) => {
        if (!current) return current
        const next = {
          ...current,
          ...materials,
          ...response.resources.tags,
          items: materials.items ?? current.items,
          materialPage: materials.materialPage ?? current.materialPage,
        }
        if (browserMode) scheduleOfflineAppDataSnapshot(next)
        return next
      })
      if (materials.items && materials.materialPage) {
        loadedMaterialQueryKey.current = materialQueryKey(materialQueryPayload)
        setSelectedItemIds(new Set())
        const nextBulkInput = materialsTextForGroup(materials.items, materials.activeGroupId)
        bulkInputGroup.current = materials.activeGroupId
        bulkInputSnapshot.current = nextBulkInput
        setBulkInput(nextBulkInput)
      }
      if (refreshedSmartViews) setSmartViews(refreshedSmartViews)
      pendingSyncKeys.forEach((syncKey) => synchronizedImports.current.add(syncKey))
      await runPostImportRules()
    }
    void syncCompletedImports()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
    }
  }, [
    appBackend,
    automationCenter,
    browserMode,
    bulkInputGroup,
    bulkInputSnapshot,
    importSessions,
    loadedMaterialQueryKey,
    materialQueryPayload,
    selectedGroupId,
    setBulkInput,
    setData,
    setNotice,
    setSelectedItemIds,
    setSmartViews,
    smartViewBackend,
    statusOk,
    synchronizedImports,
  ])
}
