import type { LastSave, MaterialItem } from './appSupport'

export type MaterialTextSaveResult = {
  status: 'saved' | 'queued' | 'empty' | 'failed'
  savedCount: number
  skippedCount: number
  message: string
}

export type MaterialInsertResult = {
  insertedIds?: number[] | null
  insertedValues?: string[] | null
  data?: {
    items?: MaterialItem[]
  }
}

function positiveIds(values: number[] | null | undefined) {
  return (values ?? []).filter((id) => Number.isInteger(id) && id > 0)
}

/** 撤回必须以服务端回包的新增 ID 为准，不能拿当前筛选/分页页去反推。 */
export function resolveInsertedMaterialSave(
  groupId: number,
  valuesToSave: string[],
  result: MaterialInsertResult,
): LastSave | null {
  const insertedIds = positiveIds(result.insertedIds)
  if (!insertedIds.length) return null
  const items = result.data?.items ?? []
  const byId = new Map(items.map((item) => [item.id, item]))
  const insertedValues = Array.isArray(result.insertedValues) ? result.insertedValues : []
  return {
    groupId,
    itemIds: insertedIds,
    values: insertedIds.map((id, index) => {
      const fromItem = byId.get(id)?.value
      if (fromItem) return fromItem
      return insertedValues[index] ?? valuesToSave[index] ?? ''
    }),
  }
}

export function uniqueLinesForSave(lines: string[], existingValues: ReadonlySet<string> | null, autoDeduplicate = true) {
  // 关闭去重时连同输入中的重复行一起保留，不能只把开关传给服务端。
  if (!autoDeduplicate) return { duplicateValues: [] as string[], valuesToSave: lines.slice() }
  const seenInInput = new Set<string>()
  const duplicateValues: string[] = []
  const duplicateValueSet = new Set<string>()
  const valuesToSave: string[] = []
  for (const line of lines) {
    const isDuplicate = Boolean(existingValues?.has(line) || seenInInput.has(line))
    if (isDuplicate) {
      if (!duplicateValueSet.has(line)) {
        duplicateValueSet.add(line)
        duplicateValues.push(line)
      }
      continue
    }
    seenInInput.add(line)
    valuesToSave.push(line)
  }
  return { duplicateValues, valuesToSave }
}
