import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { categoryOutlineSiblingMetadata, visibleCategoryOutlineNodes, type CategoryOutlineNode } from './categoryOutlineModel'
import { NativeButton } from './NativeButton'
import { ReorderHandle } from './ReorderHandle'
import { nativeClassNames } from './nativeClassNames'
import { useCategoryOutlineMobile } from './useCategoryOutlineMobile'
import { WindowedOutlineRows } from './WindowedOutlineRows'
import { useCategoryOutlineReorder, type CategoryOutlineReorder } from './useCategoryOutlineReorder'

const MAX_VISUAL_DEPTH = 8
const TYPEAHEAD_RESET_MS = 700

export type CategoryOutlineProps = {
  ariaLabel: string
  className?: string
  density?: 'compact' | 'comfortable'
  treeOnly?: boolean
  /** 长名称换行与导航布局独立；默认沿用树形选择器的完整名称展示。 */
  wrapLabels?: boolean
  mobileRootLabel?: string
  nodes: readonly CategoryOutlineNode[]
  selectedKey: string | null
  /** 多选时由集合决定选中态，selectedKey 仍负责当前焦点和移动端位置。 */
  selectedKeys?: ReadonlySet<string>
  focusSelectedOnMount?: boolean
  /** 树形视图显露新建节点，不改变选中或焦点；调用方负责展开祖先。 */
  revealKey?: string | null
  onSelect: (key: string) => void
  onToggle: (key: string) => void
  onReorder?: CategoryOutlineReorder
  canReorder?: (sourceKey: string, targetKey: string) => boolean
  reorderDisabled?: boolean
}

export function CategoryOutline({
  ariaLabel,
  className,
  density = 'compact',
  treeOnly = false,
  wrapLabels = treeOnly,
  mobileRootLabel = '自定义分类',
  nodes,
  selectedKey,
  selectedKeys,
  focusSelectedOnMount = false,
  revealKey,
  onSelect,
  onToggle,
  onReorder,
  canReorder,
  reorderDisabled = false,
}: CategoryOutlineProps) {
  const { rootRef, rowProps, handleProps, draggingKey, handleKeyDown: handleReorderKeyDown, clearTarget } = useCategoryOutlineReorder(nodes, onReorder, canReorder, reorderDisabled)
  const mobileLayout = useCategoryOutlineMobile() && !treeOnly
  // 两种布局共用导航状态，仅挂载当前视图，避免大目录产生隐藏的重复行。
  const visibleNodes = useMemo(() => mobileLayout ? [] : visibleCategoryOutlineNodes(nodes), [nodes, mobileLayout])
  const nodeByKey = useMemo(() => new Map(nodes.map((node) => [node.key, node])), [nodes])
  const siblingMetadata = useMemo(() => categoryOutlineSiblingMetadata(nodes), [nodes])
  const rowRefs = useRef(new Map<string, HTMLDivElement>())
  const revealState = useRef({ key: revealKey, revealed: false })
  const [initialFocusKey] = useState(focusSelectedOnMount ? selectedKey : null)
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
  if (mobileNavigation.selectedKey !== selectedKey) {
    // 切换选中项后丢弃旧的下钻位置，回到相同范围也不会复用旧分支。
    setMobileNavigation({ parentKey: mobileParentKey, selectedKey })
  }

  useLayoutEffect(() => {
    if (initialFocusKey === null) return
    const row = rowRefs.current.get(initialFocusKey)
    const target = row?.getClientRects().length
      ? row
      : rootRef.current?.querySelector<HTMLButtonElement>('.category-outline-mobile-select[aria-current="page"], .category-outline-mobile-select[aria-pressed="true"]')
    // 重挂载只恢复键盘焦点，不驱动页面或目录再次滚动；方向键仍按需显露目标行。
    target?.focus({ preventScroll: true })
  }, [initialFocusKey, rootRef])

  useLayoutEffect(() => {
    if (revealState.current.key !== revealKey) revealState.current = { key: revealKey, revealed: false }
    if (!revealKey || mobileLayout || revealState.current.revealed) return
    const row = rowRefs.current.get(revealKey)
    if (!row) return
    // 等数据和展开状态到齐后仅显露一次，后续快照刷新不抢走用户的滚动位置。
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    revealState.current.revealed = true
  }, [revealKey, visibleNodes, mobileLayout])

  const focusNode = (key: string | undefined) => {
    if (!key) return
    setFocusState({ key, selectedKey })
    window.requestAnimationFrame(() => rowRefs.current.get(key)?.focus())
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>, node: CategoryOutlineNode) => {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (handleReorderKeyDown(event, node)) return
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
      if (node.selectable !== false) onSelect(node.key)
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

  // 编辑时不留下禁用的拖动按钮，名称输入和父分类选择可以使用这部分空间。
  const renderDragHandle = (node: CategoryOutlineNode) => onReorder && node.draggable !== false ? (
    <ReorderHandle label={node.label} className="category-outline-drag-handle quiet" {...handleProps(node)} />
  ) : null

  function renderCopy(node: CategoryOutlineNode, wrapLabel = false) {
    const marker = node.content ? undefined : node.marker
    const Icon = !mobileLayout && node.hasChildren && node.expanded ? marker?.expandedIcon ?? marker?.icon : marker?.icon
    // 紧凑桌面目录只显示名称；手机与舒适密度保留类型，ARIA 描述始终可用。
    const showMarkerLabel = marker && (mobileLayout || density === 'comfortable')
    return (
      <span className={nativeClassNames('category-outline-copy', marker && 'category-outline-marked')}
        onClick={node.content ? (event) => event.stopPropagation() : undefined}
        onKeyDown={node.content ? (event) => event.stopPropagation() : undefined}
      >
        {Icon ? <Icon className="category-outline-marker-icon" size={18} strokeWidth={1.7} aria-hidden="true" /> : null}
        {node.content ?? <span className="category-outline-label" style={wrapLabel ? { whiteSpace: 'normal', overflowWrap: 'anywhere' } : undefined}>{node.label}</span>}
        {showMarkerLabel ? <small className="category-outline-marker-label" aria-hidden="true">{marker.label}</small> : null}
        {node.description ? <small>{node.description}</small> : null}
      </span>
    )
  }

  function renderActions(node: CategoryOutlineNode) {
    const handle = renderDragHandle(node)
    // 编辑或不可排序节点不占空工具位，输入与工具操作也不触发行选择。
    if (!handle && !node.actions) return null
    return <span className="category-outline-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>{handle}{node.actions}</span>
  }

  const renderDesktopNode = (node: CategoryOutlineNode) => {
    const siblings = siblingMetadata.get(node.key)
    const selected = selectedKeys?.has(node.key) ?? selectedKey === node.key
    const style = {
      '--category-outline-indent': `${Math.min(Math.max(node.depth, 0), MAX_VISUAL_DEPTH) * 12}px`,
      cursor: node.selectable === false ? 'default' : undefined,
    } as CSSProperties
    return (
      <div
        className={nativeClassNames('category-outline-row', selected && 'selected')}
        key={node.key}
        ref={(element) => {
          if (element) rowRefs.current.set(node.key, element)
          else rowRefs.current.delete(node.key)
        }}
        {...rowProps(node)}
        role="treeitem"
        aria-description={node.marker?.label}
        aria-keyshortcuts={onReorder && !reorderDisabled && node.draggable !== false ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        aria-expanded={node.hasChildren ? node.expanded : undefined}
        aria-level={node.depth + 1}
        aria-posinset={siblings?.position ?? 1}
        aria-selected={node.selectable === false ? undefined : selected}
        aria-setsize={siblings?.size ?? 1}
        data-depth-capped={node.depth > MAX_VISUAL_DEPTH || undefined}
        tabIndex={focusedKey === node.key ? 0 : -1}
        title={node.path ?? node.label}
        style={style}
        onClick={node.selectable === false ? undefined : () => onSelect(node.key)}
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
        {renderCopy(node, wrapLabels)}
        {node.meta !== undefined ? <small className="category-outline-meta">{node.meta}</small> : null}
        {renderActions(node)}
      </div>
    )
  }

  const mobileParent = mobileParentKey ? nodeByKey.get(mobileParentKey) : undefined
  const mobileNodes = mobileLayout ? nodes.filter((node) => node.parentKey === mobileParentKey) : []
  // 程序定位、内联编辑与拖动源必须保留挂载，离屏窗口不抢走焦点或指针捕获。
  const activeKeys = [focusedKey, selectedKey, draggingKey, mobileLayout ? null : revealKey, ...nodes.filter((node) => Boolean(node.content)).map((node) => node.key)]
  return (
    <div
      className={nativeClassNames('category-outline', `category-outline-${density}`, className)}
      ref={rootRef}
      data-reorderable={Boolean(onReorder) || undefined}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) clearTarget()
      }}
    >
      {/* 空分类没有 treeitem，使用命名组保留上下文，避免声明一棵无节点的树。 */}
      {!mobileLayout ? <WindowedOutlineRows className="category-outline-tree" items={visibleNodes} renderRow={renderDesktopNode}
        activeKeys={activeKeys} layoutKey={`desktop:${density}:${wrapLabels}`}
        containerProps={{ role: visibleNodes.length ? 'tree' : 'group', 'aria-label': ariaLabel, 'aria-multiselectable': visibleNodes.length && selectedKeys ? true : undefined, style: treeOnly ? { display: 'grid' } : undefined }}
      /> : null}
      {mobileLayout ? <div className="category-outline-mobile" role="group" aria-label={ariaLabel}>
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
            <small>当前位置{mobileParent?.marker ? ` · ${mobileParent.marker.label}` : ''}</small>
            <strong title={mobileParent?.path ?? mobileRootLabel}>{mobileParent?.label ?? mobileRootLabel}</strong>
          </span>
        </div>
        <WindowedOutlineRows className="category-outline-mobile-list" items={mobileNodes} activeKeys={activeKeys}
          layoutKey={`mobile:${mobileParentKey}:${density}`} containerProps={{ role: 'list' }} renderRow={(node) => {
            // 手机端与桌面统一由行高亮表达选中，不再重复展示尾部对号。
            const selected = selectedKeys?.has(node.key) ?? selectedKey === node.key
            return (
              <div className={nativeClassNames('category-outline-mobile-row', selected && 'selected')} role="listitem" key={node.key} {...rowProps(node)}>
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
                    disabled={node.selectable === false}
                    aria-current={!selectedKeys && selected ? 'page' : undefined}
                    aria-pressed={selectedKeys && node.selectable !== false ? selected : undefined}
                    aria-description={node.marker?.label}
                    title={node.path ?? node.label}
                    onClick={() => onSelect(node.key)}
                  >
                    {renderCopy(node)}
                    {node.meta !== undefined ? <small className="category-outline-meta">{node.meta}</small> : null}
                  </NativeButton>
                )}
                {node.hasChildren ? (
                  <NativeButton
                    className="category-outline-mobile-enter"
                    type="button"
                    aria-label={`进入 ${node.label} ${node.childNavigationLabel ?? '子分类'}`}
                    title={`进入 ${node.label} ${node.childNavigationLabel ?? '子分类'}`}
                    onClick={() => setMobileNavigation({ parentKey: node.key, selectedKey })}
                  >
                    <ChevronRight size={16} />
                  </NativeButton>
                ) : null}
                {renderActions(node)}
              </div>
            )
          }} />
      </div> : null}
    </div>
  )
}