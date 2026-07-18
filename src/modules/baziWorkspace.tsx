import { useMemo, useState } from 'react'
import { Check, ChevronDown, Clock3, Copy, FileJson, FileText, Play, RefreshCw, ShieldCheck } from 'lucide-react'
import { downloadTextFileFromBrowser } from '../backend'
import '../styles/apple-bazi.css'
import { parseCivilDate, parseCivilTime } from '../calendar/civil'
import { describeBaziResult } from '../calendar/presentation'
import {
  CALENDAR_SUPPORTED_RANGE,
  MIDNIGHT_BAZI_RULE,
  STANDARD_BAZI_RULE,
  type BaziCandidate,
  type CalendarEngineResult,
  type CalendarInput,
  type FourPillars,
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
type PillarKey = keyof FourPillars

const TIME_MODE_OPTIONS = [
  { value: 'unknown', label: '时辰未知' },
  { value: 'observed', label: '时间已知' },
  { value: 'range', label: '大致范围' },
] satisfies Array<{ value: TimeMode; label: string }>

const RULE_OPTIONS = [
  { value: 'standard', label: '子初换日', description: '23:00 起计入下一日' },
  { value: 'midnight', label: '午夜换日', description: '00:00 起计入下一日' },
] satisfies Array<{ value: RuleId; label: string; description: string }>

const RESOLUTION_OPTIONS = [
  { value: 'minute', label: '精确到分钟' },
  { value: 'hour', label: '精确到小时' },
  { value: 'second', label: '精确到秒' },
] satisfies Array<{ value: Resolution; label: string }>

const FALLBACK_TIME_ZONES = [
  'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Tokyo',
  'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'UTC',
]

const TIME_ZONE_CITIES: Record<string, string> = {
  'Asia/Shanghai': '上海 / 中国大陆',
  'Asia/Hong_Kong': '香港',
  'Asia/Taipei': '台北',
  'Asia/Tokyo': '东京',
  'Asia/Kathmandu': '加德满都',
  'Asia/Kolkata': '加尔各答',
  'Europe/London': '伦敦',
  'Europe/Paris': '巴黎',
  'America/New_York': '纽约',
  'America/Los_Angeles': '洛杉矶',
  UTC: '协调世界时',
}

const PILLAR_LABELS: Record<PillarKey, string> = {
  year: '年柱',
  month: '月柱',
  day: '日柱',
  hour: '时柱',
}

const TRACE_TYPE_LABELS = {
  INPUT: '输入',
  HOUR: '时辰',
  DAY: '换日',
  SOLAR_TERM: '节气',
  TIMEZONE: '时区跳变',
} as const

let calendarEnginePromise: Promise<typeof import('../calendar/solver')> | null = null

/** Keeps the form lightweight; the versioned astronomy and timezone data load only when the user engages with it. */
function loadCalendarEngine() {
  calendarEnginePromise ??= import('../calendar/solver').catch((error: unknown) => {
    calendarEnginePromise = null
    throw new Error('历法引擎加载失败，请稍后重试。', { cause: error })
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

function timeZoneDescription(zoneId: string, date: string) {
  const city = TIME_ZONE_CITIES[zoneId] ?? zoneId.split('/').at(-1)?.replaceAll('_', ' ') ?? zoneId
  try {
    const sample = date ? new Date(`${date}T12:00:00Z`) : new Date()
    const name = new Intl.DateTimeFormat('zh-CN', { timeZone: zoneId, timeZoneName: 'long' })
      .formatToParts(sample)
      .find((part) => part.type === 'timeZoneName')?.value
    return name ? `${city} · ${name}` : city
  } catch {
    return '请输入有效的 IANA 时区，例如 Asia/Shanghai'
  }
}

function parseLocalDateTime(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?([+-][^[]+)?\[([^\]]+)]$/.exec(value)
  if (!match) return null
  return { date: `${match[1]}-${match[2]}-${match[3]}`, month: match[2], day: match[3], hour: match[4], minute: match[5], second: match[6] ?? '00', offset: match[7] ?? '', zoneId: match[8] }
}

function formatInterval(start: string, end: string, includeOffset = false) {
  const from = parseLocalDateTime(start)
  const to = parseLocalDateTime(end)
  if (!from || !to) return `${start} — ${end}`
  const showSeconds = from.second !== '00' || to.second !== '00'
  const fromTime = `${from.hour}:${from.minute}${showSeconds ? `:${from.second}` : ''}`
  const toTime = `${to.hour}:${to.minute}${showSeconds ? `:${to.second}` : ''}`
  const range = from.date === to.date
    ? `${fromTime}–${toTime}`
    : `${from.month}月${from.day}日 ${fromTime}–${to.month}月${to.day}日 ${toTime}`
  return includeOffset && from.offset ? `${range}（UTC${from.offset}）` : range
}

function candidateTimeLabel(candidate: BaziCandidate) {
  if (candidate.intervals.length > 1) return `${candidate.intervals.length} 个真实时刻`
  const interval = candidate.intervals[0]
  if (!interval) return '时间待确认'
  const from = parseLocalDateTime(interval.localStart)
  const to = parseLocalDateTime(interval.localEnd)
  if (from && to && from.date !== to.date) {
    const showSeconds = from.second !== '00' || to.second !== '00'
    const fromTime = `${from.hour}:${from.minute}${showSeconds ? `:${from.second}` : ''}`
    const toTime = `${to.hour}:${to.minute}${showSeconds ? `:${to.second}` : ''}`
    return `${fromTime}–次日 ${toTime}`
  }
  return formatInterval(interval.localStart, interval.localEnd)
}

function inputPrecisionLabel(result: CalendarEngineResult) {
  if (result.input.time.kind === 'unknown') return '时间未知'
  if (result.input.time.kind === 'range') return '大致范围'
  return result.input.time.resolution === 'second' ? '精确到秒' : result.input.time.resolution === 'minute' ? '精确到分钟' : '精确到小时'
}

function formStateSignature(values: Record<string, string>) {
  return JSON.stringify(values)
}

function variablePillars(result: CalendarEngineResult) {
  const keys: PillarKey[] = ['year', 'month', 'day', 'hour']
  return new Set(keys.filter((key) => new Set(result.candidates.map((candidate) => candidate.pillars[key].text)).size > 1))
}

function CandidateTimeline({
  candidates,
  selectedIndex,
  onSelect,
}: {
  candidates: BaziCandidate[]
  selectedIndex: number
  onSelect: (index: number) => void
}) {
  return (
    <div className="bazi-timeline" aria-label="候选出生时段">
      {candidates.map((candidate, index) => (
        <NativeButton
          aria-pressed={selectedIndex === index}
          className={selectedIndex === index ? 'active' : ''}
          key={candidate.id}
          onClick={() => onSelect(index)}
          type="button"
        >
          <span>{candidate.pillars.hour.branch}时</span>
          <small>{candidateTimeLabel(candidate)}</small>
          {candidate.intervals.length > 1 ? <i>{candidate.intervals.length} 个分支</i> : null}
        </NativeButton>
      ))}
    </div>
  )
}

function CandidateDetail({
  candidate,
  index,
  variable,
  zoneDescription,
}: {
  candidate: BaziCandidate
  index: number
  variable: Set<PillarKey>
  zoneDescription: string
}) {
  const pillars = Object.entries(candidate.pillars) as Array<[PillarKey, typeof candidate.pillars.year]>
  const titleId = `bazi-candidate-${index + 1}`
  return (
    <article className="bazi-candidate-detail" aria-labelledby={titleId}>
      <header>
        <span><Clock3 size={15} /> {candidate.pillars.hour.branch}时</span>
        <h3 id={titleId}>候选命盘 {String(index + 1).padStart(2, '0')}</h3>
      </header>
      <div className="bazi-pillars" aria-label={`候选 ${index + 1} 四柱`}>
        {pillars.map(([key, value]) => (
          <div className={variable.has(key) ? 'bazi-pillar is-variable' : 'bazi-pillar'} key={key}>
            <small>{PILLAR_LABELS[key]}{variable.has(key) ? ' · 可能变化' : ''}</small>
            <strong><span>{value.stem}</span><span>{value.branch}</span></strong>
          </div>
        ))}
      </div>
      <div className="bazi-interval-list">
        <div><small>适用出生时间</small><span>{zoneDescription}</span></div>
        {candidate.intervals.map((interval, intervalIndex) => (
          <p key={`${interval.start}-${intervalIndex}`}>
            <i aria-hidden="true" />
            <span>{formatInterval(interval.localStart, interval.localEnd, candidate.intervals.length > 1)}</span>
            {candidate.intervals.length > 1 ? <small>第 {intervalIndex + 1} 个真实时刻</small> : null}
          </p>
        ))}
        <small>区间采用“包含开始、不包含结束”的规则。</small>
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
  const [calculatedSignature, setCalculatedSignature] = useState('')
  const [selectedCandidateIndex, setSelectedCandidateIndex] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [calculating, setCalculating] = useState(false)
  const zoneNames = useMemo(() => browserTimeZones(), [])
  const formSignature = useMemo(() => formStateSignature({
    date, timeMode, observedTime, rangeStart, rangeEnd, resolution, zoneId, ruleId, source, note,
  }), [date, note, observedTime, rangeEnd, rangeStart, resolution, ruleId, source, timeMode, zoneId])
  const resultExplanation = useMemo(() => result ? describeBaziResult(result) : null, [result])
  const currentZoneDescription = useMemo(() => timeZoneDescription(zoneId.trim(), date), [date, zoneId])
  const resultZoneDescription = useMemo(() => result ? timeZoneDescription(
    result.input.zoneId,
    `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`,
  ) : '', [result])
  const isResultStale = Boolean(result && calculatedSignature !== formSignature)
  const selectedCandidate = result?.candidates[selectedCandidateIndex] ?? result?.candidates[0]
  const varyingPillars = useMemo(() => result ? variablePillars(result) : new Set<PillarKey>(), [result])
  const timeBranchCount = result?.candidates.reduce((count, candidate) => count + candidate.intervals.length, 0) ?? 0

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
    const requestSignature = formSignature
    setCalculating(true)
    setError('')
    setNotice('')
    try {
      const input = buildInput()
      const { calculateBazi } = await loadCalendarEngine()
      const nextResult = await calculateBazi(
        input,
        ruleId === 'standard' ? STANDARD_BAZI_RULE : MIDNIGHT_BAZI_RULE,
      )
      setResult(nextResult)
      setCalculatedSignature(requestSignature)
      setSelectedCandidateIndex(0)
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : '排盘失败，请检查输入。')
    } finally {
      setCalculating(false)
    }
  }

  async function copyResult() {
    if (!result || isResultStale) return
    try {
      const { formatBaziResultText } = await import('../calendar/result')
      await writeCodeBlockClipboardText(formatBaziResultText(result))
      setNotice('命盘摘要已复制。')
    } catch {
      setNotice('无法访问剪贴板，请改用导出报告。')
    }
  }

  async function exportReport() {
    if (!result || isResultStale) return
    const { formatBaziResultText } = await import('../calendar/result')
    const birthDate = `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`
    downloadTextFileFromBrowser(`bazi-report-${birthDate}-${result.fingerprint.slice(0, 8)}.txt`, formatBaziResultText(result))
    setNotice('已导出可阅读的命盘报告。')
  }

  function exportArchive() {
    if (!result || isResultStale) return
    const birthDate = `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`
    downloadTextFileFromBrowser(`bazi-archive-${birthDate}-${result.fingerprint.slice(0, 8)}.json`, JSON.stringify(result, null, 2))
    setNotice('已导出可复核的计算档案。')
  }

  const summaryItems = result ? [
    { label: '候选四柱', value: `${result.candidates.length} 组`, tone: result.candidates.length === 1 ? 'success' as const : 'info' as const },
    { label: '时间精度', value: inputPrecisionLabel(result) },
    { label: '真实时刻', value: `${timeBranchCount} 个` },
    { label: '换日规则', value: result.rule.label },
  ] : [
    { label: '输入历法', value: '公历' },
    { label: '历法范围', value: `${CALENDAR_SUPPORTED_RANGE.minYear}—${CALENDAR_SUPPORTED_RANGE.maxYear}` },
    { label: '时间基准', value: '出生地法定时间' },
    { label: '隐私', value: '仅本机计算' },
  ]

  const resultTitle = result?.candidates.length === 1
    ? timeBranchCount > 1 ? `1 组四柱 · ${timeBranchCount} 个真实时刻` : '唯一命盘'
    : `${result?.candidates.length ?? 0} 组候选命盘`
  const submitLabel = calculating
    ? '正在计算…'
    : result ? '重新计算' : timeMode === 'observed' ? '生成命盘' : '生成候选'

  return (
    <section className="workspace-module-page bazi-page">
      <WorkspacePageOverview
        module="bazi"
        eyebrow="历法工具"
        title={<h1 className="bazi-page-title">生辰候选排盘</h1>}
        description="不知道具体时辰时，按真实时间边界保留所有可能命盘。"
        actions={result ? (
          <div className="bazi-header-actions">
            <NativeButton disabled={isResultStale} variant="secondary" leadingIcon={<Copy size={15} />} onClick={() => void copyResult()}>复制</NativeButton>
            <NativeButton disabled={isResultStale} variant="secondary" leadingIcon={<FileText size={15} />} onClick={() => void exportReport()}>导出报告</NativeButton>
            <NativeButton disabled={isResultStale} variant="secondary" leadingIcon={<FileJson size={15} />} onClick={exportArchive}>计算档案</NativeButton>
          </div>
        ) : null}
        summary={{ ariaLabel: '历法排盘摘要', items: summaryItems }}
      />

      <p className="visually-hidden" role="status" aria-live="polite">
        {result && !isResultStale ? `${resultTitle}已生成。` : isResultStale ? '出生信息已修改，需要重新计算。' : ''}
      </p>

      <div className="bazi-workbench">
        <form
          aria-busy={calculating}
          className="bazi-input-card"
          onFocusCapture={() => void loadCalendarEngine()}
          onPointerEnter={() => void loadCalendarEngine()}
          onSubmit={(event) => { event.preventDefault(); void calculate() }}
        >
          <div className="bazi-section-heading">
            <h2>出生信息</h2>
            <small>按出生地当时施行的法定时间解释</small>
          </div>
          <div className="bazi-form-grid">
            <label className="bazi-field">
              <span>公历出生日期</span>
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
              <NativeTextField
                list="bazi-timezone-list"
                placeholder="例如 Asia/Shanghai"
                value={zoneId}
                onChange={(event) => setZoneId(event.target.value)}
                spellCheck={false}
                required
              />
              <small className="bazi-zone-description">{currentZoneDescription}</small>
              <datalist id="bazi-timezone-list">
                {zoneNames.map((name) => <option key={name} value={name} label={TIME_ZONE_CITIES[name]} />)}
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
              <small className="bazi-range-helper">结束时间早于开始时间时，按跨越午夜处理。</small>
            </div>
          ) : null}

          <details className="bazi-advanced">
            <summary><ChevronDown size={15} /><span>专业规则</span><small>{RULE_OPTIONS.find((option) => option.value === ruleId)?.label}</small></summary>
            <div className="bazi-advanced-content">
              <span className="bazi-field-label">换日口径</span>
              <NativeSegmentedControl label="换日规则" options={RULE_OPTIONS} value={ruleId} onChange={setRuleId} />
              <small className="bazi-helper">
                {RULE_OPTIONS.find((option) => option.value === ruleId)?.description}；固定采用立春换年、十二节换月，边界归属下一时段。
              </small>
            </div>
          </details>

          <details className="bazi-evidence">
            <summary><ChevronDown size={15} /><span>记录来源与备注</span><small>可选</small></summary>
            <div className="bazi-form-grid">
              <label className="bazi-field">
                <span>时间来源</span>
                <NativeTextField value={source} onChange={(event) => setSource(event.target.value)} placeholder="出生证、家人回忆等" />
              </label>
              <label className="bazi-field">
                <span>备注</span>
                <NativeTextField value={note} onChange={(event) => setNote(event.target.value)} placeholder="接近凌晨、记录可能有误差等" />
              </label>
            </div>
          </details>

          {isResultStale ? (
            <div className="bazi-form-dirty" role="status">
              <RefreshCw size={15} />
              <span><strong>出生信息已修改</strong><small>下方仍是上一次结果，重新计算后才可复制或导出。</small></span>
            </div>
          ) : null}

          <div className="bazi-submit-row">
            <p><ShieldCheck size={16} /> 输入只在本机计算，不自动写入历史记录。</p>
            <NativeButton variant="primary" leadingIcon={result ? <RefreshCw size={16} /> : <Play size={16} />} disabled={calculating} type="submit">
              {submitLabel}
            </NativeButton>
          </div>
          {error ? <p className="bazi-message bazi-message-error" role="alert">{error}</p> : null}
          {notice ? <p className="bazi-message" role="status"><Check size={15} /> {notice}</p> : null}
        </form>

        {result ? (
          <section className={isResultStale ? 'bazi-results is-stale' : 'bazi-results'} aria-busy={calculating} aria-labelledby="bazi-result-title">
            <div className="bazi-section-heading bazi-result-heading">
              <h2 id="bazi-result-title">{resultTitle}</h2>
              <small>{result.candidates.length === 1 ? '当前输入对应同一组四柱' : '选择一个时段查看完整四柱，变化位置已经标出'}</small>
            </div>
            {isResultStale ? (
              <div className="bazi-stale-banner">
                <RefreshCw size={16} />
                <span><strong>正在显示上一次计算结果</strong><small>当前出生信息尚未应用。</small></span>
                <NativeButton variant="secondary" onClick={() => void calculate()}>立即更新</NativeButton>
              </div>
            ) : null}
            {result.warnings.length ? (
              <div className="bazi-warning-list">
                {result.warnings.map((warning) => <p key={warning}>{warning}</p>)}
              </div>
            ) : null}

            {result.candidates.length > 1 ? (
              <CandidateTimeline candidates={result.candidates} selectedIndex={selectedCandidateIndex} onSelect={setSelectedCandidateIndex} />
            ) : null}

            {selectedCandidate ? (
              <CandidateDetail
                candidate={selectedCandidate}
                index={selectedCandidateIndex}
                variable={varyingPillars}
                zoneDescription={resultZoneDescription}
              />
            ) : null}

            {resultExplanation ? (
              <details className="bazi-explanation">
                <summary><ChevronDown size={15} /><span>{result.candidates.length > 1 ? `为什么有 ${result.candidates.length} 组候选？` : '这组结果如何得出？'}</span></summary>
                <div className="bazi-explanation-grid">
                  <div><span>时间处理</span><p>{resultExplanation.timeHandling}</p></div>
                  <div><span>候选原因</span><p>{resultExplanation.candidateReason}</p></div>
                  <div><span>规则与可信度</span><p>{resultExplanation.ruleHandling} {resultExplanation.confidence}</p></div>
                </div>
              </details>
            ) : null}

            <details className="bazi-trace">
              <summary><ChevronDown size={15} /><span>计算档案与边界依据</span><small>专业信息</small></summary>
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
                    <small>{boundary.types.map((type) => TRACE_TYPE_LABELS[type]).join(' · ')}</small>
                  </li>
                ))}
              </ol>
            </details>
          </section>
        ) : (
          <section className="bazi-empty-state" aria-labelledby="bazi-empty-title">
            <span className="bazi-empty-glyph" aria-hidden="true">甲</span>
            <h2 id="bazi-empty-title">先确认已知信息</h2>
            <p>不知道具体时辰也可以开始。系统会按真实边界完整保留所有可能命盘。</p>
            <div className="bazi-empty-steps" aria-label="排盘步骤">
              <span><b>1</b>填写日期与出生地</span>
              <span><b>2</b>选择时间知道程度</span>
              <span><b>3</b>查看候选时间轴</span>
            </div>
          </section>
        )}
      </div>
    </section>
  )
}
