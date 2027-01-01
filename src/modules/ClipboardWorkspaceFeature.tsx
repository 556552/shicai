import { isClipboardImageWarning } from '../clipboardImageWarnings'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useClipboardBackend, useMaterialBackend } from './backendHooks'
import { withCanonicalSourceText } from '../sourceArtifact'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import type { MaterialGroup } from './appSupport'
import { CLIPBOARD_REFRESH_MS, CLIPBOARD_SYNC_THROTTLE_MS } from './appRuntimeConstants'
import { capturePastedClipboard, clipboardContentHash, ensureCapturedImages, readCurrentClipboard, type ClipboardCapture } from './clipboardCapture'
import { readClipboardCache, readRawClipboardCache, writeClipboardCache } from './clipboardLocalCache'
import { addClipboardCapture, clipboardCaptureRecord, clipboardDraft, clipboardPendingCount, clipboardProcessedRecordIds, clipboardSaveOutcomes, clipboardUniqueId, copyClipboardDraftsToDataset, emptyClipboardState, mergeClipboardConflict, parseClipboardTags, rebaseClipboardAppend, selectClipboardRecords } from './clipboardState'
import { normalizeNativeClipboardRecords } from './clipboardNativeRecords'
import { mergeNativeClipboardDuplicates } from './clipboardRecordMerge'
import { createClipboardDraftPatch } from './clipboardDraftPatch'
import { CHANGE_EVENTS_FALLBACK_POLL_MS, createCheckpointFallback, subscribeServerChanges } from '../serverEvents'
import type { ClipboardSaveDialogProps, ClipboardSaveSummary, ClipboardState, ClipboardStateResponse } from './clipboardTypes'
import { DeferredComponent } from '../ui/DeferredComponent'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { withClipboardReadBudget, type ClipboardReader } from './clipboardReadRequest'

const loadClipboardSaveDialog = (retry: boolean) => retry
  ? import('./ClipboardSaveDialog?retry').then((module) => module.ClipboardSaveDialog)
  : import('./ClipboardSaveDialog').then((module) => module.ClipboardSaveDialog)
const CLIPBOARD_RESUME_DELAY_MS = 100

export type ClipboardWorkspaceFeatureProps = {
  groups: MaterialGroup[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onPendingCountChange: (count: number) => void
  onReady: (openFromBell: ((reader?: ClipboardReader) => void) | null) => void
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
  const [notice, setNoticeValue] = useState('')
  const [noticeAttention, setNoticeAttention] = useState(true)
  const setNotice = useCallback((message: string, attention = true) => {
    setNoticeValue(message); setNoticeAttention(attention)
  }, [])
  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null)
  const [autoCaptureStatus, setAutoCaptureStatus] = useState('自动检查已关闭')
  const [syncStatus, setSyncStatusValue] = useState('')
  const [syncStatusAttention, setSyncStatusAttention] = useState(true)
  const setSyncStatus = useCallback((message: string, attention = true) => {
    setSyncStatusValue(message); setSyncStatusAttention(attention)
  }, [])
  const [cacheError, setCacheError] = useState('')
  const damagedCache = useRef(false)
  const recoveryExportRequested = useRef(false)
  const [conflict, setConflict] = useState<ClipboardStateResponse | null>(null)
  const [datasetChanged, setDatasetChanged] = useState(false)
  const [saveSummary, setSaveSummary] = useState<ClipboardSaveSummary | null>(null)
  const [extraGroups, setExtraGroups] = useState<MaterialGroup[]>([])
  const current = useRef(state)
  const runtime = useRef({ loaded: false, dirty: false, revision: 0, scope: '', draftPatchSupported: false, draftPatchNeedsProbe: false, cacheKey: offlineQueueScope(), epoch: 0, generation: 0, cacheGeneration: 0, syncing: false, saving: false, refreshing: false, refreshAgain: false, localSaved: -1 })
  const fullLoad = useRef<Promise<void> | null>(null)
  const syncInFlight = useRef<Promise<boolean | undefined> | null>(null)
  const captureRequest = useRef<AbortController | null>(null)
  const captureSilent = useRef(false)
  const pasteRequests = useRef(new Set<AbortController>())
  const pasteCompletion = useRef(Promise.resolve())
  const automaticRequest = useRef<AbortController | null>(null)
  const captureAgain = useRef(false)
  const retryAutomaticCapture = useRef<(() => void) | null>(null)
  const propsRef = useRef(props)
  const conflictRef = useRef(conflict)
  const baseline = useRef<ClipboardState | null>(null)
  const recordLimit = useRef<number | undefined>(undefined)
  const historyLimit = useRef<number | undefined>(undefined)
  useLayoutEffect(() => { propsRef.current = props }, [props])

  const publish = useCallback((next: ClipboardState, dirty = true) => {
    current.current = next
    setState(next)
    propsRef.current.onPendingCountChange(clipboardPendingCount(next))
    // 远端的干净快照也需重新落盘，否则断网刷新会恢复成更旧的本机版本。
    runtime.current.localSaved = -1
    runtime.current.cacheGeneration += 1
    if (dirty) {
      runtime.current.dirty = true
      runtime.current.generation += 1
      setSyncStatus('草稿待同步', false)
    }
  }, [setSyncStatus])

  // 稳定回调使未编辑的内容块可复用，草稿仍即时写入领域状态。
  const onDraftChange = useCallback<ClipboardSaveDialogProps['onDraftChange']>((id, patch) => {
    const s = current.current
    publish({ ...s, drafts: { ...s.drafts, [id]: { ...clipboardDraft(s, id)!, ...patch, saveStatus: 'draft', error: undefined } }, session: { ...s.session, saveRequest: undefined } })
  }, [publish])
  const onRemove = useCallback<ClipboardSaveDialogProps['onRemove']>((id) => {
    const s = current.current
    publish({ ...s, session: { ...s.session, selectedIds: s.session.selectedIds.filter((item) => item !== id) } })
  }, [publish])

  async function cacheLocal() {
    const r = runtime.current
    if (!r.loaded || r.localSaved === r.cacheGeneration || damagedCache.current) return
    const generation = r.cacheGeneration
    const cachedState = current.current
    const cachedBaseline = baseline.current
    const cachedRevision = r.revision
    try {
      await writeClipboardCache(r.cacheKey, { revision: cachedRevision, scope: r.scope, state: cachedState, dirty: r.dirty, baseline: cachedBaseline ?? undefined })
      if (runtime.current !== r || r.cacheGeneration !== generation || current.current !== cachedState
        || baseline.current !== cachedBaseline || r.revision !== cachedRevision) return
      r.localSaved = generation
      setCacheError('')
    } catch (error) { if (runtime.current === r) setCacheError(`本机草稿存储失败：${errorMessage(error)}`) }
  }

  async function prepareNativeState(next: ClipboardState) {
    return mergeNativeClipboardDuplicates(await normalizeNativeClipboardRecords(next, { maxRecordBytes: recordLimit.current, maxBytes: historyLimit.current }), new Set(current.current.records.map((record) => record.id)), recordLimit.current)
  }

  function flushRefresh() {
    const r = runtime.current
    if (r.refreshAgain && !r.refreshing && !r.syncing && !r.saving && !fullLoad.current && !conflictRef.current) {
      r.refreshAgain = false
      void refresh()
    }
  }

  async function synchronize() {
    // 等待者重新检查租约，避免定时落盘与保存同时开始时误判同步失败。
    // 助手只追加时可自动重放编辑，再尝试 CAS；持续并发时留到下一节流，不无限重试。
    for (let attempt = 0; attempt < 3; attempt += 1) {
      while (syncInFlight.current) await syncInFlight.current
      const operation = synchronizeOnce()
      syncInFlight.current = operation
      let result: boolean | undefined
      try { result = await operation } finally { if (syncInFlight.current === operation) syncInFlight.current = null }
      if (result !== undefined) return result
    }
    return false
  }

  async function synchronizeOnce() {
    const r = runtime.current
    await cacheLocal()
    if (runtime.current !== r) return false
    if (!r.dirty) return true
    if (!r.loaded || r.syncing || fullLoad.current || conflictRef.current || !navigator.onLine) return false
    const epoch = r.epoch
    const generation = r.generation
    const snapshot = current.current
    r.syncing = true
    let sentPatch = false
    try {
      if (r.draftPatchNeedsProbe) {
        // 补丁失败可能已经提交；先读取能力，保留原修订号并交给 CAS 判定冲突，不能盲目重放全量。
        const probe = await backend.load()
        if (runtime.current.epoch !== epoch) return false
        r.draftPatchSupported = probe.draftPatchVersion === 1
        r.draftPatchNeedsProbe = false
      }
      if (!r.scope) {
        const remote = await backend.load()
        if (runtime.current.epoch !== epoch) return false
        recordLimit.current = remote.limits.maxRecordBytes
        historyLimit.current = remote.limits.maxBytes
        if (remote.state.records.length || remote.revision) {
          conflictRef.current = remote; setConflict(remote)
          setSyncStatus('首次离线草稿已保留，请选择如何与工作区记录合并')
          return false
        }
        r.scope = remote.scope; r.revision = remote.revision; r.draftPatchSupported = remote.draftPatchVersion === 1; baseline.current = remote.state
      }
      const patchBase = baseline.current
      const patch = r.draftPatchSupported ? createClipboardDraftPatch(patchBase, snapshot) : null
      sentPatch = Boolean(patch && patchBase)
      const response = patch && patchBase
        ? await backend.saveDraftPatch(r.revision, r.scope, patchBase, patch)
        : await backend.save(r.revision, r.scope, snapshot)
      if (runtime.current.epoch !== epoch) return false
      recordLimit.current = response.limits.maxRecordBytes
      historyLimit.current = response.limits.maxBytes
      r.draftPatchSupported = response.draftPatchVersion === 1
      if (response.conflict) {
        if (r.scope === response.scope) {
          const rebased = rebaseClipboardAppend(baseline.current, current.current, response.state)
          if (rebased) {
            const rebaseGeneration = r.generation
            const next = await prepareNativeState(rebased)
            if (runtime.current.epoch !== epoch) return false
            // 转换期间再发生的本机编辑也需重放，不能由异步转换结果覆盖。
            if (r.generation !== rebaseGeneration) return undefined
            r.revision = response.revision; baseline.current = response.state
            publish(next); setSyncStatus('助手新增内容已合并，编辑稿正在同步', false)
            return undefined
          }
        }
        setDatasetChanged(Boolean(r.scope && r.scope !== response.scope))
        conflictRef.current = response
        setConflict(response)
        setSyncStatus('另一设备已修改，草稿保留在本机，请处理冲突')
        return false
      }
      r.revision = response.revision
      baseline.current = response.state
      if (r.generation === generation) {
        r.dirty = false
        publish(response.state, false)
        setSyncStatus('已同步到当前工作区', false)
      }
      r.localSaved = -1
      await cacheLocal()
      return true
    } catch (error) {
      if (runtime.current.epoch !== epoch) return false
      if (sentPatch) r.draftPatchNeedsProbe = true
      setSyncStatus(`同步未完成，草稿保留在本机：${errorMessage(error)}`)
      return false
    } finally { r.syncing = false; if (runtime.current === r) flushRefresh() }
  }

  async function ensureLoaded(recoverCache = false) {
    if (fullLoad.current) return fullLoad.current
    if (runtime.current.loaded && !recoverCache) return
    setLoading(true)
    const epoch = runtime.current.epoch
    fullLoad.current = (async () => {
      const r = runtime.current
      let cacheReadFailed = false
      const cached = await readClipboardCache(r.cacheKey).catch((error) => {
        cacheReadFailed = true
        // 任何未读出的旧缓存都不能盲覆盖；超时和权限故障也可能仍有完整草稿。
        if (runtime.current.epoch === epoch) { damagedCache.current = true; setCacheError(`本机草稿读取失败：${errorMessage(error)}；原缓存保留，重试读取或导出后再恢复本机写入`) }
        return null
      })
      if (runtime.current.epoch !== epoch) return
      if (!cacheReadFailed) { damagedCache.current = false; setCacheError('') }
      if (cached) {
        r.loaded = true; r.revision = cached.revision; r.scope = cached.scope; r.dirty = cached.dirty || recoverCache
        baseline.current = cached.baseline ?? (cached.dirty ? null : cached.state)
        // 重试存储时保留等待期间的新内容与编辑，旧缓存不同版本仍作为独立稿件保留。
        publish(recoverCache ? mergeClipboardConflict(cached.state, current.current, true, cached.baseline) : cached.state, false)
      }
      try {
        const response = await withClipboardReadBudget((signal) => backend.load(false, { signal, maxAttempts: 1 }))
        if (runtime.current.epoch !== epoch) return
        recordLimit.current = response.limits.maxRecordBytes
        historyLimit.current = response.limits.maxBytes
        r.draftPatchSupported = response.draftPatchVersion === 1
        r.loaded = true
        const local = current.current
        const localDirty = r.dirty
        const generation = r.generation
        if (localDirty && (r.scope !== response.scope || r.revision !== response.revision)
          && (r.scope || response.state.records.length || response.revision)) {
          const rebased = r.scope === response.scope ? rebaseClipboardAppend(baseline.current, local, response.state) : null
          if (rebased) {
            const next = await prepareNativeState(rebased)
            if (runtime.current.epoch !== epoch) return
            if (r.generation !== generation) { conflictRef.current = response; setConflict(response); setSyncStatus('加载期间的编辑已保留，请选择合并方式'); return }
            r.revision = response.revision; baseline.current = response.state; publish(next)
          } else {
            setDatasetChanged(Boolean(r.scope && r.scope !== response.scope))
            conflictRef.current = response; setConflict(response)
            setSyncStatus('本机草稿与另一设备版本不同，请处理冲突')
          }
        } else {
          r.revision = response.revision; r.scope = response.scope
          baseline.current = response.state
          const original = localDirty ? local : response.state
          const next = await prepareNativeState(original)
          if (runtime.current.epoch !== epoch) return
          if (r.generation !== generation) { setSyncStatus('加载期间的编辑已保留，正在同步', false); return }
          if (!localDirty || next !== original) publish(next, next !== original || localDirty)
          setSyncStatus(localDirty ? '本机草稿待同步' : '已同步到当前工作区', false)
        }
      } catch (error) {
        if (runtime.current.epoch !== epoch) return
        setNotice(`暂时无法读取同步记录：${errorMessage(error)}`)
        // 首次访问断网也可暂存主动粘贴内容；有网络后先读取版本，绝不盲写。
        r.loaded = true
      }
    })().finally(() => { if (runtime.current.epoch === epoch) { fullLoad.current = null; setLoading(false); flushRefresh() } })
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

  function stopCapture() {
    captureRequest.current?.abort()
    automaticRequest.current?.abort()
    pasteRequests.current.forEach((controller) => controller.abort())
    pasteRequests.current.clear(); pasteCompletion.current = Promise.resolve()
    captureRequest.current = null
    automaticRequest.current = null
    captureAgain.current = false
  }

  function cancelCapture() { stopCapture(); setReading(false) }

  function retryLatestCapture() {
    if (captureRequest.current || automaticRequest.current || pasteRequests.current.size) return
    const again = captureAgain.current
    captureAgain.current = false
    if (again && current.current.preferences.captureEnabled && document.visibilityState === 'visible' && document.hasFocus()) retryAutomaticCapture.current?.()
  }

  async function acceptCapture(captureOperation: (signal: AbortSignal) => Promise<ClipboardCapture | null>, silent = false, paste = false) {
    // 保存快照冻结后不接入新媒体，回执只对应实际提交的内容；自动事件留待保存完成补查。
    if (runtime.current.saving) {
      if (silent) captureAgain.current = true
      else setNotice('正在保存当前内容，请等待完成后再读取或粘贴')
      return
    }
    // 自动事件只保留一个在途读取和最新检查标记；主动粘贴可替代等待中的权限请求。
    if (silent && (captureRequest.current || pasteRequests.current.size)) { captureAgain.current = true; return }
    if (!silent) { automaticRequest.current?.abort(); automaticRequest.current = null; captureAgain.current = false; setNotice('') }
    captureRequest.current?.abort()
    const controller = new AbortController()
    const previousPaste = pasteCompletion.current
    let finishPaste: (() => void) | undefined
    if (paste) {
      captureRequest.current = null
      pasteRequests.current.add(controller)
      const completion = new Promise<void>((resolve) => { finishPaste = resolve })
      pasteCompletion.current = previousPaste.then(() => completion)
    } else { captureRequest.current = controller; captureSilent.current = silent }
    const epoch = runtime.current.epoch
    const active = () => !controller.signal.aborted && runtime.current.epoch === epoch
      && (paste ? pasteRequests.current.has(controller) : captureRequest.current === controller)
      && !runtime.current.saving && (!silent || current.current.preferences.captureEnabled)
    setCurrentRecordId(null)
    if (!silent) setReading(true)
    try {
      // 工厂在点击调用栈内立即读取，不先等待网络，保持 Safari 用户激活。
      const captured = await captureOperation(controller.signal)
      const capture = captured ? { ...captured, sourceLabel: clipboardBrowserSourceLabel() } : null
      // DataTransfer 已在点击/粘贴调用栈同步取出；并行转换仍按粘贴到达顺序入库。
      if (paste) await previousPaste
      if (!active()) return
      await ensureLoaded()
      if (!active()) return
      if (!capture) {
        if (silent) setAutoCaptureStatus('自动检查可用；本次未发现可保存内容')
        else setNotice('本次读取未发现可保存的文字或图片；下方仍是原先所选历史内容')
        return
      }
      const before = current.current
      const next = addClipboardCapture(before, capture, recordLimit.current)
      const identified = clipboardCaptureRecord(next, capture, before)
      setCurrentRecordId(identified?.id ?? null)
      if (silent) setAutoCaptureStatus(capture.warnings.length ? `本次自动收录有提示：${capture.warnings.join('；')}` : '自动检查可用；最近一次识别已完成')
      if (next === before) {
        if (!silent) {
          const existing = clipboardCaptureRecord(before, capture)
          if (!before.session.selectedIds.length && existing) publish(selectClipboardRecords(before, [existing.id]))
          setNotice(`本次识别的内容已在收录历史中${existing && before.session.selectedIds.length && !before.session.selectedIds.includes(existing.id) ? '，尚未加入本次保存' : ''}`, Boolean(existing && before.session.selectedIds.length && !before.session.selectedIds.includes(existing.id)))
        }
        return
      }
      const selectedIds = before.session.selectedIds.length || silent ? before.session.selectedIds : [identified?.id ?? capture.id]
      publish({ ...next, session: { ...next.session, selectedIds } })
      if (!silent) setNotice(`${capture.warnings.length ? capture.warnings.join('；') : '已收录本次识别内容'}${identified && !selectedIds.includes(identified.id) ? '；尚未加入本次保存，可点击“添加本次识别内容”' : '；已加入下方内容块'}`, capture.warnings.length > 0 || Boolean(identified && !selectedIds.includes(identified.id)))
    } catch (error) {
      if (active()) {
        setCurrentRecordId(null)
        if (silent) setAutoCaptureStatus(`自动检查未完成：${errorMessage(error)}；可点击读取或主动粘贴`)
        else setNotice(`本次读取未完成：${errorMessage(error)}；下方历史与编辑稿保留，也可以主动粘贴`)
      }
    }
    finally {
      const owned = paste ? pasteRequests.current.delete(controller) : captureRequest.current === controller
      if (!paste && owned) captureRequest.current = null
      finishPaste?.()
      if (owned) {
        if (!silent && runtime.current.epoch === epoch && !captureRequest.current && !pasteRequests.current.size) setReading(false)
        retryLatestCapture()
      }
    }
  }

  async function refresh() {
    const r = runtime.current
    if (r.refreshing) { r.refreshAgain = true; return }
    if (document.visibilityState !== 'visible') return
    if (r.syncing || r.saving || fullLoad.current || conflictRef.current) { r.refreshAgain = true; return }
    r.refreshing = true
    const epoch = runtime.current.epoch
    try {
      if (!runtime.current.loaded) {
        const summary = await backend.load(true)
        if (runtime.current.epoch !== epoch) return
        if (runtime.current.loaded) return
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
        recordLimit.current = response.limits.maxRecordBytes
        historyLimit.current = response.limits.maxBytes
        r.draftPatchSupported = response.draftPatchVersion === 1
        const next = await prepareNativeState(response.state)
        if (runtime.current.epoch !== epoch || runtime.current.generation !== generation) return
        runtime.current.revision = response.revision; runtime.current.scope = response.scope; baseline.current = response.state
        publish(next, next !== response.state)
      }
    } catch { /* 断线不清空已收录记录，下一次可见或定时轮询会再试。 */ }
    finally {
      r.refreshing = false
      if (r.refreshAgain && runtime.current === r) { r.refreshAgain = false; void refresh() }
    }
  }

  const startRuntime = useEffectEvent(() => {
    propsRef.current.onReady((reader) => {
      const capture = acceptCapture((signal) => readCurrentClipboard(reader, { signal }))
      propsRef.current.onOpenChange(true)
      void capture
    })
    void refresh()
    const initialEpoch = runtime.current.epoch
    void readClipboardCache(runtime.current.cacheKey).then((cached) => {
      if (cached?.dirty && runtime.current.epoch === initialEpoch) void ensureLoaded().catch(() => undefined)
    }).catch(() => undefined)
    const timer = window.setInterval(() => { if (!document.hidden) void synchronize() }, CLIPBOARD_SYNC_THROTTLE_MS)
    const pollVisible = createCheckpointFallback(() => { void refresh() }, CHANGE_EVENTS_FALLBACK_POLL_MS)
    const poll = window.setInterval(() => { if (!document.hidden) pollVisible() }, CLIPBOARD_REFRESH_MS)
    const unsubscribe = subscribeServerChanges(['clipboard'], () => { void refresh() })
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); else void cacheLocal() }
    const onPageHide = () => { void cacheLocal() }
    const onScope = () => {
      cancelCapture()
      const previous = runtime.current
      void cacheLocal()
      runtime.current = { ...previous, loaded: false, dirty: false, revision: 0, scope: '', draftPatchSupported: false, draftPatchNeedsProbe: false, cacheKey: offlineQueueScope(), epoch: previous.epoch + 1, generation: 0, cacheGeneration: 0, syncing: false, saving: false, refreshing: false, refreshAgain: false, localSaved: -1 }
      fullLoad.current = null; syncInFlight.current = null; conflictRef.current = null; setConflict(null); setDatasetChanged(false); setExtraGroups([]); setLoading(false); setReading(false); setBusy(false); setSaveSummary(null); setNotice(''); setCurrentRecordId(null)
      baseline.current = null; recordLimit.current = undefined; historyLimit.current = undefined; damagedCache.current = false; recoveryExportRequested.current = false; setCacheError('')
      publish(emptyClipboardState(), false)
      propsRef.current.onOpenChange(false)
      void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope)
    return () => {
      stopCapture()
      window.clearInterval(timer); window.clearInterval(poll)
      unsubscribe()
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
    void ensureLoaded().then(async () => {
      if (runtime.current.epoch !== epoch || !propsRef.current.open) return
      if (!conflictRef.current) {
        const snapshot = current.current
        const generation = runtime.current.generation
        const next = await prepareNativeState(snapshot)
        // 清理容量后再次打开会重试格式整理；异步结果不能覆盖期间的新编辑或同步快照。
        if (runtime.current.epoch !== epoch || !propsRef.current.open) return
        if (current.current === snapshot && runtime.current.generation === generation && next !== snapshot) publish(next)
      }
      prepareSession()
    }).catch(() => undefined)
  })
  useEffect(() => {
    if (props.open) prepareOpen()
    else {
      stopCapture()
      queueMicrotask(() => { if (!propsRef.current.open && !captureRequest.current && !pasteRequests.current.size) setReading(false) })
    }
  }, [props.open])

  const captureAutomatic = useEffectEvent(async () => {
    if (!current.current.preferences.captureEnabled) { setAutoCaptureStatus('自动检查已关闭；仍可点击读取或主动粘贴'); return }
    if (!navigator.clipboard) { setAutoCaptureStatus('当前环境无法自动读取剪贴板，请使用 HTTPS 页面或主动粘贴'); return }
    if (typeof navigator.permissions?.query !== 'function') { setAutoCaptureStatus('当前浏览器不提供自动读取授权，请点击读取或主动粘贴'); return }
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return
    if (runtime.current.saving) { captureAgain.current = true; return }
    if (automaticRequest.current || captureRequest.current || pasteRequests.current.size) { captureAgain.current = true; return }
    const controller = new AbortController()
    automaticRequest.current = controller
    const epoch = runtime.current.epoch
    const readStartedAt = Date.now()
    try {
      // 查询授权和读取共享一次预算；事件爆发只合并一次最新检查，不累计权限请求。
      const permission = await withClipboardReadBudget(() => navigator.permissions.query({ name: 'clipboard-read' as PermissionName }), { signal: controller.signal, readStartedAt })
      if (controller.signal.aborted || automaticRequest.current !== controller || runtime.current.epoch !== epoch || !current.current.preferences.captureEnabled) return
      setAutoCaptureStatus(permission.state === 'granted' ? '已授权，回到前台会自动检查新内容' : permission.state === 'denied'
        ? '自动读取权限已拒绝；可在浏览器设置恢复，或主动粘贴' : '自动读取尚未授权；请点击“读取当前剪贴板”完成授权，或主动粘贴')
      if (!controller.signal.aborted && automaticRequest.current === controller && permission.state === 'granted'
        && runtime.current.epoch === epoch && current.current.preferences.captureEnabled
        && document.visibilityState === 'visible' && document.hasFocus()) await acceptCapture((signal) => readCurrentClipboard(undefined, { inlineRemoteImages: false, signal, readStartedAt }), true)
    } catch (error) {
      if (!controller.signal.aborted && runtime.current.epoch === epoch && current.current.preferences.captureEnabled) {
        setAutoCaptureStatus(error instanceof TypeError ? '当前浏览器不支持自动读取授权；请点击读取并按系统提示粘贴，或主动粘贴' : `自动检查暂不可用：${errorMessage(error)}；可点击读取或主动粘贴`)
      }
    }
    finally { if (automaticRequest.current === controller) { automaticRequest.current = null; retryLatestCapture() } }
  })
  useEffect(() => {
    if (!state.preferences.captureEnabled || !navigator.clipboard || typeof navigator.permissions?.query !== 'function') {
      queueMicrotask(() => { void captureAutomatic() })
      return
    }
    const source = navigator.clipboard
    let resumeTimer: number | undefined
    const clearResume = () => { if (resumeTimer !== undefined) { window.clearTimeout(resumeTimer); resumeTimer = undefined } }
    const onChange = () => { clearResume(); void captureAutomatic() }
    const onResume = () => {
      clearResume()
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      // 焦点和可见状态常同时恢复；合并一次检查，避免同一轮恢复累计原生读取。
      resumeTimer = window.setTimeout(() => { resumeTimer = undefined; void captureAutomatic() }, CLIPBOARD_RESUME_DELAY_MS)
    }
    retryAutomaticCapture.current = onChange
    // 无 clipboardchange 的浏览器也能在回到页面后检查；每次仍只接受已 granted 的权限。
    const hasChangeEvent = 'onclipboardchange' in source && typeof source.addEventListener === 'function'
    if (hasChangeEvent) source.addEventListener('clipboardchange', onChange)
    window.addEventListener('focus', onResume)
    window.addEventListener('pageshow', onResume)
    document.addEventListener('visibilitychange', onResume)
    onResume()
    return () => {
      clearResume(); retryAutomaticCapture.current = null
      if (hasChangeEvent) source.removeEventListener('clipboardchange', onChange)
      window.removeEventListener('focus', onResume)
      window.removeEventListener('pageshow', onResume)
      document.removeEventListener('visibilitychange', onResume)
    }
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
    if (captureRequest.current || pasteRequests.current.size || automaticRequest.current) {
      setNotice('正在识别剪贴板内容，请等待读取完成后再保存，避免漏存图片或正文')
      return
    }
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
      for (const entry of entries) {
        const draft = clipboardDraft(current.current, entry.clientId)!
        // 原生记录未编辑且图片无需替换时不复制一份正文，避免保存前突破历史容量。
        if (hydratedDrafts[entry.clientId] || entry.text !== draft.text) hydratedDrafts[entry.clientId] = { ...draft, text: entry.text }
      }
      const hydratedRecords = current.current.records.map((record) => {
        const warnings = warningsByRecord.get(record.id)
        if (!warnings || snapshot.session.saveRequest) return record
        // 本次已重新检查落图结果；清除已解决的旧通用提示，具体文件错误仍保留。
        const retained = (record.warnings ?? []).filter((warning) => !isClipboardImageWarning(warning))
        return { ...record, warnings: [...new Set([...retained, ...warnings])] }
      })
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
        if (drafts[record.id]) drafts[record.id] = { ...drafts[record.id], saveStatus: outcome.status, error: undefined }
        return { ...record, status: outcome.status, materialId: outcome.itemId }
      })
      const failed = selected.length - saved - duplicate
      // 已有相同素材也确认了目标库，下次未锁定时仍应使用本次成功确认的位置。
      publish({ ...next, records, drafts, session: { ...next.session, saveRequest: failed ? request : undefined }, preferences: { ...next.preferences, recentGroupId: saved + duplicate > 0 ? group.id : next.preferences.recentGroupId } })
      setSaveSummary({ saved, duplicate, failed, libraryName: group.name, message: result.message })
      setNotice((failed ? '未确认完成的内容已保留，可以重试' : '保存结果已确认，继续选择其他内容即可') + (imageWarnings.length ? `；部分图片未能保存：${imageWarnings.join('；')}` : ''), failed > 0 || imageWarnings.length > 0)
      await synchronize()
      await Promise.resolve(propsRef.current.onSaved()).catch(() => setNotice('素材已保存，页面刷新暂未完成，可稍后刷新'))
    } catch (error) {
      if (runtime.current.epoch !== epoch) return
      const next = current.current
      const drafts = { ...next.drafts }
      for (const record of selected) {
        if (drafts[record.id]) drafts[record.id] = { ...drafts[record.id], saveStatus: 'failed', error: errorMessage(error) }
      }
      publish({ ...next, drafts })
      setSaveSummary({ saved: 0, duplicate: 0, failed: selected.length, message: errorMessage(error) })
      setNotice(`保存未完成：${errorMessage(error)}；正文和重试编号已保留`)
    } finally { if (runtime.current.epoch === epoch) { runtime.current.saving = false; setBusy(false); flushRefresh(); retryLatestCapture() } }
  }

  function resolveConflict(keepLocal: boolean) {
    const remote = conflictRef.current
    if (!remote) return
    // 差异稿可能改成独立副本；不把远端同 ID 的稿件误称为本次识别。
    setCurrentRecordId(null)
    // 只有用户点击恢复动作才复制到新数据集，不沿用旧库 ID，也不丢掉本机内容。
    if (runtime.current.scope && runtime.current.scope !== remote.scope) {
      const local = current.current
      runtime.current.scope = remote.scope; runtime.current.revision = remote.revision
      publish(copyClipboardDraftsToDataset(remote.state, local, keepLocal))
      setNotice('数据集已更换，本机内容已保留为独立待保存记录；请重新选择目标素材库')
    } else {
      runtime.current.scope = remote.scope
      runtime.current.revision = remote.revision
      publish(mergeClipboardConflict(remote.state, current.current, keepLocal, baseline.current))
      setNotice('已保留另一设备版本；本机有差异的编辑另存为待保存副本')
    }
    baseline.current = remote.state
    conflictRef.current = null; setConflict(null); setDatasetChanged(false)
    void synchronize()
  }

  const dialogProps: ClipboardSaveDialogProps = {
    state, groups: [...props.groups, ...extraGroups.filter((group) => !props.groups.some((item) => item.id === group.id))], busy, reading, loading, notice, noticeAttention, syncStatus, syncStatusAttention, autoCaptureStatus, currentRecordId: state.records.some((record) => record.id === currentRecordId) ? currentRecordId : null, cacheError, saveSummary, conflict: Boolean(conflict), datasetChanged, latestRecordId: state.records[0]?.id ?? null,
    onRetrySync: async () => {
      const epoch = runtime.current.epoch
      if (damagedCache.current && !recoveryExportRequested.current) {
        await ensureLoaded(true)
        if (runtime.current.epoch !== epoch) return
        if (damagedCache.current) { setNotice('原缓存尚未完整读出，请先下载原始缓存保存副本，下载成功后才能恢复本机写入'); return }
      }
      damagedCache.current = false; recoveryExportRequested.current = false
      runtime.current.localSaved = -1; await synchronize(); await cacheLocal()
    },
    onExportDrafts: () => {
      const epoch = runtime.current.epoch
      void import('./sourceArtifactDownload').then(async ({ downloadClipboardBlob }) => {
        let recovery: unknown
        let recoveryRead = !damagedCache.current
        let recoveryError: string | undefined
        if (damagedCache.current) {
          try { recovery = await readRawClipboardCache(runtime.current.cacheKey); recoveryRead = true }
          catch (error) { recoveryError = errorMessage(error) }
        }
        if (runtime.current.epoch !== epoch) return
        downloadClipboardBlob(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), scope: runtime.current.scope, state: current.current, rawCacheRecovery: recovery, rawCacheRecoveryError: recoveryError }, null, 2)], { type: 'application/json' }), 'clipboard-drafts.json')
        if (damagedCache.current && recoveryRead) { recoveryExportRequested.current = true; setNotice('已请求下载原始缓存副本。确认文件已保存后，点击“重试同步与本机存储”恢复写入并替换原缓存') }
        else if (damagedCache.current) setNotice('已请求下载当前草稿；原缓存仍未完整读出，继续保留写入保护，请重试读取')
      }).catch((error) => setNotice(`草稿下载未完成：${errorMessage(error)}`))
    },
    onApplySelection: (ids) => publish(selectClipboardRecords(current.current, ids)),
    onDraftChange,
    onRemove,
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
    onReadCurrent: () => acceptCapture((signal) => readCurrentClipboard(undefined, { signal })),
    onPaste: (data) => acceptCapture((signal) => capturePastedClipboard(data, { signal }), false, true),
    onAddLatest: () => { const s = current.current; if (currentRecordId && s.records.some((record) => record.id === currentRecordId)) publish(selectClipboardRecords(s, [...s.session.selectedIds, currentRecordId])) },
    onSave: save,
    onClose: () => { cancelCapture(); void cacheLocal(); void synchronize(); props.onOpenChange(false) },
    onIgnoreSelected: () => { cancelCapture(); const s = current.current; publish({ ...s, records: s.records.map((record) => s.session.selectedIds.includes(record.id) && record.status === 'pending' ? { ...record, status: 'ignored' } : record) }); props.onOpenChange(false) },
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
    onPreferencesChange: (patch) => {
      if (patch.captureEnabled === false) {
        automaticRequest.current?.abort(); automaticRequest.current = null; captureAgain.current = false
        if (captureSilent.current) { captureRequest.current?.abort(); captureRequest.current = null }
      }
      const s = current.current; publish({ ...s, preferences: { ...s.preferences, ...patch } })
    },
    onRestoreConflict: () => resolveConflict(false), onKeepCurrentDraft: () => resolveConflict(true),
  }
  // 整理窗口可局部重试，已读取内容和未同步草稿继续保存在当前领域实例。
  return props.open ? <DeferredComponent load={loadClipboardSaveDialog} restoreFocusOnRetry componentProps={dialogProps} label="剪贴板整理窗口" errorClassName="connection-banner" fallback={<div role="status">正在打开剪贴板整理窗口…</div>} onCancel={dialogProps.onClose} /> : null
}

function errorMessage(error: unknown) { return error instanceof Error || error instanceof DOMException ? error.message : '请检查网络连接后重试' }

/** 仅标明采集浏览器/平台，不推测来源应用或把设备权限当作共享偏好。 */
function clipboardBrowserSourceLabel() {
  const ua = navigator.userAgent
  const browser = /Edg(?:e|A|iOS)?\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '浏览器'
  const platform = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) || /Mac/.test(ua) && navigator.maxTouchPoints > 1 ? 'iPad' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : ''
  return ['网页剪贴板', browser, platform].filter(Boolean).join(' · ')
}