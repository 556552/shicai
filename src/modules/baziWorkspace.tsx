import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, CircleAlert, Clock3, Copy, FileJson, FileText, Play, RefreshCw, ShieldCheck } from 'lucide-react'
import { downloadTextFileFromBrowser } from '../backend'
import '../styles/apple-bazi.css'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import calendarRuleNote from '../assets/states/calendar-rule-note.svg'
import { DialogPortal } from '../ui/DialogPortal'
import { NativeDialog } from '../ui/NativeDialog'
import {
  deleteBaziArchive,
  readBaziArchives,
  saveBaziArchive,
  type BaziArchive,
} from '../calendar/archives'
import {
  birthplaceLabel,
  searchBirthplaces,
  type BirthplaceRecord,
} from '../calendar/birthplaces'
import { parseCivilDate, parseCivilTime } from '../calendar/civil'
import { lunarToCivilDate } from '../calendar/lunar'
import { describeBaziResult } from '../calendar/presentation'
import { findBaziRuleProfile } from '../calendar/rules'
import {
  CALENDAR_SUPPORTED_RANGE,
  type BaziCandidate,
  type BaziTimeBasis,
  type CalendarEngineResult,
  type CalendarInput,
  type DayBoundaryStrategy,
  type FourPillars,
} from '../calendar/types'
import { writeCodeBlockClipboardText } from '../codeBlockUtils'
import { NativeButton } from '../ui/NativeButton'
import { NativeSegmentedControl } from '../ui/NativeSegmentedControl'
import { NativeSelectField } from '../ui/NativeSelectField'
import { NativeCheckbox } from '../ui/NativeCheckbox'
import { NativeTextField } from '../ui/NativeTextField'
import { BaziArchivePanel } from './baziArchivePanel'
import { WorkspacePageOverview } from './workspaceIdentity'

type TimeMode = 'unknown' | 'observed' | 'range'
type Resolution = 'hour' | 'minute' | 'second'
type DateSystem = 'gregorian' | 'lunar'
type PillarKey = keyof FourPillars

const TIME_MODE_OPTIONS = [
  { value: 'unknown', label: '时辰未知' },
  { value: 'observed', label: '时间已知' },
  { value: 'range', label: '大致范围' },
] satisfies Array<{ value: TimeMode; label: string }>

const DATE_SYSTEM_OPTIONS = [
  { value: 'gregorian', label: '公历' },
  { value: 'lunar', label: '农历' },
] satisfies Array<{ value: DateSystem; label: string }>

const DAY_BOUNDARY_OPTIONS = [
  { value: 'zi_start_next_day', label: '子初换日', description: '23:00 起计入下一日' },
  { value: 'civil_midnight', label: '午夜换日', description: '00:00 起计入下一日' },
] satisfies Array<{ value: DayBoundaryStrategy; label: string; description: string }>

const TIME_BASIS_OPTIONS = [
  { value: 'civil_time', label: '法定时间' },
  { value: 'true_solar_time', label: '真太阳时' },
] satisfies Array<{ value: BaziTimeBasis; label: string }>

const RESOLUTION_OPTIONS = [
  { value: 'minute', label: '精确到分钟' },
  { value: 'hour', label: '精确到小时' },
  { value: 'second', label: '精确到秒' },
] satisfies Array<{ value: Resolution; label: string }>

const LUNAR_MONTH_OPTIONS = [
  '正月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '冬月', '腊月',
].map((label, index) => ({ value: String(index + 1), label }))

const LUNAR_DAY_OPTIONS = Array.from({ length: 30 }, (_, index) => ({
  value: String(index + 1),
  label: `${index + 1} 日`,
}))

const FALLBACK_TIME_ZONES = [
  'Asia/Shanghai', 'Asia/Urumqi', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Tokyo',
  'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'UTC',
]

const TIME_ZONE_CITIES: Record<string, string> = {
  'Asia/Shanghai': '中国大陆',
  'Asia/Urumqi': '乌鲁木齐',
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

function formatBoundaryInstant(isoUtc: string, zoneId: string) {
  const date = new Date(isoUtc)
  if (Number.isNaN(date.getTime())) return isoUtc
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: zoneId,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(date)
  } catch {
    return isoUtc
  }
}

function timeZoneDescription(zoneId: string, date: string, placeName?: string) {
  const city = placeName || TIME_ZONE_CITIES[zoneId] || zoneId.split('/').at(-1)?.replaceAll('_', ' ') || zoneId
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

function formatInputDate(date: CalendarInput['date']) {
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
}

function variablePillars(result: CalendarEngineResult) {
  const keys: PillarKey[] = ['year', 'month', 'day', 'hour']
  return new Set(keys.filter((key) => new Set(result.candidates.map((candidate) => candidate.pillars[key].text)).size > 1))
}

function normalizeObservedTime(value: string, targetResolution: Resolution) {
  return targetResolution !== 'second' ? value.replace(/^(\d{2}:\d{2}):\d{2}$/, '$1') : value
}

function BirthplaceSearch({
  matches,
  onQueryChange,
  onSelect,
  query,
  selectedPlace,
}: {
  matches: BirthplaceRecord[]
  onQueryChange: (value: string) => void
  onSelect: (place: BirthplaceRecord) => void
  query: string
  selectedPlace: BirthplaceRecord | null
}) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()
  const showMatches = open && Boolean(query.trim() && (!selectedPlace || query !== birthplaceLabel(selectedPlace)))

  useEffect(() => {
    if (!showMatches) return
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [showMatches])

  return (
    <div
      className="bazi-place-search"
      ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !showMatches) return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        inputRef.current?.focus({ preventScroll: true })
      }}
    >
      <label className="bazi-field">
        <span>城市搜索</span>
        <NativeTextField
          ref={inputRef}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showMatches}
          aria-controls={showMatches ? listboxId : undefined}
          placeholder="搜索城市，例如：成都 / chengdu"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setOpen(true); onQueryChange(event.target.value) }}
        />
      </label>
      {showMatches ? (
        <div id={listboxId} className="bazi-place-results" role="listbox" aria-label="出生地点搜索结果">
          {matches.length ? matches.map((place) => (
            <NativeButton key={place.id} role="option" type="button" onClick={() => { setOpen(false); onSelect(place) }}>
              <strong>{place.name}</strong>
              <span>{place.adminArea} · {place.country}</span>
              <small>{TIME_ZONE_CITIES[place.zoneId] ?? place.zoneId} · {place.longitude.toFixed(4)}°</small>
            </NativeButton>
          )) : <p>默认离线目录中没有匹配地点，可在下方直接填写经纬度与时区。</p>}
        </div>
      ) : null}
    </div>
  )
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
        <div title={zoneDescription}><small>适用出生时间</small><span className="visually-hidden">{zoneDescription}</span></div>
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
  const [dateSystem, setDateSystem] = useState<DateSystem>('gregorian')
  const [date, setDate] = useState('')
  const [lunarYear, setLunarYear] = useState('')
  const [lunarMonth, setLunarMonth] = useState('1')
  const [lunarDay, setLunarDay] = useState('1')
  const [lunarLeapMonth, setLunarLeapMonth] = useState(false)
  const [timeMode, setTimeMode] = useState<TimeMode>('unknown')
  const [observedTime, setObservedTime] = useState('12:00')
  const [rangeStart, setRangeStart] = useState('09:00')
  const [rangeEnd, setRangeEnd] = useState('11:00')
  const [resolution, setResolution] = useState<Resolution>('minute')
  const [placeQuery, setPlaceQuery] = useState('')
  const [selectedPlace, setSelectedPlace] = useState<BirthplaceRecord | null>(null)
  const [longitude, setLongitude] = useState('')
  const [latitude, setLatitude] = useState('')
  const [zoneId, setZoneId] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
    } catch {
      return 'Asia/Shanghai'
    }
  })
  const [dayBoundary, setDayBoundary] = useState<DayBoundaryStrategy>('zi_start_next_day')
  const [timeBasis, setTimeBasis] = useState<BaziTimeBasis>('civil_time')
  const [source, setSource] = useState('')
  const [note, setNote] = useState('')
  const [result, setResult] = useState<CalendarEngineResult | null>(null)
  const [calculatedSignature, setCalculatedSignature] = useState('')
  const [selectedCandidateIndex, setSelectedCandidateIndex] = useState(0)
  const [error, setError] = useState('')
  const calculationSequence = useRef(0)
  const inputFormRef = useRef<HTMLFormElement>(null)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const updateNotice = (message: string, isError = false) => {
    setNotice(message)
    setNoticeError(isError)
  }
  const [calculating, setCalculating] = useState(false)
  const [archiveName, setArchiveName] = useState('')
  const [archives, setArchives] = useState<BaziArchive[]>(() => readBaziArchives())
  const [pendingArchiveDelete, setPendingArchiveDelete] = useState<BaziArchive | null>(null)
  const [archiveDeleteError, setArchiveDeleteError] = useState('')
  const [comparisonIds, setComparisonIds] = useState<string[]>([])
  const zoneNames = useMemo(() => browserTimeZones(), [])
  const placeMatches = useMemo(() => searchBirthplaces(placeQuery), [placeQuery])
  const lunarPreview = useMemo(() => {
    if (dateSystem !== 'lunar' || !lunarYear) return ''
    try {
      return formatInputDate(lunarToCivilDate({
        year: Number(lunarYear),
        month: Number(lunarMonth),
        day: Number(lunarDay),
        leapMonth: lunarLeapMonth,
      }))
    } catch {
      return ''
    }
  }, [dateSystem, lunarDay, lunarLeapMonth, lunarMonth, lunarYear])
  const formSignature = useMemo(() => formStateSignature({
    dateSystem, date, lunarYear, lunarMonth, lunarDay, lunarLeapMonth: String(lunarLeapMonth),
    timeMode, observedTime, rangeStart, rangeEnd, resolution, placeQuery, longitude, latitude,
    zoneId, dayBoundary, timeBasis, source, note,
  }), [
    date, dateSystem, dayBoundary, latitude, longitude, lunarDay, lunarLeapMonth, lunarMonth,
    lunarYear, note, observedTime, placeQuery, rangeEnd, rangeStart, resolution, source,
    timeBasis, timeMode, zoneId,
  ])
  const resultExplanation = useMemo(() => result ? describeBaziResult(result) : null, [result])
  const currentZoneDescription = useMemo(
    () => timeZoneDescription(zoneId.trim(), dateSystem === 'lunar' ? lunarPreview : date, selectedPlace?.name),
    [date, dateSystem, lunarPreview, selectedPlace?.name, zoneId],
  )
  const resultZoneDescription = useMemo(() => result ? timeZoneDescription(
    result.input.zoneId,
    `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`,
    result.input.birthplace?.name,
  ) : '', [result])
  const isResultStale = Boolean(result && calculatedSignature !== formSignature)
  const selectedCandidate = result?.candidates[selectedCandidateIndex] ?? result?.candidates[0]
  const varyingPillars = useMemo(() => result ? variablePillars(result) : new Set<PillarKey>(), [result])
  const timeBranchCount = result?.candidates.reduce((count, candidate) => count + candidate.intervals.length, 0) ?? 0

  function buildInput(): CalendarInput {
    const lunarInput = {
      year: Number(lunarYear),
      month: Number(lunarMonth),
      day: Number(lunarDay),
      leapMonth: lunarLeapMonth,
    }
    const civilDate = dateSystem === 'lunar' ? lunarToCivilDate(lunarInput) : parseCivilDate(date)
    const time = timeMode === 'unknown'
      ? { kind: 'unknown' } as const
      : timeMode === 'observed'
        ? { kind: 'observed', time: parseCivilTime(observedTime), resolution } as const
        : { kind: 'range', start: parseCivilTime(rangeStart), end: parseCivilTime(rangeEnd) } as const
    const parsedLongitude = longitude.trim() ? Number(longitude) : Number.NaN
    const parsedLatitude = latitude.trim() ? Number(latitude) : undefined
    const birthplace = Number.isFinite(parsedLongitude) ? {
      id: selectedPlace?.id,
      name: selectedPlace?.name ?? (placeQuery.trim() || '自定义地点'),
      country: selectedPlace?.country,
      adminArea: selectedPlace?.adminArea,
      latitude: Number.isFinite(parsedLatitude) ? parsedLatitude : undefined,
      longitude: parsedLongitude,
    } : undefined
    return {
      date: civilDate,
      time,
      zoneId: zoneId.trim(),
      dateSource: dateSystem === 'lunar' ? { calendar: 'lunar', ...lunarInput } : { calendar: 'gregorian' },
      birthplace,
      evidence: source.trim() || note.trim() ? { source: source.trim() || undefined, note: note.trim() || undefined } : undefined,
    }
  }

  async function calculate() {
    const request = ++calculationSequence.current
    const requestSignature = formSignature
    setCalculating(true)
    setError('')
    updateNotice('')
    try {
      const input = buildInput()
      const { calculateBazi } = await loadCalendarEngine()
      if (request !== calculationSequence.current) return
      const nextResult = await calculateBazi(
        input,
        findBaziRuleProfile(dayBoundary, timeBasis),
      )
      if (request !== calculationSequence.current) return
      setResult(nextResult)
      setCalculatedSignature(requestSignature)
      setSelectedCandidateIndex(0)
      setArchiveName((current) => current || `${input.birthplace?.name ?? '命盘'} ${formatInputDate(input.date)}`)
    } catch (nextError) {
      if (request !== calculationSequence.current) return
      setError(nextError instanceof Error ? nextError.message : '排盘失败，请检查输入。')
    } finally {
      if (request === calculationSequence.current) setCalculating(false)
    }
  }

  function updatePlaceQuery(value: string) {
    setPlaceQuery(value)
    if (!selectedPlace || value !== birthplaceLabel(selectedPlace)) setSelectedPlace(null)
  }

  function selectBirthplace(place: BirthplaceRecord) {
    setSelectedPlace(place)
    setPlaceQuery(birthplaceLabel(place))
    setLongitude(String(place.longitude))
    setLatitude(String(place.latitude))
    setZoneId(place.zoneId)
  }

  function saveCurrentArchive() {
    if (!result || isResultStale) return
    try {
      const next = saveBaziArchive(archiveName, result)
      setArchives(next)
      // 保留上限会移除最旧档案，同步释放它占用的比较名额。
      setComparisonIds((current) => current.filter((id) => next.some((archive) => archive.id === id)))
      updateNotice(`档案“${archiveName.trim()}”已保存在本机。`)
    } catch (nextError) {
      updateNotice(nextError instanceof Error ? nextError.message : '档案保存失败。', true)
    }
  }

  function openArchive(archive: BaziArchive) {
    calculationSequence.current += 1
    setCalculating(false)
    const input = archive.result.input
    const lunarSource = input.dateSource?.calendar === 'lunar' ? input.dateSource : null
    const nextDateSystem: DateSystem = lunarSource ? 'lunar' : 'gregorian'
    const nextDate = formatInputDate(input.date)
    const nextLunarYear = lunarSource ? String(lunarSource.year) : ''
    const nextLunarMonth = lunarSource ? String(lunarSource.month) : '1'
    const nextLunarDay = lunarSource ? String(lunarSource.day) : '1'
    const nextLunarLeapMonth = lunarSource?.leapMonth ?? false
    const nextTimeMode = input.time.kind
    const formatTime = (time: { hour: number; minute: number; second: number }) =>
      `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}${time.second ? `:${String(time.second).padStart(2, '0')}` : ''}`
    const nextResolution = input.time.kind === 'observed' ? input.time.resolution : resolution
    const nextObservedTime = input.time.kind === 'observed'
      ? normalizeObservedTime(formatTime(input.time.time), nextResolution)
      : observedTime
    const nextRangeStart = input.time.kind === 'range' ? formatTime(input.time.start) : rangeStart
    const nextRangeEnd = input.time.kind === 'range' ? formatTime(input.time.end) : rangeEnd
    const nextPlace = input.birthplace?.id
      ? searchBirthplaces(input.birthplace.name).find((place) => place.id === input.birthplace?.id) ?? null
      : null
    const nextPlaceQuery = nextPlace ? birthplaceLabel(nextPlace) : input.birthplace?.name ?? ''
    const nextLongitude = input.birthplace ? String(input.birthplace.longitude) : ''
    const nextLatitude = input.birthplace?.latitude === undefined ? '' : String(input.birthplace.latitude)
    const nextSource = input.evidence?.source ?? ''
    const nextNote = input.evidence?.note ?? ''
    const signature = formStateSignature({
      dateSystem: nextDateSystem,
      date: nextDate,
      lunarYear: nextLunarYear,
      lunarMonth: nextLunarMonth,
      lunarDay: nextLunarDay,
      lunarLeapMonth: String(nextLunarLeapMonth),
      timeMode: nextTimeMode,
      observedTime: nextObservedTime,
      rangeStart: nextRangeStart,
      rangeEnd: nextRangeEnd,
      resolution: nextResolution,
      placeQuery: nextPlaceQuery,
      longitude: nextLongitude,
      latitude: nextLatitude,
      zoneId: input.zoneId,
      dayBoundary: archive.result.rule.dayBoundary,
      timeBasis: archive.result.rule.timeBasis,
      source: nextSource,
      note: nextNote,
    })
    setDateSystem(nextDateSystem)
    setDate(nextDate)
    setLunarYear(nextLunarYear)
    setLunarMonth(nextLunarMonth)
    setLunarDay(nextLunarDay)
    setLunarLeapMonth(nextLunarLeapMonth)
    setTimeMode(nextTimeMode)
    setObservedTime(nextObservedTime)
    setRangeStart(nextRangeStart)
    setRangeEnd(nextRangeEnd)
    setResolution(nextResolution)
    setPlaceQuery(nextPlaceQuery)
    setSelectedPlace(nextPlace)
    setLongitude(nextLongitude)
    setLatitude(nextLatitude)
    setZoneId(input.zoneId)
    setDayBoundary(archive.result.rule.dayBoundary)
    setTimeBasis(archive.result.rule.timeBasis)
    setSource(nextSource)
    setNote(nextNote)
    setResult(archive.result)
    setCalculatedSignature(signature)
    setSelectedCandidateIndex(0)
    setArchiveName(archive.name)
    setError('')
    updateNotice(`已打开档案“${archive.name}”。`)
  }

  function removeArchive() {
    const archive = pendingArchiveDelete
    if (!archive) return
    try {
      setArchives(deleteBaziArchive(archive.id))
      setComparisonIds((current) => current.filter((value) => value !== archive.id))
      setPendingArchiveDelete(null)
      // 已删除行的入口会卸载，返回仍可操作的档案名称字段。
      window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.bazi-archive-save input')?.focus())
      updateNotice(`档案“${archive.name}”已删除。`)
    } catch (nextError) {
      setArchiveDeleteError(nextError instanceof Error ? nextError.message : '档案删除失败，请重试。')
    }
  }

  function toggleArchiveComparison(id: string) {
    setComparisonIds((current) => current.includes(id)
      ? current.filter((value) => value !== id)
      : current.length < 4 ? [...current, id] : current)
  }

  async function copyResult() {
    if (!result || isResultStale) return
    try {
      const { formatBaziResultText } = await import('../calendar/result')
      await writeCodeBlockClipboardText(formatBaziResultText(result))
      updateNotice('命盘摘要已复制。')
    } catch {
      updateNotice('无法访问剪贴板，请改用导出报告。', true)
    }
  }

  async function exportReport() {
    if (!result || isResultStale) return
    const { formatBaziResultText } = await import('../calendar/result')
    const birthDate = `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`
    downloadTextFileFromBrowser(`bazi-report-${birthDate}-${result.fingerprint.slice(0, 8)}.txt`, formatBaziResultText(result))
    updateNotice('已导出可阅读的命盘报告。')
  }

  function exportArchive() {
    if (!result || isResultStale) return
    const birthDate = `${result.input.date.year}-${String(result.input.date.month).padStart(2, '0')}-${String(result.input.date.day).padStart(2, '0')}`
    downloadTextFileFromBrowser(`bazi-archive-${birthDate}-${result.fingerprint.slice(0, 8)}.json`, JSON.stringify(result, null, 2))
    updateNotice('已导出可复核的计算档案。')
  }

  const summaryItems = result ? [
    { label: '候选四柱', value: `${result.candidates.length} 组`, tone: result.candidates.length === 1 ? 'success' as const : 'info' as const },
    { label: '时间精度', value: inputPrecisionLabel(result) },
    { label: '时间基准', value: result.rule.timeBasis === 'true_solar_time' ? '真太阳时' : '法定时间' },
    { label: '换日规则', value: result.rule.label },
  ] : [
    { label: '输入历法', value: dateSystem === 'lunar' ? '农历' : '公历' },
    { label: '历法范围', value: `${CALENDAR_SUPPORTED_RANGE.minYear}—${CALENDAR_SUPPORTED_RANGE.maxYear}` },
    { label: '时间基准', value: timeBasis === 'true_solar_time' ? '真太阳时' : '出生地法定时间' },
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
        title="生辰候选排盘"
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
          ref={inputFormRef}
          onFocusCapture={() => void loadCalendarEngine().catch(() => undefined)}
          onPointerEnter={() => void loadCalendarEngine().catch(() => undefined)}
          onSubmit={(event) => { event.preventDefault(); void calculate() }}
        >
          <div className="bazi-section-heading">
            <h2>出生信息</h2>
          </div>
          <div className="bazi-field-group">
            <NativeSegmentedControl label="输入历法" options={DATE_SYSTEM_OPTIONS} value={dateSystem} onChange={setDateSystem} />
          </div>
          {dateSystem === 'gregorian' ? (
            <label className="bazi-field native-date-field">
              <span>公历出生日期</span>
              <NativeTextField
                type="date"
                lang="zh-CN"
                min={`${CALENDAR_SUPPORTED_RANGE.minYear}-01-01`}
                max={`${CALENDAR_SUPPORTED_RANGE.maxYear}-12-31`}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                aria-label="公历出生日期"
                required
              />
            </label>
          ) : (
            <div className="bazi-lunar-fields">
              <label className="bazi-field">
                <span>农历年份</span>
                <NativeTextField
                  inputMode="numeric"
                  max={CALENDAR_SUPPORTED_RANGE.maxYear}
                  min={CALENDAR_SUPPORTED_RANGE.minYear - 1}
                  placeholder="例如 1990"
                  type="number"
                  value={lunarYear}
                  onChange={(event) => setLunarYear(event.target.value)}
                  required
                />
              </label>
              <NativeSelectField label="农历月份" options={LUNAR_MONTH_OPTIONS} value={lunarMonth} onChange={setLunarMonth} />
              <NativeSelectField label="农历日期" options={LUNAR_DAY_OPTIONS} value={lunarDay} onChange={setLunarDay} />
              <NativeCheckbox
                checked={lunarLeapMonth}
                label="这是闰月"
                onChange={(event) => setLunarLeapMonth(event.target.checked)}
                rootClassName="bazi-leap-toggle"
              />
              <small className="bazi-range-helper">
                {lunarPreview ? `对应公历 ${lunarPreview}` : lunarYear ? '请检查日期；所选年份可能没有该闰月。' : '请输入农历年份。'}
              </small>
            </div>
          )}

          <div className="bazi-section-heading bazi-place-heading">
            <h2>出生地点</h2>
            <small>选择地点会自动带出时区与经纬度，也支持手动配置</small>
          </div>
          <BirthplaceSearch
            matches={placeMatches}
            onQueryChange={updatePlaceQuery}
            onSelect={selectBirthplace}
            query={placeQuery}
            selectedPlace={selectedPlace}
          />
          <div className="bazi-form-grid bazi-location-fields">
            <label className="bazi-field">
              <span>经度</span>
              <NativeTextField
                max={180}
                min={-180}
                placeholder="例如 104.0668"
                step="any"
                type="number"
                value={longitude}
                onChange={(event) => { setLongitude(event.target.value); setSelectedPlace(null) }}
                required={timeBasis === 'true_solar_time'}
              />
            </label>
            <label className="bazi-field">
              <span>纬度</span>
              <NativeTextField
                max={90}
                min={-90}
                placeholder="例如 30.5728"
                step="any"
                type="number"
                value={latitude}
                onChange={(event) => { setLatitude(event.target.value); setSelectedPlace(null) }}
              />
            </label>
            <label className="bazi-field bazi-zone-field">
              <span>出生地时区</span>
              <NativeTextField
                list="bazi-timezone-list"
                placeholder="例如 中国大陆"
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
              <NativeSelectField label="记录精度" options={RESOLUTION_OPTIONS} value={resolution} onChange={(next) => {
                setResolution(next)
                setObservedTime((current) => normalizeObservedTime(current, next))
              }} />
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
            <summary>
              <ChevronDown size={15} />
              <span>专业规则</span>
              <small className="visually-hidden">{timeBasis === 'true_solar_time' ? '真太阳时' : '法定时间'} · {DAY_BOUNDARY_OPTIONS.find((option) => option.value === dayBoundary)?.label}</small>
            </summary>
            <div className="bazi-advanced-content">
              <span className="bazi-field-label">时间基准</span>
              <NativeSegmentedControl label="时间基准" options={TIME_BASIS_OPTIONS} value={timeBasis} onChange={setTimeBasis} />
              <small className="bazi-helper">
                {timeBasis === 'true_solar_time'
                  ? '使用地点经度与均时差修正时柱和换日；经度为必填项。'
                  : '按出生地当时施行的法定时间计算，兼容 V1 结果。'}
              </small>
              <span className="bazi-field-label">换日口径</span>
              <NativeSegmentedControl label="换日规则" options={DAY_BOUNDARY_OPTIONS} value={dayBoundary} onChange={setDayBoundary} />
              <small className="bazi-helper">
                {DAY_BOUNDARY_OPTIONS.find((option) => option.value === dayBoundary)?.description}；固定采用立春换年、十二节换月，边界归属下一时段。
              </small>
            </div>
          </details>

          <details className="bazi-evidence">
            <summary><ChevronDown size={15} /><span>记录来源与备注</span><small className="visually-hidden">可选</small></summary>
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
          {error ? <><p className="bazi-message bazi-message-error" role="alert">{error}</p><NativeButton variant="primary" onClick={() => { setError(''); inputFormRef.current?.querySelector<HTMLInputElement>('input')?.focus() }}>返回输入</NativeButton></> : null}
          {notice ? (
            <p className={noticeError ? 'bazi-message bazi-message-error' : 'bazi-message'} role={noticeError ? 'alert' : 'status'}>
              {noticeError ? <CircleAlert size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />} {notice}
            </p>
          ) : null}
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
                {result.warnings.map((warning) => <p key={warning}><NativeAssetIcon asset={calendarRuleNote} size={14} />{warning}</p>)}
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

            {result.trueSolarTime ? (
              <div className="bazi-solar-time-card">
                <div>
                  <strong>真太阳时换算</strong>
                  <span>经度 {result.trueSolarTime.longitude.toFixed(4)}° · NOAA 均时差模型</span>
                </div>
                {result.trueSolarTime.ranges.map((range, index) => (
                  <p key={`${range.legalStart}-${index}`}>
                    <span>{range.solarStart} — {range.solarEnd}</span>
                    <small>
                      相对法定时间修正 {range.correctionMinutesAtStart >= 0 ? '+' : ''}
                      {range.correctionMinutesAtStart.toFixed(1)} 分钟
                    </small>
                  </p>
                ))}
              </div>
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
              <summary><ChevronDown size={15} /><span>计算档案与边界依据</span><small className="visually-hidden">专业信息</small></summary>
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
                    <time dateTime={boundary.instant}>{formatBoundaryInstant(boundary.instant, result.input.zoneId)}</time>
                    <span>{boundary.label}</span>
                    <small>{boundary.types.map((type) => TRACE_TYPE_LABELS[type]).join(' · ')}</small>
                  </li>
                ))}
              </ol>
            </details>
          </section>
        ) : (
          <section className="bazi-empty-state" aria-labelledby="bazi-empty-title">
            <span className="bazi-empty-glyph" aria-hidden="true"><DesignStateIcon name="calendar" /></span>
            <h2 id="bazi-empty-title">先确认已知信息</h2>
            <p>不知道具体时辰也可以开始。系统会按真实边界完整保留所有可能命盘。</p>
            <div className="bazi-empty-steps" role="group" aria-label="排盘步骤">
              <span><b>1</b>填写日期与出生地</span>
              <span><b>2</b>选择时间知道程度</span>
              <span><b>3</b>查看候选时间轴</span>
            </div>
          </section>
        )}
      </div>
      <BaziArchivePanel
        archiveName={archiveName}
        archives={archives}
        canSave={Boolean(result && !isResultStale)}
        comparisonIds={comparisonIds}
        onArchiveNameChange={setArchiveName}
        onDelete={(id) => { setArchiveDeleteError(''); setPendingArchiveDelete(archives.find((archive) => archive.id === id) ?? null) }}
        onOpen={openArchive}
        onSave={saveCurrentArchive}
        onToggleComparison={toggleArchiveComparison}
      />
      {pendingArchiveDelete ? <DialogPortal><NativeDialog className="confirm-dialog" label="删除本机档案" title="删除本机档案" description={`确定删除本机档案“${pendingArchiveDelete.name}”吗？此操作不可撤销。`} onClose={() => setPendingArchiveDelete(null)} footer={<>
        <NativeButton data-dialog-autofocus onClick={() => setPendingArchiveDelete(null)}>取消</NativeButton>
        <NativeButton variant="danger" onClick={removeArchive}>删除档案</NativeButton>
      </>}>
        {archiveDeleteError ? <p role="alert">{archiveDeleteError}</p> : null}
      </NativeDialog></DialogPortal> : null}
    </section>
  )
}