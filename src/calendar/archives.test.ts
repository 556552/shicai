import { describe, expect, it } from 'vitest'
import {
  BAZI_ARCHIVE_STORAGE_KEY,
  deleteBaziArchive,
  readBaziArchives,
  saveBaziArchive,
} from './archives'
import { calculateBazi } from './solver'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    values,
  }
}

describe('bazi archives', () => {
  it('saves validated versioned archives and deletes only the selected record', async () => {
    const storage = memoryStorage()
    const result = await calculateBazi({
      date: { year: 2000, month: 1, day: 7 },
      time: { kind: 'observed', time: { hour: 12, minute: 0, second: 0 }, resolution: 'second' },
      zoneId: 'Asia/Shanghai',
    })
    const first = saveBaziArchive('档案 A', result, storage)
    const second = saveBaziArchive('档案 B', result, storage)
    expect(second.map((archive) => archive.name)).toEqual(['档案 B', '档案 A'])
    expect(JSON.parse(storage.values.get(BAZI_ARCHIVE_STORAGE_KEY) ?? '[]')).toHaveLength(2)
    expect(deleteBaziArchive(first[0].id, storage).map((archive) => archive.name)).toEqual(['档案 B'])
    const broken = ['trace', 'warnings', 'snapshot', 'rule', 'certainty'].map((key) => ({
      ...first[0], result: { ...result, [key]: null },
    }))
    storage.setItem(BAZI_ARCHIVE_STORAGE_KEY, JSON.stringify([...broken, second[0]]))
    expect(readBaziArchives(storage)).toEqual([second[0]])
    storage.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
    expect(() => saveBaziArchive('档案 C', result, storage)).toThrow('存储空间不足')
    expect(() => deleteBaziArchive(second[0].id, storage)).toThrow('存储空间不足')
  })

  it('ignores malformed persisted data', () => {
    const storage = memoryStorage()
    storage.setItem(BAZI_ARCHIVE_STORAGE_KEY, JSON.stringify([{ id: 'broken' }]))
    expect(readBaziArchives(storage)).toEqual([])
  })
})
