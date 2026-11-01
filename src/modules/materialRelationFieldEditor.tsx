import './materialRelationsStyleLoader'
import { useEffect, useState } from 'react'
import type { CustomFieldDefinition } from '../customFields'
import { NativeButton, NativeEmptyState, NativeTextField } from '../ui/native'
import { useMaterialRelationBackend } from './backendHooks'
import { nodeLabel } from './materialRelationErrors'
import type { MaterialGraphNode } from './materialRelations'

type MaterialRelationFieldEditorProps = {
  field: CustomFieldDefinition
  itemId: number
  value: number[]
  onChange: (value: number[]) => void
}

export function MaterialRelationFieldEditor({ field, itemId, value, onChange }: MaterialRelationFieldEditorProps) {
  const backend = useMaterialRelationBackend()
  const [term, setTerm] = useState('')
  const [targets, setTargets] = useState<MaterialGraphNode[]>([])
  const selected = new Set(value)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      void backend.searchTargets(itemId, term, field.relationGroupId ?? null).then((rows) => {
        if (!cancelled) setTargets(rows)
      }).catch(() => {
        if (!cancelled) setTargets([])
      })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [backend, field.relationGroupId, itemId, term])

  // 多选保留原生按钮的键盘操作，通过按下状态向辅助技术说明是否已关联。
  return (
    <div className="material-relation-field">
      <div className="material-relation-field-chips">
        {value.map((id) => {
          const target = targets.find((entry) => entry.id === id)
          return (
            <NativeButton key={id} type="button" aria-label={`移除关联：${target ? nodeLabel(target) : `#${id}`}`} onClick={() => onChange(value.filter((entry) => entry !== id))}>
              {target ? nodeLabel(target) : `#${id}`} ×
            </NativeButton>
          )
        })}
      </div>
      <NativeTextField value={term} aria-label={`${field.name}：搜索要关联的素材`} placeholder="搜索要关联的素材" onChange={(event) => setTerm(event.target.value)} />
      <div className="material-relation-targets" role="group" aria-label={field.name}>
        {!targets.length ? <NativeEmptyState title="未找到素材" /> : targets.map((target) => (
          <NativeButton
            className={selected.has(target.id) ? 'material-relation-target selected' : 'material-relation-target'}
            key={target.id}
            type="button"
            aria-pressed={selected.has(target.id)}
            onClick={() => onChange(selected.has(target.id) ? value.filter((id) => id !== target.id) : [...value, target.id])}
          >
            <strong>{nodeLabel(target)}</strong>
            <small>{target.groupName} · #{target.id}</small>
          </NativeButton>
        ))}
      </div>
    </div>
  )
}
