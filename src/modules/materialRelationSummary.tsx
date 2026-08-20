import '../styles/apple-material-relations.css'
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
  const [counts, setCounts] = useState<MaterialRelationSummary | null>(summary ?? null)

  useEffect(() => {
    if (summary) {
      setCounts(summary)
      return
    }
    let cancelled = false
    void backend.loadSummary(itemId).then((next) => {
      if (!cancelled) setCounts(next)
    }).catch(() => {
      if (!cancelled) setCounts(null)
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
