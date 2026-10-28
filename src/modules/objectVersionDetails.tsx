import { useEffect, useState } from 'react'
import type { ObjectVersionEntry, ObjectVersionFieldChange } from './appSupport'
import { useOpsBackend } from './backendHooks'
import { NativeButton } from '../ui/NativeButton'

function valueText(value: unknown) {
  if (value === null || value === undefined || value === '') return '空'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  try {
    const text = JSON.stringify(value)
    return text ? text.length > 240 ? `${text.slice(0, 239)}…` : text : '复杂值'
  } catch { return '复杂值' }
}

function ObjectVersionChanges({ entry }: { entry: ObjectVersionEntry }) {
  const backend = useOpsBackend()
  const [loadedChanges, setChanges] = useState<ObjectVersionFieldChange[] | null>(null)
  const changes = entry.changesLoaded === false ? loadedChanges : entry.changes
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (entry.changesLoaded !== false) return
    let active = true
    void backend.loadObjectVersions({ versionId: entry.id, limit: 1, includeChanges: true }).then((versions) => {
      if (!active) return
      if (!versions[0]) throw new Error('版本记录已不存在，请刷新列表')
      setChanges(versions[0].changes)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : '字段差异读取失败')
    })
    return () => { active = false }
  }, [backend, entry.changesLoaded, entry.id, retry])
  if (error && entry.changesLoaded === false) return <div role="alert">{error}<NativeButton type="button" onClick={() => { setError(''); setRetry((current) => current + 1) }}>重试</NativeButton></div>
  if (!changes) return <small role="status">正在读取字段差异…</small>
  return changes.length ? <div>{changes.map((change) => <span key={change.path}>
    <strong>{change.label}</strong><em>{valueText(change.before)}</em><i>→</i><em>{valueText(change.after)}</em>
  </span>)}</div> : <small>快照内容没有业务字段变化。</small>
}

export function ObjectVersionDetails({ entry }: { entry: ObjectVersionEntry }) {
  const [open, setOpen] = useState(false)
  return <details className="object-version-diff" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{entry.changesLoaded === false ? '展开查看字段差异' : `字段差异 ${entry.changes.length} 项`}</summary>
    {/* 收起时卸载详情，避免浏览多个大版本后长期保留所有正文。 */}
    {open ? <ObjectVersionChanges key={entry.id} entry={entry} /> : null}
  </details>
}