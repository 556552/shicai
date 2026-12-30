import '../styles/apple-sync-conflicts.css'
import { useEffect, useEffectEvent, useMemo, useState, type CSSProperties } from 'react'
import syncEmptyGlyph from '../assets/system/file-text.svg'
import { loadSyncConflictSnapshotsBackend } from './backendHooks'
import {
  DialogPortal,
  NativeButton,
  NativeCheckbox,
  NativeDialog,
  NativeEmptyState,
  NativeTextField,
} from '../ui/native'
import type { OfflineEditQueueEntry } from './offlineEditQueue'
import {
  defaultSyncConflictChoices,
  mergedSyncConflictPayload,
  syncConflictAssetSummary,
  syncConflictEntityId,
  syncConflictFields,
  syncConflictValueText,
  type SyncConflictChoice,
  type SyncConflictSnapshot,
} from './syncConflict'

type ResolutionPreview = {
  action: 'discard' | 'local' | 'merge' | 'server'
  ids: string[]
  payloads?: Record<string, Record<string, unknown>>
  // 预览内容只能配合当时的版本提交，避免套用后台刷新后未检查的新版本。
  revisions?: Record<string, number>
}

export type SyncConflictCenterProps = {
  isOnline: boolean
  paused: boolean
  queue: OfflineEditQueueEntry[]
  syncing: boolean
  onClose: () => void
  onDiscard: (ids: string[]) => Promise<void> | void
  onPausedChange: (paused: boolean) => void
  onRetry: (
    ids: string[],
    payloads?: Record<string, Record<string, unknown>>,
    revisions?: Record<string, number>,
  ) => Promise<void> | void
}

export function SyncConflictCenter({
  isOnline,
  paused,
  queue,
  syncing,
  onClose,
  onDiscard,
  onPausedChange,
  onRetry,
}: SyncConflictCenterProps) {
  const [activeId, setActiveId] = useState(() => queue.find((entry) => entry.status === 'conflict')?.id ?? queue[0]?.id ?? '')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(
    queue.filter((entry) => entry.status === 'conflict').map((entry) => entry.id),
  ))
  const [loaded, setLoaded] = useState<{
    request: { key: string; isOnline: boolean }
    snapshots: Record<string, SyncConflictSnapshot | null>
    error: string
  } | null>(null)
  const [choices, setChoices] = useState<Record<string, Record<string, SyncConflictChoice>>>({})
  const [snapshotRetry, setSnapshotRetry] = useState(0)
  const [preview, setPreview] = useState<ResolutionPreview | null>(null)
  const [applying, setApplying] = useState(false)
  const [resolutionError, setResolutionError] = useState('')
  const busy = syncing || applying
  // 仅冲突目标、版本或重试次数变化时重读。新请求不能沿用旧版本提交。
  const requests = queue.flatMap((entry) => {
    const id = syncConflictEntityId(entry)
    return entry.entityKey && id && entry.status === 'conflict'
      ? [{ entityKey: entry.entityKey, target: entry.target, id, revision: entry.serverRevision, queueId: entry.id, attempt: entry.attemptCount }]
      : []
  })
  const requestsKey = requests.length ? JSON.stringify(requests) : ''
  const key = requestsKey ? JSON.stringify([requestsKey, snapshotRetry]) : ''
  // 断网时可查看原快照，重连后必须等本轮响应再开放提交。
  const request = useMemo(() => ({ key, isOnline }), [key, isOnline])
  const current = loaded?.request === request || (!isOnline && loaded?.request.key === key) ? loaded : null
  const snapshots = current?.snapshots ?? {}
  const snapshotError = current?.error ?? ''
  const snapshotsLoading = isOnline && Boolean(key) && !current
  const snapshotsUnavailable = snapshotsLoading || Boolean(snapshotError)
  const previewCopy = preview ? resolutionCopy(preview.action) : null
  const activeEntry = queue.find((entry) => entry.id === activeId) ?? queue[0] ?? null
  const activeSnapshot = activeEntry?.entityKey
    ? snapshots[activeEntry.entityKey]
    : null
  const activeFields = useMemo(
    () => activeEntry ? syncConflictFields(activeEntry, activeSnapshot ?? null) : [],
    [activeEntry, activeSnapshot],
  )
  const activeAssets = activeEntry
    ? syncConflictAssetSummary(activeEntry, activeSnapshot ?? null)
    : null
  const selectedEntries = queue.filter((entry) => selectedIds.has(entry.id))
  // 队列会在同步后增删；全选只统计当前仍存在的项目。
  const allSelected = queue.length > 0 && selectedEntries.length === queue.length
  const selectedConflicts = selectedEntries.filter((entry) => entry.status === 'conflict')
  const selectedServerSnapshotsReady = !snapshotsUnavailable && selectedConflicts.every((entry) =>
    Boolean(entry.entityKey) && Object.hasOwn(snapshots, entry.entityKey ?? ''))
  // 显式选择只覆盖对应字段，保留其余字段按三方差异推导的默认版本。
  const activeChoices = { ...defaultSyncConflictChoices(activeFields), ...choices[activeEntry?.id ?? ''] }

  const readSnapshots = useEffectEvent(() =>
    loadSyncConflictSnapshotsBackend(requests.map(({ entityKey, target, id }) => ({ entityKey, target, id }))))

  useEffect(() => {
    if (!requestsKey) return
    // 窗口打开期间收到联网事件时强制重新拉取服务器快照，保持已打开预览锁定的旧版本不变。
    const refreshOnOnline = () => setSnapshotRetry((value) => value + 1)
    window.addEventListener('online', refreshOnOnline)
    return () => window.removeEventListener('online', refreshOnOnline)
  }, [requestsKey])

  useEffect(() => {
    if (!request.isOnline || !request.key) return
    let cancelled = false
    // 推迟到微任务执行：既保持零额外时延，也让 StrictMode 开发双挂载能在清理阶段取消首次重复请求。
    queueMicrotask(() => {
      if (cancelled) return
      void readSnapshots().then((result) => {
        if (cancelled) return
        const snapshots = Object.fromEntries(result.map((entry) => [entry.entityKey, entry.snapshot]))
        setLoaded({ request, snapshots, error: '' })
      }).catch((error) => {
        if (!cancelled) setLoaded({ request, snapshots: {}, error: error instanceof Error ? error.message : String(error) })
      })
    })
    return () => { cancelled = true }
  }, [request])

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAll() {
    setSelectedIds((current) => queue.every((entry) => current.has(entry.id))
      ? new Set()
      : new Set(queue.map((entry) => entry.id)))
  }

  function setFieldChoice(field: string, choice: SyncConflictChoice) {
    if (!activeEntry) return
    setChoices((current) => ({
      ...current,
      [activeEntry.id]: {
        ...current[activeEntry.id],
        [field]: choice,
      },
    }))
  }

  function previewMergedFields() {
    if (!activeEntry || !activeEntry.serverRevision || !activeFields.length) return
    setResolutionError('')
    setPreview({
      action: 'merge',
      ids: [activeEntry.id],
      revisions: currentServerRevisions([activeEntry.id]),
      payloads: {
        [activeEntry.id]: mergedSyncConflictPayload(activeEntry, activeFields, activeChoices),
      },
    })
  }

  async function retrySelected() {
    if (busy || !isOnline) return
    setResolutionError('')
    if (snapshotError) { setSnapshotRetry((value) => value + 1); return }
    if (!selectedEntries.length) return
    setApplying(true)
    const ids = selectedEntries.map((entry) => entry.id)
    try {
      await onRetry(ids, {}, currentServerRevisions(ids))
    } catch (error) {
      setResolutionError(error instanceof Error ? error.message : '重试未完成，请再次尝试。')
    } finally { setApplying(false) }
  }

  async function confirmPreview() {
    if (!preview || busy) return
    setApplying(true)
    setResolutionError('')
    try {
      if (preview.action === 'server' || preview.action === 'discard') {
        await onDiscard(preview.ids)
      } else {
        await onRetry(preview.ids, preview.payloads, preview.revisions)
      }
      setPreview(null)
    } catch (error) {
      setResolutionError(error instanceof Error ? error.message : '操作未完成，请重试。')
    } finally { setApplying(false) }
  }

  function currentServerRevisions(ids: string[]) {
    return Object.fromEntries(queue
      .filter((entry) => ids.includes(entry.id))
      .flatMap((entry) => {
        const snapshot = entry.entityKey ? snapshots[entry.entityKey] : null
        const revision = Math.trunc(Number(snapshot?.revision ?? entry.serverRevision))
        return Number.isSafeInteger(revision) && revision > 0 ? [[entry.id, revision]] : []
      }))
  }

  return (
    <DialogPortal>
      <NativeDialog
        className="sync-conflict-dialog"
        data-dialog-busy={busy || undefined}
        eyebrow={preview ? '恢复前影响预览' : `同步保护 · ${queue.length} 项离线操作 · ${queue.filter((entry) => entry.status === 'conflict').length} 项冲突`}
        label="同步冲突中心"
        onClose={busy ? undefined : onClose}
        overlayClassName="sync-conflict-overlay"
        title={previewCopy ? `${previewCopy.title}${applying ? ' · 正在应用' : ''}` : `同步冲突中心${!queue.length ? ' · 已清空' : !isOnline ? ' · 离线快照' : activeEntry?.status !== 'conflict' ? ' · 待同步/失败' : snapshotsLoading ? ' · 正在读取快照' : snapshotError ? ' · 快照读取失败' : !activeFields.length ? ' · 没有可合并字段' : ''}`}
        footer={preview && previewCopy ? (
          <div className="sync-conflict-footer">
            <NativeButton disabled={busy} onClick={() => setPreview(null)}>返回检查</NativeButton>
            <NativeButton variant={preview.action === 'discard' ? 'danger-filled' : preview.action === 'server' ? 'secondary' : 'primary'} busy={busy} busyLabel="正在应用" onClick={confirmPreview}>{busy ? '正在应用' : previewCopy.confirm}</NativeButton>
          </div>
        ) : !queue.length ? <NativeButton onClick={onClose}>关闭</NativeButton> : (
          <div className="sync-conflict-footer">
            {!snapshotsLoading ? <NativeButton
              className="native-action-button"
              busy={busy}
              busyLabel="正在重试"
              disabled={(!snapshotError && !selectedEntries.length) || busy || !isOnline}
              onClick={retrySelected}
            >
              {snapshotError ? '重新读取服务器快照' : '重试所选'}
            </NativeButton> : null}
            <NativeButton
              className="native-action-button"
              disabled={!selectedEntries.length || busy}
              onClick={() => { setResolutionError(''); setPreview({ action: 'discard', ids: selectedEntries.map((entry) => entry.id) }) }}
            >
              放弃所选
            </NativeButton>
          </div>
        )}
      >
        {preview ? (
          <ResolutionPreviewPanel
            entries={queue.filter((entry) => preview.ids.includes(entry.id))}
            action={preview.action}
            snapshots={snapshots}
            error={resolutionError}
          />
        ) : queue.length ? (
          <>
            {!isOnline ? <p className="sync-conflict-warning sync-conflict-offline" role="status">当前离线，保留已读取内容；重新联网后才能应用解决方案。</p> : null}
            <div className="sync-conflict-toolbar">
              <NativeButton
                className="native-action-button"
                onClick={() => onPausedChange(!paused)}
              >
                {paused ? '恢复自动同步' : '暂停自动同步'}
              </NativeButton>
              <NativeCheckbox
                rootClassName="sync-conflict-select-all"
                checked={allSelected}
                label={`全选 ${queue.length} 项`}
                onChange={selectAll}
              />
              <span className="visually-hidden">{paused ? '队列已暂停' : '队列自动同步中'}</span>
            </div>

            <div className="sync-conflict-layout">
              <aside className="sync-conflict-list" aria-label="离线操作列表">
                <h3>离线操作</h3>
                {queue.map((entry) => (
                  <article className={entry.id === activeEntry?.id ? 'active' : ''} key={entry.id}>
                    <NativeCheckbox
                      aria-label={`选择${entry.description}`}
                      checked={selectedIds.has(entry.id)}
                      onChange={() => toggleSelected(entry.id)}
                    />
                    <NativeButton className="sync-conflict-entry-main" type="button" onClick={() => setActiveId(entry.id)}>
                      <span>
                        <strong>{entry.description}</strong>
                        <em className={`sync-conflict-status ${entry.status}`}>{queueStatusLabel(entry.status)}</em>
                      </span>
                      <small>{targetLabel(entry.target)} · {entry.status === 'conflict' ? '双方修改' : entry.status === 'failed' ? '上次请求失败' : '等待联网'}</small>
                      {entry.errorMessage ? <small className="error visually-hidden">{entry.errorMessage}</small> : null}
                    </NativeButton>
                  </article>
                ))}
              </aside>

              <main className="sync-conflict-detail">
                {resolutionError ? <div className="sync-conflict-warning sync-conflict-error" role="alert">{resolutionError}</div> : null}
                {activeEntry ? (
                  <>
                    {activeEntry.status === 'conflict' && !snapshotsUnavailable && activeFields.length > 0 ? <header>
                      <div>
                        <strong title={`${targetLabel(activeEntry.target)} · 尝试 ${activeEntry.attemptCount} 次 · 本机 r${activeEntry.expectedRevision ?? '—'} / 服务器 r${syncConflictValueText(activeSnapshot?.revision ?? activeEntry.serverRevision ?? '—')}`}>{typeof activeSnapshot?.title === 'string' ? activeSnapshot.title : activeEntry.description}</strong>
                        <p>{activeEntry.status === 'conflict' ? '本机与服务器均有修改；共同祖先为双方修改前版本。' : '本机操作保留，可重试同步或直接放弃。'}</p>
                      </div>
                    </header> : null}

                    {activeEntry.status === 'conflict' ? (
                      <>
                        {snapshotError ? <>
                          <div className="sync-conflict-warning sync-conflict-error" role="alert" title={snapshotError}>服务器快照读取失败，请检查网络后重试。</div>
                          <section className="sync-conflict-preserved"><strong>本机内容保留</strong><p>重新读取前不允许提交字段合并或采用未知服务器版本。</p></section>
                        </> : null}
                        {snapshotsLoading ? <NativeEmptyState className="sync-conflict-empty" role="status" icon={<SyncEmptyGlyph />} title="正在读取服务器快照…" description="本机内容保留，读取完成前不能提交字段合并。" /> : null}
                        {!snapshotsUnavailable && activeSnapshot === null ? (
                          <div className="sync-conflict-warning">服务器对象已删除或不可用，只能保留本机操作或放弃本机修改。</div>
                        ) : null}
                        {!snapshotsUnavailable ? <ConflictComparison
                          choices={activeChoices}
                          fields={activeFields}
                          onChoice={setFieldChoice}
                        /> : null}
                        {!snapshotsUnavailable && activeAssets ? <AssetConflictNotice summary={activeAssets} /> : null}
                        {!snapshotsLoading && activeFields.length > 0 ? <div className="sync-conflict-actions">
                          <NativeButton
                            className="native-action-button primary"
                            disabled={!isOnline || busy || snapshotsUnavailable || !activeSnapshot || !activeFields.length}
                            onClick={previewMergedFields}
                          >
                            预览字段合并
                          </NativeButton>
                          {!snapshotError ? <NativeButton
                            className="native-action-button"
                            disabled={!isOnline || busy || snapshotsUnavailable || !selectedConflicts.length}
                            onClick={() => {
                              setResolutionError('')
                              const ids = selectedConflicts.map((entry) => entry.id)
                              setPreview({ action: 'local', ids, revisions: currentServerRevisions(ids) })
                            }}
                          >
                            批量采用本机
                          </NativeButton> : null}
                          <NativeButton
                            className="native-action-button"
                            disabled={!isOnline || busy || !selectedConflicts.length || !selectedServerSnapshotsReady}
                            onClick={() => { setResolutionError(''); setPreview({ action: 'server', ids: selectedConflicts.map((entry) => entry.id) }) }}
                          >
                            批量采用服务器
                          </NativeButton>
                        </div> : null}
                      </>
                    ) : (
                      <QueuedOperationDetail entry={activeEntry} />
                    )}
                  </>
                ) : null}
              </main>
            </div>
          </>
        ) : (
          <NativeEmptyState
            className="sync-conflict-empty sync-conflict-empty-queue"
            icon={<SyncEmptyGlyph />}
            title="离线队列已清空"
            description="没有待同步、失败或冲突操作。"
          />
        )}
      </NativeDialog>
    </DialogPortal>
  )
}

function SyncEmptyGlyph() {
  return <svg aria-hidden="true" className="workspace-design-glyph" width={24} height={24} style={{ '--workspace-glyph': `url("${syncEmptyGlyph}")` } as CSSProperties} />
}

function ConflictComparison({
  choices,
  fields,
  onChoice,
}: {
  choices: Record<string, SyncConflictChoice>
  fields: ReturnType<typeof syncConflictFields>
  onChoice: (field: string, choice: SyncConflictChoice) => void
}) {
  if (!fields.length) {
    return <NativeEmptyState className="sync-conflict-empty" icon={<SyncEmptyGlyph />} title="没有可合并字段" description="此操作可以重试或直接放弃。" />
  }
  return (
    <div className="sync-conflict-comparison">
      <div className="sync-conflict-columns" aria-hidden="true">
        <span>字段</span>
        <strong>本机版本</strong>
        <strong>服务器版本</strong>
        <strong>共同祖先</strong>
      </div>
      {fields.map((field) => (
        <div className={field.conflicting ? 'sync-conflict-field conflict' : 'sync-conflict-field'} key={field.key}>
          <span>
            <strong>{field.label}</strong>
            <small className="visually-hidden">{field.conflicting ? '双方均已修改' : field.serverChanged ? '仅服务器变化' : '本机修改'}</small>
          </span>
          {(['local', 'server', 'ancestor'] as const).map((choice) => (
            <NativeButton
              aria-pressed={choices[field.key] === choice}
              className={choices[field.key] === choice ? 'selected' : ''}
              key={choice}
              onClick={() => onChoice(field.key, choice)}
              type="button"
            >
              {syncConflictValueText(field[choice])}
            </NativeButton>
          ))}
        </div>
      ))}
    </div>
  )
}

function AssetConflictNotice({
  summary,
}: {
  summary: NonNullable<ReturnType<typeof syncConflictAssetSummary>>
}) {
  return (
    <section className={summary.changed ? 'sync-asset-warning changed' : 'sync-asset-warning'}>
      <div>
        <p>
          {summary.changed ? '图片资产存在版本差异。' : '此对象包含图片资产。'}共同祖先 {summary.ancestorCount} 张，本机 {summary.localCount} 张，服务器 {summary.serverCount} 张。
          图片不会参与文本字段自动合并，请确认后再采用整侧版本。
        </p>
        {summary.serverFiles.length ? <small className="visually-hidden">服务器图片：{summary.serverFiles.join('、')}</small> : null}
      </div>
    </section>
  )
}

function QueuedOperationDetail({ entry }: { entry: OfflineEditQueueEntry }) {
  const fields = syncConflictFields(entry, null)
  const title = typeof entry.ancestor?.title === 'string' ? entry.ancestor.title : entry.description
  return (
    <section className="sync-queued-detail">
      <strong>{entry.status === 'failed' ? '上次同步失败' : '等待同步'}</strong>
      <p>{entry.errorMessage ?? '网络恢复且队列未暂停时会自动重试。'}</p>
      <dl>
        <div><dt>操作对象</dt><dd><NativeTextField value={title} aria-label="操作对象" readOnly /></dd></div>
        {fields.map((field) => <div key={field.key}><dt>{field.label}</dt><dd><NativeTextField value={syncConflictValueText(field.local)} aria-label={field.label} readOnly /></dd></div>)}
      </dl>
      {/* 未识别命令仍可检查原始载荷，不把协议字段暴露为普通表单标签。 */}
      {!fields.length ? <details><summary>操作详情</summary><pre>{JSON.stringify(entry.payload, null, 2)}</pre></details> : null}
    </section>
  )
}

function ResolutionPreviewPanel({
  action,
  entries,
  snapshots,
  error,
}: {
  action: ResolutionPreview['action']
  entries: OfflineEditQueueEntry[]
  snapshots: Record<string, SyncConflictSnapshot | null>
  error: string
}) {
  const affectedFields = entries.reduce((total, entry) =>
    total + syncConflictFields(entry, entry.entityKey ? snapshots[entry.entityKey] ?? null : null).length, 0)
  const assetObjects = entries.filter((entry) =>
    Boolean(syncConflictAssetSummary(entry, entry.entityKey ? snapshots[entry.entityKey] ?? null : null))).length
  const copy = resolutionCopy(action)
  return (
    <section className="sync-resolution-preview">
      <header>
        <div>
          <strong>{copy.title}</strong>
          <p>{copy.description}</p>
        </div>
      </header>
      <div className="sync-resolution-summary">
        <span>对象<strong>{entries.length}</strong></span>
        <span>字段<strong>{affectedFields}</strong></span>
        <span>含图片对象<strong>{assetObjects}</strong></span>
      </div>
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            <strong>{entry.description}</strong>
            <small>{targetLabel(entry.target)} · {queueStatusLabel(entry.status)}</small>
          </li>
        ))}
      </ul>
      {assetObjects ? (
        <div className="sync-conflict-warning">所选对象包含图片；请确认图片数量与文件提示后再继续，图片不会被字段级拼接。</div>
      ) : null}
      {error ? <div className="sync-conflict-warning sync-conflict-error" role="alert">{error}</div> : null}
    </section>
  )
}

function queueStatusLabel(status: OfflineEditQueueEntry['status']) {
  if (status === 'conflict') return '冲突'
  if (status === 'failed') return '失败'
  return '待同步'
}

function targetLabel(target: OfflineEditQueueEntry['target']) {
  if (target === 'material') return '素材'
  if (target === 'quote') return '语录'
  if (target === 'history') return '历史'
  return '数据'
}

function resolutionCopy(action: ResolutionPreview['action']) {
  if (action === 'server') return {
    title: '采用服务器版本',
    description: '所选本机冲突操作会从离线队列移除，界面随后刷新为服务器数据。',
    confirm: '确认采用服务器',
  }
  if (action === 'discard') return {
    title: '放弃离线操作',
    description: '所选操作会从本机队列移除；此操作无法从队列中撤销。',
    confirm: '确认放弃',
  }
  if (action === 'merge') return {
    title: '应用字段级合并',
    description: '按三栏中选定的字段组合生成新版本，并以最新服务器 revision 重新提交。',
    confirm: '确认应用合并',
  }
  return {
    title: '采用本机版本',
    description: '所选本机操作会依次覆盖对应字段；同一对象的多条操作将顺序递进 revision。',
    confirm: '确认采用本机',
  }
}