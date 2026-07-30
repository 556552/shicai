import type { CalendarEngineResult } from './types'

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

function isArchive(value: unknown): value is BaziArchive {
  if (!value || typeof value !== 'object') return false
  const archive = value as Partial<BaziArchive>
  const result = archive.result as Partial<CalendarEngineResult> | undefined
  return archive.schemaVersion === 'bazi-archive-v2' &&
    typeof archive.id === 'string' &&
    typeof archive.name === 'string' &&
    typeof archive.savedAt === 'string' &&
    typeof result?.fingerprint === 'string' &&
    Boolean(result.input?.date && typeof result.input.zoneId === 'string') &&
    Array.isArray(result.candidates) &&
    result.candidates.length > 0 &&
    result.candidates.every((candidate) => Boolean(candidate?.pillars?.year && candidate.pillars.hour))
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
  storage.setItem(BAZI_ARCHIVE_STORAGE_KEY, JSON.stringify(archives))
  return archives
}

export function deleteBaziArchive(id: string, storage: StorageReader | null = browserStorage()) {
  if (!storage) throw new Error('当前环境无法修改本机档案。')
  const archives = readBaziArchives(storage).filter((archive) => archive.id !== id)
  storage.setItem(BAZI_ARCHIVE_STORAGE_KEY, JSON.stringify(archives))
  return archives
}
