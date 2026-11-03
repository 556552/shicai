import { useState } from 'react'
import { NativeButton, NativeCheckbox, NativeSelectField } from '../ui/native'

type SpiderVerseShowcasePreferencesProps = {
  durationMs: number
  onApply: () => boolean
  onDurationChange: (duration: number) => void
  onQuotesChange: (visible: boolean) => void
  onReset: () => void
  showQuotes: boolean
}

/** 展台只编辑草稿，明确应用后才改变真实点击动画。 */
export function SpiderVerseShowcasePreferences({ durationMs, onApply, onDurationChange, onQuotesChange, onReset, showQuotes }: SpiderVerseShowcasePreferencesProps) {
  const [error, setError] = useState('')
  const durations = [...new Set([1_200, 2_400, 4_800, 6_000, 8_000, 10_000, durationMs])].sort((left, right) => left - right)
  return (
    <>
      <div className="spider-verse-showcase-control-row">
        <NativeSelectField label="点击动画时长" value={`${durationMs}`} onChange={(value) => onDurationChange(Number(value))} options={durations.map((value) => ({ value: `${value}`, label: `${value / 1_000} 秒` }))} />
        <NativeCheckbox label="显示台词字幕" checked={showQuotes} onChange={(event) => onQuotesChange(event.target.checked)} />
      </div>
      <div className="spider-verse-showcase-control-row">
        <NativeButton variant="primary" onClick={() => setError(onApply() ? '' : '此浏览器无法保存设置，请允许本地存储后重试。')}>应用到点击动画</NativeButton>
        <NativeButton variant="secondary" onClick={() => { onReset(); setError('') }}>恢复默认设置</NativeButton>
      </div>
      <p className="spider-verse-showcase-caption" role={error ? 'alert' : undefined}>{error || '主题、字幕和点击时长仅保存在此浏览器；关闭展台不会保存未应用的设置。'}</p>
    </>
  )
}