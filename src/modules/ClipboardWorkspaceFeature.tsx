import { lazy, Suspense, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useClipboardBackend, useMaterialBackend } from './backendHooks'
import { withCanonicalSourceText } from '../sourceArtifact'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import type { MaterialGroup } from './appSupport'
import { CLIPBOARD_REFRESH_MS, CLIPBOARD_SYNC_THROTTLE_MS } from './appRuntimeConstants'
import { capturePastedClipboard, clipboardContentHash, ensureCapturedImages, readCurrentClipboard, type ClipboardCapture } from './clipboardCapture'
import { readClipboardCache, writeClipboardCache } from './clipboardLocalCache'
import { addClipboardCapture, clipboardDraft, clipboardPendingCount, clipboardProcessedRecordIds, clipboardSaveOutcomes, clipboardUniqueId, copyClipboardDraftsToDataset, emptyClipboardState, mergeClipboardConflict, parseClipboardTags, selectClipboardRecords } from './clipboardState'
import type { ClipboardSaveDialogProps, ClipboardSaveSummary, ClipboardState, ClipboardStateResponse } from './clipboardTypes'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'

const ClipboardSaveDialog = lazy(() => import('./ClipboardSaveDialog').then((module) => ({ default: module.ClipboardSaveDialog })))

export type ClipboardWorkspaceFeatureProps = {
  groups: MaterialGroup[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onPendingCountChange: (count: number) => void
  onReady: (openFromBell: ((reader?: Pick<Clipboard, 'read' | 'readText'>) => void) | null) => void
  onSaved: () => void | Promise<unknown>
}

/** 独立于页面的剪贴板领域；重转换、历史与弹窗均在首屏后按需加载。 */
export function ClipboardWorkspaceFeature(props: ClipboardWorkspaceFeatureProps) {
  const backend = useClipboardBackend()
  const materials = useMaterialBackend()
  const [state, setState] = useState(emptyClipboardState)
  const [loading, setLoading] = useState(false)
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [syncStatus, setSyncStatus] = useState('')
  const [conflict, setConflict] = useState<ClipboardStateResponse | null>(null)
  const [datasetChanged, setDatasetChanged] = useState(false)
  const [saveSummary, setSaveSummary] = useState<ClipboardSaveSummary | null>(null)
  const [extraGroups, setExtraGroups] = useState<MaterialGroup[]>([])
  const current = useRef(state)
  const runtime = useRef({ loaded: false, dirty: false, revision: 0, scope: '', cacheKey: offlineQueueScope(), epoch: 0, generation: 0, syncing: false, saving: false, localSaved: -1 })
  const fullLoad = useRef<Promise<void> | null>(null)
  const syncInFlight = useRef<Promise<boolean | undefined> | null>(null)
  const propsRef = useRef(props)
  const conflictRef = useRef(conflict)
  useLayoutEffect(() => { propsRef.current = props }, [props])

  function publish(next: ClipboardState, dirty = true) {
    current.current = next
    setState(next)
    propsRef.current.onPendingCountChange(clipboardPendingCount(next))
    // 远端的干净快照也需重新落盘，否则断网刷新会恢复成更旧的本机版本。
    runtime.current.localSaved = -1
    if (dirty) {
      runtime.current.dirty = true
      runtime.current.generation += 1
      setSyncStatus('草稿待同步')
    }
  }

  async function cacheLocal() {
    const r = runtime.current
    if (!r.loaded || r.localSaved === r.generation) return
    const generation = r.generation
    try {
      await writeClipboardCache(r.cacheKey, { revision: r.revision, scope: r.scope, state: current.current, dirty: r.dirty })
      r.localSaved = generation
    } catch { setSyncStatus('本机存储不可用，请保持页面打开直到同步完成') }
  }

  async function synchronize() {
    // 等待者重新检查租约，避免定时落盘与保存同时开始时误判同步失败。
    while (syncInFlight.current) await syncInFlight.current
    const operation = synchronizeOnce()
    syncInFlight.current = operation
    try { return await operation } finally { if (syncInFlight.current === operation) syncInFlight.current = null }
  }

  async function synchronizeOnce() {
    const r = runtime.current
    await cacheLocal()
    if (!r.dirty) return true
    if (!r.loaded || r.syncing || fullLoad.current || conflictRef.current || !navigator.onLine) return false
    const epoch = r.epoch
    const generation = r.generation
    const snapshot = current.current
    r.syncing = true
    try {
      if (!r.scope) {
        const remote = await backend.load()
        if (runtime.current.epoch !== epoch) return false
        if (remote.state.records.length || remote.revision) {
          conflictRef.current = remote; setConflict(remote)
          setSyncStatus('首次离线草稿已保留，请选择如何与工作区记录合并')
          return false
        }
        r.scope = remote.scope; r.revision = remote.revision
      }
      const response = await backend.save(r.revision, r.scope, snapshot)
      if (runtime.current.epoch !== epoch) return false
      if (response.conflict) {
        setDatasetChanged(Boolean(r.scope && r.scope !== response.scope))
        conflictRef.current = response
        setConflict(response)
        setSyncStatus('另一设备已修改，草稿保留在本机，请处理冲突')
        return false
      }
      r.revision = response.revision
      if (r.generation === generation) {
        r.dirty = false
        publish(response.state, false)
        setSyncStatus('已同步到当前工作区')
      }
      r.localSaved = -1
      await cacheLocal()
      return true
    } catch (error) {
      if (runtime.current.epoch !== epoch) return false
      setSyncStatus(`同步未完成，草稿保留在本机：${errorMessage(error)}`)
      return false
    } finally { r.syncing = false }
  }

  async function ensureLoaded() {
    if (fullLoad.current) return fullLoad.current
    if (runtime.current.loaded) return
    setLoading(true)
    const epoch = runtime.current.epoch
    fullLoad.current = (async () => {
      const r = runtime.current
      const cached = await readClipboardCache(r.cacheKey).catch(() => null)
      if (runtime.current.epoch !== epoch) return
      if (cached) {
        r.loaded = true; r.revision = cached.revision; r.scope = cached.scope; r.dirty = cached.dirty
        publish(cached.state, false)
      }
      try {
        const response = await backend.load()
        if (runtime.current.epoch !== epoch) return
        r.loaded = true
        if (cached?.dirty && (cached.scope !== response.scope || cached.revision !== response.revision)) {
          setDatasetChanged(Boolean(cached.scope && cached.scope !== response.scope))
          conflictRef.current = response; setConflict(response)
          setSyncStatus('本机草稿与另一设备版本不同，请处理冲突')
        } else {
          r.revision = response.revision; r.scope = response.scope
          if (!cached?.dirty) publish(response.state, false)
          setSyncStatus(cached?.dirty ? '本机草稿待同步' : '已同步到当前工作区')
        }
      } catch (error) {
        if (runtime.current.epoch !== epoch) return
        setNotice(`暂时无法读取同步记录：${errorMessage(error)}`)
        // 首次访问断网也可暂存主动粘贴内容；有网络后先读取版本，绝不盲写。
        r.loaded = true
      }
    })().finally(() => { if (runtime.current.epoch === epoch) { fullLoad.current = null; setLoading(false) } })
    return fullLoad.current
  }

  function prepareSession() {
    const s = current.current
    const selectedIds = s.session.selectedIds.filter((id) => s.records.some((record) => record.id === id && (record.status === 'pending' || record.status === 'ignored' || ['draft', 'failed'].includes(s.drafts[id]?.saveStatus ?? ''))))
    const latest = s.records.find((record) => record.status === 'pending')
    publish({ ...s, session: { ...s.session,
      selectedIds: selectedIds.length ? selectedIds : latest ? [latest.id] : [],
      targetGroupId: s.preferences.lockedGroupId ?? (selectedIds.length ? s.session.targetGroupId : null) ?? s.preferences.recentGroupId ?? propsRef.current.groups[0]?.id ?? null,
      open: true,
    } })
  }

  async function acceptCapture(capturePromise: Promise<ClipboardCapture | null>, silent = false) {
    const epoch = runtime.current.epoch
    if (!silent) setReading(true)
    try {
      // 读取请求在点击时已开始；不可先等待网络再读取，Safari 会丢失用户激活。
      const capture = await capturePromise
      if (runtime.current.epoch !== epoch) return
      await ensureLoaded()
      if (runtime.current.epoch !== epoch) return
      if (!capture) { if (!silent) setNotice('剪贴板没有可保存的文字或图片'); return }
      const before = current.current
      const next = addClipboardCapture(before, capture)
      if (next === before) {
        if (!silent) {
          if (!before.session.selectedIds.length) publish(selectClipboardRecords(before, [before.records.find((record) => record.contentHash === capture.contentHash)!.id]))
          setNotice('这条内容已在收录记录中')
        }
        return
      }
      const selectedIds = before.session.selectedIds.length || silent ? before.session.selectedIds : [capture.id]
      publish({ ...next, session: { ...next.session, selectedIds } })
      if (!silent) setNotice(capture.warnings.length ? capture.warnings.join('；') : '已收录当前内容，可继续读取或粘贴其他内容')
    } catch (error) { if (!silent && runtime.current.epoch === epoch) setNotice(`${errorMessage(error)}，也可以在窗口内主动粘贴`) }
    finally { if (!silent && runtime.current.epoch === epoch) setReading(false) }
  }

  async function refresh() {
    if (document.visibilityState !== 'visible' || runtime.current.syncing || runtime.current.saving || fullLoad.current || conflictRef.current) return
    const epoch = runtime.current.epoch
    try {
      if (!runtime.current.loaded) {
        const summary = await backend.load(true)
        if (runtime.current.epoch !== epoch) return
        if (typeof summary.captureEnabled === 'boolean' && current.current.preferences.captureEnabled !== summary.captureEnabled) {
          publish({ ...current.current, preferences: { ...current.current.preferences, captureEnabled: summary.captureEnabled } }, false)
        }
        propsRef.current.onPendingCountChange(summary.pendingCount)
      } else if (runtime.current.dirty) await synchronize()
      else {
        const generation = runtime.current.generation
        const summary = await backend.load(true)
        if (runtime.current.epoch !== epoch || runtime.current.generation !== generation) return
        if (summary.scope === runtime.current.scope && summary.revision === runtime.current.revision) return
        const response = await backend.load()
        if (runtime.current.epoch !== epoch || runtime.current.generation !== generation) return
        runtime.current.revision = response.revision; runtime.current.scope = response.scope
        publish(response.state, false)
      }
    } catch { /* 断线不清空已收录记录，下一次可见或定时轮询会再试。 */ }
  }

  const startRuntime = useEffectEvent(() => {
    propsRef.current.onReady((reader) => {
      const promise = readCurrentClipboard(reader)
      propsRef.current.onOpenChange(true)
      void acceptCapture(promise)
    })
    void refresh()
    const initialEpoch = runtime.current.epoch
    void readClipboardCache(runtime.current.cacheKey).then((cached) => {
      if (cached?.dirty && runtime.current.epoch === initialEpoch) void ensureLoaded().catch(() => undefined)
    }).catch(() => undefined)
    const timer = window.setInterval(() => { void synchronize() }, CLIPBOARD_SYNC_THROTTLE_MS)
    const poll = window.setInterval(() => { void refresh() }, CLIPBOARD_REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); else void cacheLocal() }
    const onPageHide = () => { void cacheLocal() }
    const onScope = () => {
      const previous = runtime.current
      void cacheLocal()
      runtime.current = { ...previous, loaded: false, dirty: false, revision: 0, scope: '', cacheKey: offlineQueueScope(), epoch: previous.epoch + 1, generation: 0, syncing: false, saving: false, localSaved: -1 }
      fullLoad.current = null; syncInFlight.current = null; conflictRef.current = null; setConflict(null); setDatasetChanged(false); setExtraGroups([]); setLoading(false); setReading(false); setBusy(false); setSaveSummary(null); setNotice('')
      publish(emptyClipboardState(), false)
      propsRef.current.onOpenChange(false)
      void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope)
    return () => {
      window.clearInterval(timer); window.clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope)
      void cacheLocal()
      runtime.current.epoch += 1
      propsRef.current.onReady(null)
    }
  })
  useEffect(() => {
    let dispose: (() => void) | undefined
    let cancelled = false
    // 首次铃铛点击的已读取快照可能在注册时就到达，下一微任务接入外部数据。
    queueMicrotask(() => { if (!cancelled) dispose = startRuntime() })
    return () => { cancelled = true; dispose?.() }
  }, [])

  const prepareOpen = useEffectEvent(() => {
    const epoch = runtime.current.epoch
    void ensureLoaded().then(() => { if (runtime.current.epoch === epoch && propsRef.current.open) prepareSession() }).catch(() => undefined)
  })
  useEffect(() => {
    if (props.open) prepareOpen()
  }, [props.open])

  const captureAutomatic = useEffectEvent(async () => {
    if (document.visibilityState !== 'visible' || !document.hasFocus() || !navigator.permissions) return
    const epoch = runtime.current.epoch
    try {
      const permission = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
      if (permission.state === 'granted' && runtime.current.epoch === epoch && current.current.preferences.captureEnabled
        && document.visibilityState === 'visible' && document.hasFocus()) void acceptCapture(readCurrentClipboard(undefined, { inlineRemoteImages: false }), true)
    } catch { /* Safari/Firefox 不支持该权限查询，保留点击和主动粘贴入口。 */ }
  })
  useEffect(() => {
    // 仅支持该事件且用户已授权读取时增强前台检测，绝不轮询剪贴板或制造授权弹窗。
    if (!state.preferences.captureEnabled || !navigator.clipboard || !('onclipboardchange' in navigator.clipboard)) return
    const onChange = () => { void captureAutomatic() }
    navigator.clipboard.addEventListener('clipboardchange', onChange)
    return () => navigator.clipboard.removeEventListener('clipboardchange', onChange)
  }, [state.preferences.captureEnabled])

  function changeSession(patch: Partial<ClipboardState['session']>) {
    const s = current.current
    publish({ ...s, session: { ...s.session, ...patch } })
  }

  function changeTarget(id: number | null) {
    const s = current.current
    publish({ ...s, session: { ...s.session, targetGroupId: id, saveRequest: undefined }, preferences: { ...s.preferences, lockedGroupId: s.preferences.lockedGroupId === null ? null : id } })
  }

  async function save() {
    if (runtime.current.saving || conflictRef.current) return
    const snapshot = current.current
    const group = [...propsRef.current.groups, ...extraGroups].find((item) => item.id === snapshot.session.targetGroupId)
    if (!group || group.archived) { setNotice('目标素材库不可用，请重新选择；草稿已保留'); return }
    const selected = snapshot.records.filter((record) => snapshot.session.selectedIds.includes(record.id))
    if (!selected.length) return
    runtime.current.saving = true; setBusy(true)
    const epoch = runtime.current.epoch
    try {
      const imageWarnings: string[] = []
      const warningsByRecord = new Map<string, string[]>()
      const preparedEntries = await Promise.all(selected.map(async (record) => {
        const draft = clipboardDraft(snapshot, record.id)!
        if (!draft.text.trim() && !record.images.length) throw new Error(`“${draft.title || '未命名内容'}”正文为空`)
        // 结果未知的同一批次冻结图片转换结果，避免重试时重新下载改变请求内容和编号。
        const hydrated = snapshot.session.saveRequest ? { text: draft.text, warnings: [] } : await ensureCapturedImages(draft.text)
        imageWarnings.push(...hydrated.warnings.map((warning) => `${draft.title || '未命名内容'}：${warning}`))
        warningsByRecord.set(record.id, hydrated.warnings)
        return { clientId: record.id, title: draft.title, text: hydrated.text, images: record.images,
          tags: [...new Set([...snapshot.session.commonTags, ...draft.tags])], customFields: draft.customFields ?? {},
          sourceMeta: { kind: 'clipboard', clipboardRecordId: record.id, capturedAt: record.capturedAt },
          sourceArtifact: record.sourceArtifact ? withCanonicalSourceText(record.sourceArtifact, hydrated.text) : undefined,
        }
      }))
      if (runtime.current.epoch !== epoch) return
      // 摘要认实际传输的规范化内容，草稿同步补默认字段/限制标签长度不能更改重试编号。
      const entries = validateCommandPayload('add_complex_items', { groupId: group.id, entries: preparedEntries, autoDeduplicate: true }).entries
        .map((entry) => ({ ...entry, tags: [...new Set(entry.tags)] }))
      const signature = await clipboardContentHash(JSON.stringify({ groupId: group.id, entries }))
      if (runtime.current.epoch !== epoch) return
      const request = snapshot.session.saveRequest?.signature === signature ? snapshot.session.saveRequest : { id: clipboardUniqueId(), signature }
      const hydratedDrafts = { ...current.current.drafts }
      for (const entry of entries) hydratedDrafts[entry.clientId] = { ...clipboardDraft(current.current, entry.clientId)!, text: entry.text }
      const hydratedRecords = current.current.records.map((record) => warningsByRecord.get(record.id)?.length
        ? { ...record, warnings: [...new Set([...(record.warnings ?? []), ...warningsByRecord.get(record.id)!])] }
        : record)
      publish({ ...current.current, records: hydratedRecords, drafts: hydratedDrafts, session: { ...current.current.session, saveRequest: request } })
      // 重试编号先记到本机并同步；网络结果未知时仍用同一编号重试。
      await cacheLocal()
      const synced = await synchronize()
      if (runtime.current.epoch !== epoch) return
      if (!synced || conflictRef.current) throw new Error('请先完成草稿同步或处理版本冲突，再保存素材')
      const result = await materials.addComplexItems(group.id, entries, true, request.id, runtime.current.scope)
      if (runtime.current.epoch !== epoch) return
      const outcomes = clipboardSaveOutcomes(selected.map((record) => record.id), result.outcomes)
      let saved = 0, duplicate = 0
      const next = current.current
      const drafts = { ...next.drafts }
      const records = next.records.map((record) => {
        const outcome = outcomes.get(record.id)
        if (!outcome) return record
        if (outcome.status === 'saved') saved += 1
        else duplicate += 1
        drafts[record.id] = { ...clipboardDraft(next, record.id)!, saveStatus: outcome.status, error: undefined }
        return { ...record, status: outcome.status, materialId: outcome.itemId }
      })
      const failed = selected.length - saved - duplicate
      publish({ ...next, records, drafts, session: { ...next.session, saveRequest: failed ? request : undefined }, preferences: { ...next.preferences, recentGroupId: saved ? group.id : next.preferences.recentGroupId } })
      setSaveSummary({ saved, duplicate, failed, libraryName: group.name, message: result.message })
      setNotice((failed ? '未确认完成的内容已保留，可以重试' : '保存结果已确认，继续选择其他内容即可') + (imageWarnings.length ? `；部分图片未能保存：${imageWarnings.join('；')}` : ''))
      await synchronize()
      await Promise.resolve(propsRef.current.onSaved()).catch(() => setNotice('素材已保存，页面刷新暂未完成，可稍后刷新'))
    } catch (error) {
      if (runtime.current.epoch !== epoch) return
      const next = current.current
      const drafts = { ...next.drafts }
      for (const record of selected) drafts[record.id] = { ...clipboardDraft(next, record.id)!, saveStatus: 'failed', error: errorMessage(error) }
      publish({ ...next, drafts })
      setSaveSummary({ saved: 0, duplicate: 0, failed: selected.length, message: errorMessage(error) })
      setNotice(`保存未完成：${errorMessage(error)}；正文和重试编号已保留`)
    } finally { if (runtime.current.epoch === epoch) { runtime.current.saving = false; setBusy(false) } }
  }

  function resolveConflict(keepLocal: boolean) {
    const remote = conflictRef.current
    if (!remote) return
    // 只有用户点击恢复动作才复制到新数据集，不沿用旧库 ID，也不丢掉本机内容。
    if (runtime.current.scope && runtime.current.scope !== remote.scope) {
      const local = current.current
      runtime.current.scope = remote.scope; runtime.current.revision = remote.revision
      publish(copyClipboardDraftsToDataset(remote.state, local, keepLocal))
      setNotice('数据集已更换，本机内容已保留为独立待保存记录；请重新选择目标素材库')
    } else {
      runtime.current.scope = remote.scope
      runtime.current.revision = remote.revision
      publish(mergeClipboardConflict(remote.state, current.current, keepLocal))
      setNotice('已保留另一设备版本；本机有差异的编辑另存为待保存副本')
    }
    conflictRef.current = null; setConflict(null); setDatasetChanged(false)
    void synchronize()
  }

  const dialogProps: ClipboardSaveDialogProps = {
    state, groups: [...props.groups, ...extraGroups.filter((group) => !props.groups.some((item) => item.id === group.id))], busy, reading, loading, notice, syncStatus, saveSummary, conflict: Boolean(conflict), datasetChanged, latestRecordId: state.records[0]?.id ?? null,
    onApplySelection: (ids) => publish(selectClipboardRecords(current.current, ids)),
    onDraftChange: (id, patch) => { const s = current.current; publish({ ...s, drafts: { ...s.drafts, [id]: { ...clipboardDraft(s, id)!, ...patch, saveStatus: 'draft', error: undefined } }, session: { ...s.session, saveRequest: undefined } }) },
    onRemove: (id) => changeSession({ selectedIds: current.current.session.selectedIds.filter((item) => item !== id) }),
    onTargetGroupChange: changeTarget,
    onToggleLock: () => { const s = current.current; publish({ ...s, preferences: { ...s.preferences, lockedGroupId: s.preferences.lockedGroupId === null ? s.session.targetGroupId : null } }) },
    onCreateGroup: async (name) => {
      const epoch = runtime.current.epoch
      try {
        const before = new Set(propsRef.current.groups.map((group) => group.id))
        const result = await materials.createGroup(name)
        if (runtime.current.epoch !== epoch) return false
        const group = result.data.groups.find((item) => !before.has(item.id) && item.name === name)
        if (group) { setExtraGroups((previous) => [...previous, group]); changeTarget(group.id) }
        await Promise.resolve(propsRef.current.onSaved()).catch(() => undefined)
        return Boolean(group)
      } catch (error) { if (runtime.current.epoch === epoch) setNotice(errorMessage(error)); return false }
    },
    onCommonTagsChange: (value) => changeSession({ commonTags: parseClipboardTags(value) }),
    onTabChange: (activeTab) => changeSession({ activeTab }),
    onReadCurrent: () => acceptCapture(readCurrentClipboard()),
    onPaste: (data) => acceptCapture(capturePastedClipboard(data)),
    onAddLatest: () => { const s = current.current; if (s.records[0]) publish(selectClipboardRecords(s, [...s.session.selectedIds, s.records[0].id])) },
    onSave: save,
    onClose: () => { void cacheLocal(); void synchronize(); props.onOpenChange(false) },
    onIgnoreSelected: () => { const s = current.current; publish({ ...s, records: s.records.map((record) => s.session.selectedIds.includes(record.id) && record.status === 'pending' ? { ...record, status: 'ignored' } : record) }); props.onOpenChange(false) },
    onDeleteRecord: (id) => {
      const s = current.current
      const drafts = { ...s.drafts }; delete drafts[id]
      publish({ ...s, records: s.records.filter((record) => record.id !== id), drafts, session: { ...s.session, selectedIds: s.session.selectedIds.filter((selected) => selected !== id) } })
    },
    onClearProcessed: () => {
      const s = current.current
      const removable = new Set(clipboardProcessedRecordIds(s))
      const records = s.records.filter((record) => !removable.has(record.id))
      const retained = new Set(records.map((record) => record.id))
      publish({ ...s, records, drafts: Object.fromEntries(Object.entries(s.drafts).filter(([id]) => retained.has(id))) })
    },
    onPreferencesChange: (patch) => { const s = current.current; publish({ ...s, preferences: { ...s.preferences, ...patch } }) },
    onRestoreConflict: () => resolveConflict(false), onKeepCurrentDraft: () => resolveConflict(true),
  }
  return props.open ? <Suspense fallback={<div role="status">正在打开剪贴板整理窗口…</div>}><ClipboardSaveDialog {...dialogProps} /></Suspense> : null
}

function errorMessage(error: unknown) { return error instanceof Error ? error.message : '请检查网络连接后重试' }