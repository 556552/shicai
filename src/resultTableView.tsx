import { useMemo, useState, type ReactNode } from 'react'
import type { DisplayItem, MaterialGroupDisplayConfig } from './displayEngine'
import { NativeButton } from './ui/native'

// 表格复用结果卡片的展开与操作入口，列标题遵循素材库配置。
export function ResultTableHeader({ config }: { config?: MaterialGroupDisplayConfig | null }) {
  const contentLabel = config?.fieldMappings?.find((field) => field.role === 'title' && field.visible !== false)?.label || '内容'
  return <div className="result-table-row result-table-header" role="row"><span role="columnheader">序号</span><span role="columnheader">{contentLabel}</span><span role="columnheader">标签</span></div>
}

export function ResultTableRow({ display, tags: savedTags, children }: { display: DisplayItem; tags?: string[]; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const tags = useMemo(
    () => (savedTags ? savedTags.map((tag) => (tag.startsWith('#') ? tag : `#${tag}`)) : [...new Set(display.rawText.match(/#[\p{L}\p{N}_-]+/gu) ?? [])]),
    [display.rawText, savedTags],
  )
  return (
    <div className="result-table-row" role="row" aria-rowindex={display.index + 2}>
      <span role="cell">{display.index + 1}</span>
      <div role="cell"><NativeButton type="button" className="result-table-title" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{display.title}</NativeButton></div>
      <span role="cell">{tags.join(' ')}</span>
      {expanded ? <div className="result-table-detail" role="cell" aria-colspan={3}>{children}</div> : null}
    </div>
  )
}