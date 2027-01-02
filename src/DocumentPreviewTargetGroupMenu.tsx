import { useState } from 'react'
import { flushSync } from 'react-dom'
import { NativeMenu, NativeTextField } from './ui/native'
import { PREVIEW_TARGET_GROUP_PAGE_SIZE, selectNumberValue, visiblePreviewTargetGroups, type DocumentTargetGroup } from './modules/documentImportPreviewSupport'

// 仅展开目标菜单时检索列表，避免大型素材库在每行预览中重复构造选项。
export function PreviewTargetGroupMenu({
  value,
  defaultLabel,
  label,
  groups,
  disabled,
  onChange,
}: {
  value: number | ''
  defaultLabel?: string
  label?: string
  groups: DocumentTargetGroup[]
  disabled?: boolean
  onChange: (next: number | '') => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const page = expanded ? visiblePreviewTargetGroups(groups, value, query, PREVIEW_TARGET_GROUP_PAGE_SIZE, pageIndex) : null
  const selected = !expanded && typeof value === 'number' ? groups.find((group) => group.id === value) : undefined
  const visibleGroups = page?.groups ?? (selected ? [selected] : [])
  const showSearch = expanded && groups.length > PREVIEW_TARGET_GROUP_PAGE_SIZE

  function expand() {
    if (!expanded) flushSync(() => setExpanded(true))
  }

  const menu = (
    <NativeMenu
      className="document-preview-target"
      title={label ?? '目标素材库'}
      aria-label={label}
      value={value === '' ? '' : String(value)}
      onChange={(event) => onChange(selectNumberValue(event.target.value))}
      disabled={disabled}
      onPointerDown={expand}
    >
      {value !== '' && !visibleGroups.some((entry) => entry.id === value)
        ? <option value={value} disabled>原素材库不可用，请重新选择</option> : null}
      {defaultLabel !== undefined ? <option value="">默认：{defaultLabel}</option> : null}
      {visibleGroups.map((group) => (
        <option key={group.id} value={group.id}>{group.path ?? group.name}</option>
      ))}
    </NativeMenu>
  )

  return (
    <div className="document-preview-target-wrap" onFocus={expand} onBlur={(event) => {
      // 搜索框与原生菜单共用焦点边界，内部切换不卸载仍在输入的搜索框。
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
    }}>
      {label ? <label><span>{label}</span>{menu}</label> : null}
      {showSearch ? (
        <NativeTextField
          className="document-preview-target-search"
          value={query}
          placeholder="搜索素材库"
          aria-label="搜索目标素材库"
          onChange={(event) => { setQuery(event.target.value); setPageIndex(0) }}
          onPointerDown={(event) => event.stopPropagation()}
        />
      ) : null}
      {!label ? menu : null}
      {page?.truncated ? (
        <NativeMenu
          aria-label="素材库页码"
          value={page.index}
          onChange={(event) => setPageIndex(Number(event.target.value))}
          disabled={disabled}
        >
          {Array.from({ length: page.pageCount }, (_, index) => (
            <option key={index} value={index}>第 {index + 1} / {page.pageCount} 页</option>
          ))}
        </NativeMenu>
      ) : null}
    </div>
  )
}