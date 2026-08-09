import '../styles/apple-sync-conflicts.css'
import {
  AlertTriangle,
  Check,
  Image,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Smartphone,
  Trash2,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { loadSyncConflictSnapshotsBackend } from './backendHooks'
import {
  DialogPortal,
  NativeButton,
  NativeCheckbox,
  NativeDialog,
  NativeEmptyState,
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
  const [snapshots, setSnapshots] = useState<Record<string, SyncConflictSnapshot | null>>({})
  const [choices, setChoices] = useState<Record<string, Record<string, SyncConflictChoice>>>({})
  const [loadingSnapshots, setLoadingSnapshots] = useState(false)
  const [snapshotError, setSnapshotError] = useState('')
  const [preview, setPreview] = useState<ResolutionPreview | null>(null)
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
  const selectedConflicts = selectedEntries.filter((entry) => entry.status === 'conflict')
  const selectedServerSnapshotsReady = selectedConflicts.every((entry) =>
    Boolean(entry.entityKey) && Object.hasOwn(snapshots, entry.entityKey ?? ''))
  const activeChoices = activeEntry
    ? choices[activeEntry.id] ?? defaultSyncConflictChoices(activeFields)
    : {}

  useEffect(() => {
    if (!isOnline) return
    const requests = queue.flatMap((entry) => {
      const id = syncConflictEntityId(entry)
      return entry.entityKey && id && entry.status === 'conflict'
        ? [{ entityKey: entry.entityKey, target: entry.target, id }]
        : []
    })
    if (!requests.length) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoadingSnapshots(true)
      setSnapshotError('')
      loadSyncConflictSnapshotsBackend(requests)
        .then((result) => {
          if (cancelled) return
          setSnapshots(Object.fromEntries(result.map((entry) => [entry.entityKey, entry.snapshot])))
        })
        .catch((error) => {
          if (!cancelled) setSnapshotError(error instanceof Error ? error.message : String(error))
        })
        .finally(() => {
          if (!cancelled) setLoadingSnapshots(false)
        })
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isOnline, queue])

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAll() {
    setSelectedIds((current) => current.size === queue.length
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
    setPreview({
      action: 'merge',
      ids: [activeEntry.id],
      payloads: {
        [activeEntry.id]: mergedSyncConflictPayload(activeEntry, activeFields, activeChoices),
      },
    })
  }

  async function confirmPreview() {
    if (!preview) return
    if (preview.action === 'server' || preview.action === 'discard') {
      await onDiscard(preview.ids)
    } else {
      await onRetry(preview.ids, preview.payloads, currentServerRevisions(preview.ids))
    }
    setPreview(null)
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
        data-dialog-busy={syncing || undefined}
        description={`${queue.length} 项离线操作 · ${queue.filter((entry) => entry.status === 'conflict').length} 项 revision 冲突`}
        eyebrow="同步保护"
        label="同步冲突中心"
        onClose={syncing ? undefined : onClose}
        overlayClassName="sync-conflict-overlay"
        title="同步冲突中心"
        footer={(
          <div className="sync-conflict-footer">
            <NativeButton
              className="native-action-button"
              disabled={!selectedEntries.length || syncing || !isOnline}
              leadingIcon={<RefreshCw size={16} />}
              onClick={() => void onRetry(selectedEntries.map((entry) => entry.id), {}, currentServerRevisions(selectedEntries.map((entry) => entry.id)))}
            >
              重试所选
            </NativeButton>
            <NativeButton
              className="native-action-button danger-text"
              disabled={!selectedEntries.length || syncing}
              leadingIcon={<Trash2 size={16} />}
              onClick={() => setPreview({ action: 'discard', ids: selectedEntries.map((entry) => entry.id) })}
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
            syncing={syncing}
            onBack={() => setPreview(null)}
            onConfirm={() => void confirmPreview()}
          />
        ) : queue.length ? (
          <>
            <div className="sync-conflict-toolbar">
              <NativeButton
                className="native-action-button"
                leadingIcon={paused ? <Play size={16} /> : <Pause size={16} />}
                onClick={() => onPausedChange(!paused)}
              >
                {paused ? '恢复自动同步' : '暂停自动同步'}
              </NativeButton>
              <NativeCheckbox
                checked={selectedIds.size === queue.length}
                label={`全选 ${queue.length} 项`}
                onChange={selectAll}
              />
              <span>{paused ? '队列已暂停' : '队列自动同步中'}</span>
            </div>

            <div className="sync-conflict-layout">
              <aside className="sync-conflict-list" aria-label="离线操作列表">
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
                      <small>{entry.entityKey ?? `新增操作 · ${entry.itemCount ?? 1} 条`}</small>
                      {entry.errorMessage ? <small className="error">{entry.errorMessage}</small> : null}
                    </NativeButton>
                  </article>
                ))}
              </aside>

              <main className="sync-conflict-detail">
                {activeEntry ? (
                  <>
                    <header>
                      <div>
                        <span className="eyebrow">{targetLabel(activeEntry.target)} · 尝试 {activeEntry.attemptCount} 次</span>
                        <strong>{activeEntry.description}</strong>
                      </div>
                      <span>本机 r{activeEntry.expectedRevision ?? '—'} / 服务器 r{syncConflictValueText(activeSnapshot?.revision ?? activeEntry.serverRevision ?? '—')}</span>
                    </header>

                    {activeEntry.status === 'conflict' ? (
                      <>
                        {!isOnline ? <div className="sync-conflict-warning">当前离线，保留已读取内容；重新联网后才能应用解决方案。</div> : null}
                        {snapshotError ? <div className="sync-conflict-warning">{snapshotError}</div> : null}
                        {loadingSnapshots ? <div className="sync-conflict-loading">正在读取服务器版本…</div> : null}
                        {!loadingSnapshots && activeSnapshot === null ? (
                          <div className="sync-conflict-warning">服务器对象已删除或不可用，只能保留本机操作或放弃本机修改。</div>
                        ) : null}
                        <ConflictComparison
                          choices={activeChoices}
                          fields={activeFields}
                          onChoice={setFieldChoice}
                        />
                        {activeAssets ? <AssetConflictNotice summary={activeAssets} /> : null}
                        <div className="sync-conflict-actions">
                          <NativeButton
                            className="native-action-button primary"
                            disabled={!isOnline || syncing || !activeSnapshot || !activeFields.length}
                            leadingIcon={<Check size={16} />}
                            onClick={previewMergedFields}
                          >
                            预览字段合并
                          </NativeButton>
                          <NativeButton
                            className="native-action-button"
                            disabled={!isOnline || syncing || !selectedConflicts.length}
                            leadingIcon={<Smartphone size={16} />}
                            onClick={() => setPreview({ action: 'local', ids: selectedConflicts.map((entry) => entry.id) })}
                          >
                            批量采用本机
                          </NativeButton>
                          <NativeButton
                            className="native-action-button"
                            disabled={!isOnline || syncing || !selectedConflicts.length || !selectedServerSnapshotsReady}
                            leadingIcon={<Server size={16} />}
                            onClick={() => setPreview({ action: 'server', ids: selectedConflicts.map((entry) => entry.id) })}
                          >
                            批量采用服务器
                          </NativeButton>
                        </div>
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
            icon={<Check size={22} />}
            title="离线队列已清空"
            description="没有待同步、失败或冲突操作。"
          />
        )}
      </NativeDialog>
    </DialogPortal>
  )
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
    return <NativeEmptyState title="没有可合并字段" description="此操作可以重试或直接放弃。" />
  }
  return (
    <div className="sync-conflict-comparison">
      <div className="sync-conflict-columns" aria-hidden="true">
        <span>字段</span>
        <strong><Smartphone size={15} /> 本机版本</strong>
        <strong><Server size={15} /> 服务器版本</strong>
        <strong><RotateCcw size={15} /> 共同祖先</strong>
      </div>
      {fields.map((field) => (
        <div className={field.conflicting ? 'sync-conflict-field conflict' : 'sync-conflict-field'} key={field.key}>
          <span>
            <strong>{field.label}</strong>
            <small>{field.conflicting ? '双方均已修改' : field.serverChanged ? '仅服务器变化' : '本机修改'}</small>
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
      <Image size={19} />
      <div>
        <strong>{summary.changed ? '图片资产存在版本差异' : '此对象包含图片资产'}</strong>
        <p>
          共同祖先 {summary.ancestorCount} 张，本机 {summary.localCount} 张，服务器 {summary.serverCount} 张。
          图片不会参与文本字段自动合并，请确认后再采用整侧版本。
        </p>
        {summary.serverFiles.length ? <small>服务器图片：{summary.serverFiles.join('、')}</small> : null}
      </div>
    </section>
  )
}

function QueuedOperationDetail({ entry }: { entry: OfflineEditQueueEntry }) {
  return (
    <section className="sync-queued-detail">
      <strong>{entry.status === 'failed' ? '上次同步失败' : '等待同步'}</strong>
      <p>{entry.errorMessage ?? '网络恢复且队列未暂停时会自动重试。'}</p>
      <dl>
        {Object.entries(entry.payload).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{syncConflictValueText(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function ResolutionPreviewPanel({
  action,
  entries,
  snapshots,
  syncing,
  onBack,
  onConfirm,
}: {
  action: ResolutionPreview['action']
  entries: OfflineEditQueueEntry[]
  snapshots: Record<string, SyncConflictSnapshot | null>
  syncing: boolean
  onBack: () => void
  onConfirm: () => void
}) {
  const affectedFields = entries.reduce((total, entry) =>
    total + syncConflictFields(entry, entry.entityKey ? snapshots[entry.entityKey] ?? null : null).length, 0)
  const assetObjects = entries.filter((entry) =>
    Boolean(syncConflictAssetSummary(entry, entry.entityKey ? snapshots[entry.entityKey] ?? null : null))).length
  const copy = resolutionCopy(action)
  return (
    <section className="sync-resolution-preview">
      <header>
        <AlertTriangle size={22} />
        <div>
          <span className="eyebrow">恢复前影响预览</span>
          <strong>{copy.title}</strong>
          <p>{copy.description}</p>
        </div>
      </header>
      <div className="sync-resolution-summary">
        <span><strong>{entries.length}</strong> 个对象</span>
        <span><strong>{affectedFields}</strong> 个字段</span>
        <span><strong>{assetObjects}</strong> 个含图片对象</span>
      </div>
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            <span><strong>{entry.description}</strong><small>{entry.entityKey ?? '新增操作'}</small></span>
            <em>{targetLabel(entry.target)} · {queueStatusLabel(entry.status)}</em>
          </li>
        ))}
      </ul>
      {assetObjects ? (
        <div className="sync-conflict-warning">所选对象包含图片；请确认图片数量与文件提示后再继续，图片不会被字段级拼接。</div>
      ) : null}
      <div className="sync-conflict-actions">
        <NativeButton className="native-action-button" disabled={syncing} onClick={onBack}>返回检查</NativeButton>
        <NativeButton
          className={action === 'discard' || action === 'server' ? 'native-action-button danger-text' : 'native-action-button primary'}
          busy={syncing}
          busyLabel="正在应用"
          leadingIcon={<Check size={16} />}
          onClick={onConfirm}
        >
          {copy.confirm}
        </NativeButton>
      </div>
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
