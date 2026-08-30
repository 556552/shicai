import './materialRelationsStyleLoader'
import { useEffect, useState } from 'react'
import { NativeButton } from '../ui/native'
import { useMaterialRelationBackend } from './backendHooks'
import type { MaterialRelationSummary } from './materialRelations'

type MaterialRelationSummaryBarProps = {
  itemId: number
  summary?: MaterialRelationSummary | null
  onOpenRelations: () => void
}

export function MaterialRelationSummaryBar({ itemId, summary, onOpenRelations }: MaterialRelationSummaryBarProps) {
  const backend = useMaterialRelationBackend()
  const [loaded, setLoaded] = useState<{ itemId: number; summary: MaterialRelationSummary | null } | null>(null)
  const counts = summary ?? (loaded?.itemId === itemId ? loaded.summary : null)

  useEffect(() => {
    if (summary) return
    let cancelled = false
    void backend.loadSummary(itemId).then((next) => {
      if (!cancelled) setLoaded({ itemId, summary: next })
    }).catch(() => {
      if (!cancelled) setLoaded({ itemId, summary: null })
    })
    return () => { cancelled = true }
  }, [backend, itemId, summary])

  if (!counts || counts.total <= 0) return null
  return (
    <div className="material-relation-summary">
      <NativeButton type="button" onClick={onOpenRelations}>
        {counts.total} 条关系 · 出链 {counts.outgoingCount} · 入链 {counts.incomingCount}
      </NativeButton>
    </div>
  )
}
