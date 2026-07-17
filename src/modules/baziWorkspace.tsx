import { useMemo, useState } from 'react'
import { Check, ChevronDown, Copy, Download, Play, ShieldCheck } from 'lucide-react'
import { downloadTextFileFromBrowser } from '../backend'
import '../styles/apple-bazi.css'
import { parseCivilDate, parseCivilTime } from '../calendar/civil'
import { describeBaziResult } from '../calendar/presentation'
import {
  CALENDAR_SUPPORTED_RANGE,
  MIDNIGHT_BAZI_RULE,
  STANDARD_BAZI_RULE,
  type CalendarEngineResult,
  type CalendarInput,
} from '../calendar/types'
import { writeCodeBlockClipboardText } from '../codeBlockUtils'
import { NativeButton } from '../ui/NativeButton'
import { NativeSegmentedControl } from '../ui/NativeSegmentedControl'
import { NativeSelectField } from '../ui/NativeSelectField'
import { NativeTextField } from '../ui/NativeTextField'
import { WorkspacePageOverview } from './workspaceIdentity'

type TimeMode = 'unknown' | 'observed' | 'range'
type Resolution = 'hour' | 'minute' | 'second'
type RuleId = 'standard' | 'midnight'

const TIME_MODE_OPTIONS = [
  { value: 'unknown', label: '时辰未知' },
  { value: 'observed', label: '时间已知' },
  { value: 'range', label: '大致范围' },
] satisfies Array<{ value: TimeMode; label: string }>

const RULE_OPTIONS = [
  { value: 'standard', label: '子初换日', title: '23:00 起计入下一日' },
  { value: 'midnight', label: '午夜换日', title: '00:00 起计入下一日' },
] satisfies Array<{ value: RuleId; label: string; title: string }>

const RESOLUTION_OPTIONS = [
  { value: 'minute', label: '精确到分钟' },
  { value: 'hour', label: '精确到小时' },
  { value: 'second', label: '精确到秒' },
] satisfies Array<{ value: Resolution; label: string }>

const FALLBACK_TIME_ZONES = [
  'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Tokyo',
  'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'UTC',
]

let calendarEnginePromise: Promise<typeof import('../calendar/solver')> | null = null

/** Keeps the form lightweight; the versioned astronomy and timezone data load only when calculation is requested. */
function loadCalendarEngine() {
  calendarEnginePromise ??= import('../calendar/solver').catch((error: unknown) => {
    calendarEnginePromise = null
    throw new Error('历法引擎加载失败，请检查网络后重试。', { cause: error })
  })
  return calendarEnginePromise
}

function browserTimeZones() {
  try {
    const names = Intl.supportedValuesOf('timeZone')
    return names.includes('Asia/Shanghai') ? names : ['Asia/Shanghai', ...names]
  } catch {
    return FALLBACK_TIME_ZONES
  }
}

function pillarsText(pillars: CalendarEngineResult['candidates'][number]['pillars']) {
  return [pillars.year.text, pillars.month.text, pillars.day.text, pillars.hour.text].join(' ')
}

function compactLocalTime(value: string) {
  return value.replace(/:00(?=[+-])/, '').replace(/\[([^\]]+)]$/, ' · $1')
}

function CandidateCard({ candidate, index }: { candidate: CalendarEngineResult['candidates'][number]; index: number }) {
  const pillars = Object.entries(candidate.pillars) as Array<[keyof typeof candidate.pillars, typeof candidate.pillars.year]>
  const labels = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' }
  return (
    <article className="bazi-candidate-card">
      <header>
        <span>候选 {String(index + 1).padStart(2, '0')}</span>
        <strong>{pillarsText(candidate.pillars)}</strong>
      </header>
      <div className="bazi-pillars" aria-label={`候选 ${index + 1} 四柱`}>
        {pillars.map(([key, value]) => (
          <div className="bazi-pillar" key={key}>
            <small>{labels[key]}</small>
            <strong><span>{value.stem}</span><span>{value.branch}</span></strong>
          </div>
        ))}
      </div>
      <div className="bazi-interval-list">
        <small>适用出生时间（结束时刻不包含）</small>
        {candidate.intervals.map((interval, intervalIndex) => (
          <span key={`${interval.start}-${intervalIndex}`}>
            <i aria-hidden="true" />
            {compactLocalTime(interval.localStart)} — {compactLocalTime(interval.localEnd)}
          </span>
        ))}
      </div>
    </article>
  )
}

export function BaziWorkspace() {
  const [date, setDate] = useState('')
  const [timeMode, setTimeMode] = useState<TimeMode>('unknown')
  const [observedTime, setObservedTime] = useState('12:00')
  const [rangeStart, setRangeStart] = useState('09:00')
  const [rangeEnd, setRangeEnd] = useState('11:00')
  const [resolution, setResolution] = useState<Resolution>('minute')
  const [zoneId, setZoneId] = useState('Asia/Shanghai')
  const [ruleId, setRuleId] = useState<RuleId>('standard')
  const [source, setSource] = useState('')
  const [note, setNote] = useState('')
  const [result, setResult] = useState<CalendarEngineResult | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [calculating, setCalculating] = useState(false)
  const zoneNames = useMemo(() => browserTimeZones(), [])
  const resultExplanation = useMemo(() => result ? describeBaziResult(result) : null, [result])

  function buildInput(): CalendarInput {
    const civilDate = parseCivilDate(date)
    const time = timeMode === 'unknown'
      ? { kind: 'unknown' } as const
      : timeMode === 'observed'
        ? { kind: 'observed', time: parseCivilTime(observedTime), resolution } as const
        : { kind: 'range', start: parseCivilTime(rangeStart), end: parseCivilTime(rangeEnd) } as const
    return {
      date: civilDate,
      time,
      zoneId: zoneId.trim(),
      evidence: source.trim() || note.trim() ? { source: source.trim() || undefined, note: note.trim() || undefined } : undefined,
    }
  }

  async function calculate() {
    setCalculating(true)
    setError('')
    setNotice('')
    try {
      const { calculateBazi } = await loadCalendarEngine()
      const nextResult = await calculateBazi(
        buildInput(),
        ruleId === 'standard' ? STANDARD_BAZI_RULE : MIDNIGHT_BAZI_RULE,
      )
      setResult(nextResult)
    } catch (nextError) {
      setResult(null)
      setError(nextError instanceof Error ? nextError.message : '排盘失败，请检查输入。')
    } finally {
      setCalculating(false)
    }
  }

  async function copyResult() {
    if (!result) return
    try {
      const { formatBaziResultText } = await import('../calendar/result')
      await writeCodeBlockClipboardText(formatBaziResultText(result))
      setNotice('结果已复制。')
    } catch {
      setNotice('无法访问剪贴板，请改用导出。')
    }
  }

  function exportResult() {
    if (!result) return
    const birthDate = `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`
    downloadTextFileFromBrowser(`bazi-${birthDate}-${result.fingerprint.slice(0, 8)}.json`, JSON.stringify(result, null, 2))
    setNotice('已导出可复核的 JSON 文件。')
  }

  const summaryItems = result ? [
    { label: '候选命盘', value: `${result.candidates.length} 组`, tone: result.candidates.length === 1 ? 'success' as const : 'info' as const },
    { label: '输入可信度', value: result.certainty.confidence === 'high' ? '高' : result.certainty.confidence === 'medium' ? '中' : '低' },
    { label: '计算规则', value: result.rule.label },
    { label: '计算指纹', value: result.fingerprint.slice(0, 10) },
  ] : [
    { label: '历法范围', value: `${CALENDAR_SUPPORTED_RANGE.minYear}—${CALENDAR_SUPPORTED_RANGE.maxYear}` },
    { label: '时区', value: 'IANA 数据库' },
    { label: '区间规则', value: '[开始, 结束)' },
    { label: '计算方式', value: '本地完成' },
  ]

  return (
    <section className="workspace-module-page bazi-page">
      <WorkspacePageOverview
        module="bazi"
        eyebrow="历法工具"
        title="生辰候选排盘"
        description="不知道具体时辰时，按真实边界列出所有可能的八字，不遗漏、不猜测。"
        actions={result ? (
          <div className="bazi-header-actions">
            <NativeButton variant="secondary" leadingIcon={<Copy size={15} />} onClick={() => void copyResult()}>复制</NativeButton>
            <NativeButton variant="secondary" leadingIcon={<Download size={15} />} onClick={exportResult}>导出</NativeButton>
          </div>
        ) : null}
        summary={{ ariaLabel: '历法排盘摘要', items: summaryItems }}
      />

      <div className="bazi-workbench">
        <form className="bazi-input-card" onSubmit={(event) => { event.preventDefault(); void calculate() }}>
          <div className="bazi-section-heading">
            <span>出生信息</span>
            <small>所有时间均按出生地当时的法定时区解释</small>
          </div>
          <div className="bazi-form-grid">
            <label className="bazi-field">
              <span>出生日期</span>
              <NativeTextField
                type="date"
                min={`${CALENDAR_SUPPORTED_RANGE.minYear}-01-01`}
                max={`${CALENDAR_SUPPORTED_RANGE.maxYear}-12-31`}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                required
              />
            </label>
            <label className="bazi-field bazi-zone-field">
              <span>出生地时区</span>
              <NativeTextField list="bazi-timezone-list" value={zoneId} onChange={(event) => setZoneId(event.target.value)} spellCheck={false} required />
              <datalist id="bazi-timezone-list">
                {zoneNames.map((name) => <option key={name} value={name} />)}
              </datalist>
            </label>
          </div>

          <div className="bazi-field-group">
            <span className="bazi-field-label">出生时间</span>
            <NativeSegmentedControl label="出生时间精度" options={TIME_MODE_OPTIONS} value={timeMode} onChange={setTimeMode} />
          </div>
          {timeMode === 'observed' ? (
            <div className="bazi-form-grid bazi-time-fields">
              <label className="bazi-field">
                <span>记录时间</span>
                <NativeTextField type="time" step={resolution === 'second' ? 1 : 60} value={observedTime} onChange={(event) => setObservedTime(event.target.value)} required />
              </label>
              <NativeSelectField label="记录精度" options={RESOLUTION_OPTIONS} value={resolution} onChange={setResolution} />
            </div>
          ) : null}
          {timeMode === 'range' ? (
            <div className="bazi-form-grid bazi-time-fields">
              <label className="bazi-field">
                <span>最早时间</span>
                <NativeTextField type="time" value={rangeStart} onChange={(event) => setRangeStart(event.target.value)} required />
              </label>
              <label className="bazi-field">
                <span>最晚时间</span>
                <NativeTextField type="time" value={rangeEnd} onChange={(event) => setRangeEnd(event.target.value)} required />
              </label>
            </div>
          ) : null}

          <div className="bazi-field-group">
            <span className="bazi-field-label">换日口径</span>
            <NativeSegmentedControl label="换日规则" options={RULE_OPTIONS} value={ruleId} onChange={setRuleId} />
            <small className="bazi-helper">
              {RULE_OPTIONS.find((option) => option.value === ruleId)?.title}；固定采用立春换年、十二节换月，边界归属下一时段。
            </small>
          </div>

          <details className="bazi-evidence">
            <summary><ChevronDown size={15} /> 记录来源与备注（可选）</summary>
            <div className="bazi-form-grid">
              <label className="bazi-field">
                <span>时间来源</span>
                <NativeTextField value={source} onChange={(event) => setSource(event.target.value)} placeholder="例如：出生证、家人回忆" />
              </label>
              <label className="bazi-field">
                <span>备注</span>
                <NativeTextField value={note} onChange={(event) => setNote(event.target.value)} placeholder="例如：接近凌晨，记录可能有误差" />
              </label>
            </div>
          </details>

          <div className="bazi-submit-row">
            <p><ShieldCheck size={16} /> 输入只在本机计算，不会写入素材库或历史记录。</p>
            <NativeButton variant="primary" leadingIcon={<Play size={16} />} disabled={calculating} type="submit">
              {calculating ? '正在计算…' : '生成全部候选'}
            </NativeButton>
          </div>
          {error ? <p className="bazi-message bazi-message-error" role="alert">{error}</p> : null}
          {notice ? <p className="bazi-message" role="status"><Check size={15} /> {notice}</p> : null}
        </form>

        {result ? (
          <section className="bazi-results" aria-live="polite">
            <div className="bazi-section-heading">
              <span>{result.candidates.length === 1 ? '唯一结果' : `${result.candidates.length} 组候选`}</span>
              <small>{result.candidates.length === 1 ? '当前输入未跨越任何干支边界' : '相同四柱已自动合并，时间区间仍完整保留'}</small>
            </div>
            {result.warnings.length ? (
              <div className="bazi-warning-list">
                {result.warnings.map((warning) => <p key={warning}>{warning}</p>)}
              </div>
            ) : null}
            {resultExplanation ? (
              <div className="bazi-result-guide" aria-label="候选结果说明">
                <div><span>时间处理</span><p>{resultExplanation.timeHandling}</p></div>
                <div><span>候选原因</span><p>{resultExplanation.candidateReason}</p></div>
                <div><span>可信度</span><p>{resultExplanation.confidence}</p></div>
              </div>
            ) : null}
            <div className="bazi-candidate-list">
              {result.candidates.map((candidate, index) => <CandidateCard candidate={candidate} index={index} key={candidate.id} />)}
            </div>
            <details className="bazi-trace">
              <summary><ChevronDown size={15} /> 查看计算依据与边界轨迹</summary>
              <div className="bazi-trace-grid">
                <div>
                  <span>数据快照</span>
                  <code>{result.snapshot.astronomy}</code>
                  <code>{result.snapshot.timezone}</code>
                  <code>{result.snapshot.rules}</code>
                </div>
                <div>
                  <span>计算指纹</span>
                  <code>{result.fingerprint}</code>
                </div>
              </div>
              <ol className="bazi-boundary-list">
                {result.trace.boundaries.map((boundary) => (
                  <li key={boundary.instant}>
                    <time>{boundary.instant}</time>
                    <span>{boundary.label}</span>
                    <small>{boundary.types.join(' · ')}</small>
                  </li>
                ))}
              </ol>
            </details>
          </section>
        ) : (
          <section className="bazi-empty-state">
            <span className="bazi-empty-glyph" aria-hidden="true">甲</span>
            <strong>先确认已知信息，其余交给边界求解器</strong>
            <p>时辰未知时会计算完整一天；只记得大致范围时，只保留该范围内真实可能的命盘。</p>
          </section>
        )}
      </div>
    </section>
  )
}
