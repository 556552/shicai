import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { visibleCategoryOutlineNodes, type CategoryOutlineNode } from './categoryOutlineModel'
import { NativeButton } from './NativeButton'
import { nativeClassNames } from './nativeClassNames'

const MAX_VISUAL_DEPTH = 8
const TYPEAHEAD_RESET_MS = 700

export type CategoryOutlineProps = {
  ariaLabel: string
  className?: string
  density?: 'compact' | 'comfortable'
  mobileRootLabel?: string
  nodes: readonly CategoryOutlineNode[]
  selectedKey: string | null
  onSelect: (key: string) => void
  onToggle: (key: string) => void
}

export function CategoryOutline({
  ariaLabel,
  className,
  density = 'compact',
  mobileRootLabel = '自定义分类',
  nodes,
  selectedKey,
  onSelect,
  onToggle,
}: CategoryOutlineProps) {
  const visibleNodes = useMemo(() => visibleCategoryOutlineNodes(nodes), [nodes])
  const nodeByKey = useMemo(() => new Map(nodes.map((node) => [node.key, node])), [nodes])
  const siblingsByParent = useMemo(() => {
    const siblings = new Map<string | null, CategoryOutlineNode[]>()
    for (const node of nodes) siblings.set(node.parentKey, [...(siblings.get(node.parentKey) ?? []), node])
    return siblings
  }, [nodes])
  const rowRefs = useRef(new Map<string, HTMLDivElement>())
  const typeaheadRef = useRef({ query: '', updatedAt: 0 })
  const [focusState, setFocusState] = useState({ key: selectedKey ?? visibleNodes[0]?.key ?? null, selectedKey })
  const selectedNode = selectedKey ? nodeByKey.get(selectedKey) : undefined
  const [mobileNavigation, setMobileNavigation] = useState({
    parentKey: selectedNode?.parentKey ?? null,
    selectedKey,
  })
  const focusedKey = focusState.selectedKey === selectedKey && visibleNodes.some((node) => node.key === focusState.key)
    ? focusState.key
    : selectedKey && visibleNodes.some((node) => node.key === selectedKey)
      ? selectedKey
      : visibleNodes[0]?.key ?? null
  const mobileParentKey = mobileNavigation.selectedKey === selectedKey
    && (!mobileNavigation.parentKey || nodeByKey.has(mobileNavigation.parentKey))
    ? mobileNavigation.parentKey
    : selectedNode?.parentKey ?? null

  const focusNode = (key: string | undefined) => {
    if (!key) return
    setFocusState({ key, selectedKey })
    window.requestAnimationFrame(() => rowRefs.current.get(key)?.focus({ preventScroll: true }))
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>, node: CategoryOutlineNode) => {
    if (event.target !== event.currentTarget) return
    const index = visibleNodes.findIndex((candidate) => candidate.key === node.key)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      focusNode(visibleNodes[index + (event.key === 'ArrowDown' ? 1 : -1)]?.key)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      focusNode(visibleNodes[event.key === 'Home' ? 0 : visibleNodes.length - 1]?.key)
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (node.hasChildren && !node.expanded) onToggle(node.key)
      else focusNode(visibleNodes.find((candidate, candidateIndex) => candidateIndex > index && candidate.parentKey === node.key)?.key)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (node.hasChildren && node.expanded) onToggle(node.key)
      else focusNode(node.parentKey ?? undefined)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(node.key)
      return
    }
    if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return
    const now = event.timeStamp
    const previous = typeaheadRef.current
    const query = `${now - previous.updatedAt <= TYPEAHEAD_RESET_MS ? previous.query : ''}${event.key}`.toLocaleLowerCase()
    typeaheadRef.current = { query, updatedAt: now }
    const ordered = [...visibleNodes.slice(index + 1), ...visibleNodes.slice(0, index + 1)]
    const match = ordered.find((candidate) => candidate.label.toLocaleLowerCase().startsWith(query))
    if (match) {
      event.preventDefault()
      focusNode(match.key)
    }
  }

  const renderDesktopNode = (node: CategoryOutlineNode) => {
    const siblings = siblingsByParent.get(node.parentKey) ?? []
    const selected = selectedKey === node.key
    const style = {
      '--category-outline-indent': `${Math.min(Math.max(node.depth, 0), MAX_VISUAL_DEPTH) * 12}px`,
    } as CSSProperties
    return (
      <div
        className={nativeClassNames('category-outline-row', selected && 'selected')}
        key={node.key}
        ref={(element) => {
          if (element) rowRefs.current.set(node.key, element)
          else rowRefs.current.delete(node.key)
        }}
        role="treeitem"
        aria-expanded={node.hasChildren ? node.expanded : undefined}
        aria-level={node.depth + 1}
        aria-posinset={siblings.findIndex((candidate) => candidate.key === node.key) + 1}
        aria-selected={selected}
        aria-setsize={siblings.length}
        data-depth-capped={node.depth > MAX_VISUAL_DEPTH || undefined}
        tabIndex={focusedKey === node.key ? 0 : -1}
        title={node.path ?? node.label}
        style={style}
        onClick={() => onSelect(node.key)}
        onFocus={() => setFocusState({ key: node.key, selectedKey })}
        onKeyDown={(event) => handleKeyDown(event, node)}
      >
        {node.hasChildren ? (
          <NativeButton
            className="category-outline-disclosure"
            type="button"
            tabIndex={-1}
            aria-label={`${node.expanded ? '折叠' : '展开'} ${node.label}`}
            title={`${node.expanded ? '折叠' : '展开'} ${node.label}`}
            onClick={(event) => {
              event.stopPropagation()
              onToggle(node.key)
              focusNode(node.key)
            }}
          >
            {node.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </NativeButton>
        ) : <span className="category-outline-disclosure-placeholder" aria-hidden="true" />}
        <span className="category-outline-copy">
          {node.content ?? <span className="category-outline-label">{node.label}</span>}
          {node.description ? <small>{node.description}</small> : null}
        </span>
        {node.meta !== undefined ? <small className="category-outline-meta">{node.meta}</small> : null}
        {node.actions ? (
          <span
            className="category-outline-actions"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {node.actions}
          </span>
        ) : null}
      </div>
    )
  }

  const mobileParent = mobileParentKey ? nodeByKey.get(mobileParentKey) : undefined
  const mobileNodes = nodes.filter((node) => node.parentKey === mobileParentKey)
  return (
    <div className={nativeClassNames('category-outline', `category-outline-${density}`, className)}>
      <div className="category-outline-tree" role="tree" aria-label={ariaLabel}>
        {visibleNodes.map(renderDesktopNode)}
      </div>
      <div className="category-outline-mobile" aria-label={ariaLabel}>
        <div className="category-outline-mobile-level">
          {mobileParent ? (
            <NativeButton
              className="category-outline-mobile-back"
              type="button"
              aria-label={`返回 ${mobileParent.parentKey ? nodeByKey.get(mobileParent.parentKey)?.label ?? mobileRootLabel : mobileRootLabel}`}
              title="返回上一级"
              onClick={() => setMobileNavigation({ parentKey: mobileParent.parentKey, selectedKey })}
            >
              <ChevronLeft size={17} />
            </NativeButton>
          ) : <span className="category-outline-mobile-back-placeholder" aria-hidden="true" />}
          <span>
            <small>当前位置</small>
            <strong title={mobileParent?.path ?? mobileRootLabel}>{mobileParent?.label ?? mobileRootLabel}</strong>
          </span>
        </div>
        <div className="category-outline-mobile-list" role="list">
          {mobileNodes.map((node) => {
            const selected = selectedKey === node.key
            return (
              <div className={nativeClassNames('category-outline-mobile-row', selected && 'selected')} role="listitem" key={node.key}>
                {node.content ? (
                  <span
                    className="category-outline-mobile-edit"
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    {node.content}
                  </span>
                ) : (
                  <NativeButton
                    className="category-outline-mobile-select"
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    title={node.path ?? node.label}
                    onClick={() => onSelect(node.key)}
                  >
                    <span className="category-outline-copy">
                      <span className="category-outline-label">{node.label}</span>
                      {node.description ? <small>{node.description}</small> : null}
                    </span>
                    {node.meta !== undefined ? <small className="category-outline-meta">{node.meta}</small> : null}
                    {selected ? <Check className="category-outline-mobile-check" size={16} aria-hidden="true" /> : null}
                  </NativeButton>
                )}
                {node.hasChildren ? (
                  <NativeButton
                    className="category-outline-mobile-enter"
                    type="button"
                    aria-label={`进入 ${node.label} 子分类`}
                    title={`进入 ${node.label} 子分类`}
                    onClick={() => setMobileNavigation({ parentKey: node.key, selectedKey })}
                  >
                    <ChevronRight size={16} />
                  </NativeButton>
                ) : null}
                {node.actions ? <span className="category-outline-actions">{node.actions}</span> : null}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
