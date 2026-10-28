import { Sparkles, RefreshCw, CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type WidgetSize = 'small' | 'medium' | 'large'

export type AppleDesktopWidgetProps = {
  className?: string
  size?: WidgetSize
  title?: string
  content?: string
  progressPercentage?: number
  onRefresh?: () => void
  onComplete?: () => void
}

export function AppleDesktopWidget({
  className,
  size = 'medium',
  title = '今日随机灵感闪卡',
  content = '真正有价值的思想，往往诞生于跨学科概念的无规则碰撞。',
  progressPercentage = 75,
  onRefresh,
  onComplete,
}: AppleDesktopWidgetProps) {
  const [isFlipped, setIsFlipped] = useState(false)
  const progress = Math.min(100, Math.max(0, progressPercentage))

  return (
    <div
      className={nativeClassNames(
        'apple-desktop-widget',
        `apple-widget-${size}`,
        isFlipped && 'is-flipped',
        className
      )}
    >
      <div className="apple-widget-header">
        <div className="apple-widget-brand">
          <Sparkles size={14} className="apple-widget-sparkle" />
          <span>{title}</span>
        </div>
        <div className="apple-widget-actions">
          {onRefresh ? (
            <button
              type="button"
              className="apple-widget-btn"
              onClick={onRefresh}
              aria-label="刷新卡片"
            >
              <RefreshCw size={12} />
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="apple-widget-body"
        onClick={() => size === 'large' && setIsFlipped(!isFlipped)}
      >
        <p className="apple-widget-content">{content}</p>
      </div>

      <div className="apple-widget-footer">
        <div className="apple-widget-progress">
          <div
            className="apple-widget-progress-bar"
            style={{ transform: `scaleX(${progress / 100})` }}
          />
        </div>
        <span className="apple-widget-badge tabular-nums" aria-label={`复习进度 ${progress}%`} title="复习进度">{progress}%</span>
        {onComplete ? (
          <button
            type="button"
            className="apple-widget-complete-btn"
            onClick={onComplete}
          >
            <CheckCircle2 size={13} />
            <span>记住了</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}