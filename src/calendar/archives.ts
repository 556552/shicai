import { intlTimeZoneExists } from './timezoneFacts'
import type { CalendarEngineResult, CivilTime } from './types'

export const BAZI_ARCHIVE_STORAGE_KEY = 'random-token-studio-bazi-archives-v2'
export const BAZI_ARCHIVE_LIMIT = 50

type StorageReader = Pick<Storage, 'getItem' | 'setItem'>

export type BaziArchive = {
  schemaVersion: 'bazi-archive-v2'
  id: string
  name: string
  result: CalendarEngineResult
  savedAt: string
}

function browserStorage(): StorageReader | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function validTime(time: CivilTime) {
  return Number.isInteger(time?.hour) && Number.isInteger(time?.minute) && Number.isInteger(time?.second)
}

function strings(...values: unknown[]) {
  return values.every((value) => typeof value === 'string')
}

function isArchive(value: unknown): value is BaziArchive {
  if (!value || typeof value !== 'object') return false
  const archive = value as Partial<BaziArchive>
  const result = archive.result as Partial<CalendarEngineResult> | undefined
  const input = result?.input
  const time = input?.time
  const trace = result?.trace
  const solar = result?.trueSolarTime
  return archive.schemaVersion === 'bazi-archive-v2' &&
    typeof archive.id === 'string' &&
    typeof archive.name === 'string' &&
    typeof archive.savedAt === 'string' &&
    typeof result?.fingerprint === 'string' && typeof result.createdAt === 'string' &&
    typeof input?.zoneId === 'string' && intlTimeZoneExists(input.zoneId) &&
    Number.isInteger(input.date?.year) && Number.isInteger(input.date?.month) && Number.isInteger(input.date?.day) &&
    (time?.kind === 'unknown' || (time?.kind === 'observed' && validTime(time.time) && typeof time.resolution === 'string') ||
      (time?.kind === 'range' && validTime(time.start) && validTime(time.end))) &&
    (!input.birthplace || (typeof input.birthplace.name === 'string' && Number.isFinite(input.birthplace.longitude))) &&
    (input.dateSource?.calendar !== 'lunar' || (Number.isInteger(input.dateSource.year) && Number.isInteger(input.dateSource.month) &&
      Number.isInteger(input.dateSource.day) && typeof input.dateSource.leapMonth === 'boolean')) &&
    strings(input.evidence?.source ?? '', input.evidence?.note ?? '') &&
    strings(result.rule?.id, result.rule?.label, result.rule?.dayBoundary, result.rule?.timeBasis) &&
    strings(result.certainty?.calculation, result.certainty?.inputTime, result.certainty?.historicalTimezone, result.certainty?.confidence) &&
    strings(result.snapshot?.engine, result.snapshot?.astronomy, result.snapshot?.timezone, result.snapshot?.rules) &&
    Array.isArray(result.warnings) && result.warnings.every((warning) => typeof warning === 'string') &&
    Array.isArray(trace?.normalizedRanges) && trace.normalizedRanges.every((range) => strings(range?.start, range?.end)) &&
    Array.isArray(trace.segments) && trace.segments.every((segment) => strings(segment?.start, segment?.end, segment?.localStart, segment?.localEnd, segment?.pillars)) &&
    Array.isArray(trace.boundaries) && trace.boundaries.every((boundary) =>
      strings(boundary?.instant, boundary?.label) && Number.isFinite(Date.parse(boundary.instant)) &&
      Array.isArray(boundary.types) && boundary.types.every((type) => typeof type === 'string')) &&
    (!solar || (Number.isFinite(solar.longitude) && Array.isArray(solar.ranges) && solar.ranges.every((range) =>
      strings(range?.legalStart, range?.legalEnd, range?.solarStart, range?.solarEnd) &&
      Number.isFinite(range.correctionMinutesAtStart) && Number.isFinite(range.correctionMinutesAtEnd)))) &&
    Array.isArray(result.candidates) &&
    result.candidates.length > 0 &&
    result.candidates.every((candidate) => typeof candidate?.id === 'string' &&
      Array.isArray(candidate.intervals) && candidate.intervals.length > 0 &&
      candidate.intervals.every((range) => strings(range?.start, range?.end, range?.localStart, range?.localEnd)) &&
      (['year', 'month', 'day', 'hour'] as const).every((key) => {
        const pillar = candidate.pillars?.[key]
        return strings(pillar?.stem, pillar?.branch, pillar?.text) && Number.isInteger(pillar.cycleIndex)
      }))
}

export function readBaziArchives(storage: StorageReader | null = browserStorage()) {
  if (!storage) return []
  try {
    const value: unknown = JSON.parse(storage.getItem(BAZI_ARCHIVE_STORAGE_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter(isArchive).slice(0, BAZI_ARCHIVE_LIMIT) : []
  } catch {
    return []
  }
}

function writeArchives(storage: StorageReader, archives: BaziArchive[]) {
  try {
    storage.setItem(BAZI_ARCHIVE_STORAGE_KEY, JSON.stringify(archives))
    return archives
  } catch (error) {
    const full = error instanceof DOMException && error.name === 'QuotaExceededError'
    throw new Error(full ? '本机存储空间不足，请清理空间后重试。' : '本机档案写入失败，请检查浏览器存储权限。', { cause: error })
  }
}

function archiveId() {
  return globalThis.crypto?.randomUUID?.() ?? `bazi-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function saveBaziArchive(
  name: string,
  result: CalendarEngineResult,
  storage: StorageReader | null = browserStorage(),
) {
  const normalizedName = name.trim()
  if (!normalizedName) throw new Error('请先填写档案名称。')
  const archive: BaziArchive = {
    schemaVersion: 'bazi-archive-v2',
    id: archiveId(),
    name: normalizedName.slice(0, 80),
    result,
    savedAt: new Date().toISOString(),
  }
  if (!storage) throw new Error('当前环境无法保存本机档案。')
  const archives = [archive, ...readBaziArchives(storage)].slice(0, BAZI_ARCHIVE_LIMIT)
  return writeArchives(storage, archives)
}

export function deleteBaziArchive(id: string, storage: StorageReader | null = browserStorage()) {
  if (!storage) throw new Error('当前环境无法修改本机档案。')
  const archives = readBaziArchives(storage).filter((archive) => archive.id !== id)
  return writeArchives(storage, archives)
}
