import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { NativeButton } from '../ui/NativeButton'

const DEFAULT_CLAMP_HEIGHT = 520
// 只差一点点就不截断：为了几十像素挂出一个展开按钮，比让卡片长一点更烦人。
const CLAMP_TOLERANCE = 64

export type DisplayBodyClampProps = {
  children: ReactNode
  /** 截断高度，单位像素。不同展示密度可以给不同上限。 */
  maxHeight?: number
  /** 用于拼接无障碍标签，例如「第 3 条正文」。 */
  label?: string
}

/**
 * 卡片正文的高度控制。
 *
 * 过去这里是 `max-height + overflow: auto` 的内滚动窗口，鼠标滚到卡片上就会被内层吃掉滚轮，用户必须
 * 先把这张卡滚到底才能继续滚列表；一页里正文、代码块、图表还会叠成三层滚动容器。改成截断 + 底部渐隐
 * + 展开按钮后，滚轮始终属于页面，想读全文再展开。
 */
export function DisplayBodyClamp({ children, maxHeight = DEFAULT_CLAMP_HEIGHT, label = '正文' }: DisplayBodyClampProps) {
  const innerRef = useRef<HTMLDivElement | null>(null)
  const [overflowing, setOverflowing] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const inner = innerRef.current
    if (!inner) return
    // 测量挂在不受 max-height 约束的内层：外层被截断后高度恒定，内容再长也不会触发回调。
    const measure = () => setOverflowing(inner.offsetHeight > maxHeight + CLAMP_TOLERANCE)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [maxHeight, children])

  const clamped = overflowing && !expanded
  const clampStyle = { '--display-clamp-height': `${maxHeight}px` } as CSSProperties
  return (
    <div className={clamped ? 'display-body-clamp is-clamped' : 'display-body-clamp'} style={clampStyle}>
      <div className="display-body-clamp-content">
        {/* 测量层带类名：卡片正文的排版规则要能穿过这两层包装命中 pre，不能只靠结构位置。 */}
        <div className="display-body-clamp-measure" ref={innerRef}>{children}</div>
      </div>
      {overflowing ? (
        <NativeButton
          className="result-expand-button display-body-clamp-toggle"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          <span>{expanded ? `收起${label}` : `展开${label}`}</span>
        </NativeButton>
      ) : null}
    </div>
  )
}
