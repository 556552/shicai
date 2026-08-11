import { Sparkles } from 'lucide-react'
import { nativeClassNames } from './nativeClassNames'

export type InspirationMatch = {
  id: string
  title: string
  content: string
  category?: string
  similarity: number
  matchPercentage: string
}

export type InspirationNebulaCardProps = {
  className?: string
  matches: InspirationMatch[]
  onSelectMatch?: (match: InspirationMatch) => void
}

export function InspirationNebulaCard({
  className,
  matches,
  onSelectMatch,
}: InspirationNebulaCardProps) {
  if (!matches || matches.length === 0) return null

  return (
    <div className={nativeClassNames('inspiration-nebula-card', className)}>
      <div className="inspiration-nebula-header">
        <Sparkles size={16} className="inspiration-sparkles-icon" />
        <span>灵感星云跨维联想</span>
      </div>
      <div className="inspiration-nebula-list">
        {matches.map((item) => (
          <button
            key={item.id}
            type="button"
            className="inspiration-match-item"
            onClick={() => onSelectMatch?.(item)}
          >
            <div className="inspiration-item-info">
              <span className="inspiration-item-title">{item.title}</span>
              <p className="inspiration-item-preview">{item.content.slice(0, 50)}...</p>
            </div>
            <span className="inspiration-match-badge tabular-nums">{item.matchPercentage}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
