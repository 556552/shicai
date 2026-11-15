import { useState } from 'react'
import { flushSync } from 'react-dom'
import { NativeMenu, NativeTextField } from './ui/native'
import { PREVIEW_TARGET_GROUP_PAGE_SIZE, selectNumberValue, visiblePreviewTargetGroups, type DocumentTargetGroup } from './modules/documentImportPreviewSupport'

// 仅展开目标菜单时检索列表，避免大型素材库在每行预览中重复构造选项。
export function PreviewTargetGroupMenu({
  value,
  defaultLabel,
  groups,
  disabled,
  onChange,
}: {
  value: number | ''
  defaultLabel: string
  groups: DocumentTargetGroup[]
  disabled?: boolean
  onChange: (next: number | '') => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const selected = typeof value === 'number' ? groups.find((group) => group.id === value) : undefined
  const visibleGroups = expanded
    ? visiblePreviewTargetGroups(groups, value, query, PREVIEW_TARGET_GROUP_PAGE_SIZE).groups
    : selected ? [selected] : []
  const showSearch = expanded && groups.length > PREVIEW_TARGET_GROUP_PAGE_SIZE

  function expand() {
    if (!expanded) flushSync(() => setExpanded(true))
  }

  return (
    <div className="document-preview-target-wrap" onFocus={expand} onBlur={(event) => {
      // 搜索框与原生菜单共用焦点边界，内部切换不卸载仍在输入的搜索框。
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
    }}>
      {showSearch ? (
        <NativeTextField
          className="document-preview-target-search"
          value={query}
          placeholder="搜索素材库"
          aria-label="搜索目标素材库"
          onChange={(event) => setQuery(event.target.value)}
          onPointerDown={(event) => event.stopPropagation()}
        />
      ) : null}
      <NativeMenu
        className="document-preview-target"
        title="目标素材库"
        value={value === '' ? '' : String(value)}
        onChange={(event) => onChange(selectNumberValue(event.target.value))}
        disabled={disabled}
        onPointerDown={expand}
      >
        <option value="">默认：{defaultLabel}</option>
        {visibleGroups.map((group) => (
          <option key={group.id} value={group.id}>{group.path ?? group.name}</option>
        ))}
      </NativeMenu>
    </div>
  )
}