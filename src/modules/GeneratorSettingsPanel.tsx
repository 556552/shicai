import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { NativeButton } from '../ui/native'

export type GeneratorSettingsPanelProps = {
  source: ReactNode
  controls: ReactNode
  children?: ReactNode
  disabled: boolean
  busy: boolean
  onGenerate: () => unknown
  onOpenRules?: () => void
  hint?: ReactNode
}

/** 各层生成共用设置外观，来源、规则与执行状态由当前步骤提供。 */
export function GeneratorSettingsPanel({ source, controls, children, disabled, busy, onGenerate, onOpenRules, hint }: GeneratorSettingsPanelProps) {
  return <section className="generator-home-settings" aria-label="生成设置">
    <h2>生成设置</h2>
    <div className="generator-home-source">{source}</div>
    <div className="generator-quick-controls">{controls}</div>
    {children}
    {onOpenRules ? <NativeButton className="generator-home-rules" onClick={onOpenRules}><span>更多规则</span><ChevronRight size={20} /></NativeButton> : null}
    <NativeButton className="generate-button" data-testid="generation-submit" onClick={onGenerate} disabled={disabled || busy}>
      <span>{busy ? '正在生成…' : '开始生成'}</span>
    </NativeButton>
    {hint ? <p className="generator-home-persistence">{hint}</p> : null}
  </section>
}