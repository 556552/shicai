import type { OfflineEditQueueEntry, OfflineEditTarget } from './offlineEditQueue'

export type SyncConflictSnapshot = Record<string, unknown>
export type SyncConflictChoice = 'ancestor' | 'local' | 'server'

export type SyncConflictServerSnapshot = {
  entityKey: string
  target: OfflineEditTarget
  snapshot: SyncConflictSnapshot | null
}

export type SyncConflictField = {
  key: string
  label: string
  ancestor: unknown
  local: unknown
  server: unknown
  localChanged: boolean
  serverChanged: boolean
  conflicting: boolean
}

const COMMAND_FIELDS = {
  update_item: [
    ['value', '内容'],
    ['enabled', '启用状态'],
    ['weight', '权重'],
  ],
  update_item_meta: [
    ['note', '备注'],
    ['favorite', '收藏状态'],
    ['pinned', '置顶状态'],
  ],
  update_quote: [
    ['value', '内容'],
    ['enabled', '启用状态'],
    ['weight', '权重'],
    ['pinned', '置顶状态'],
  ],
  toggle_history_favorite: [
    ['favorite', '收藏状态'],
  ],
} as const

export function syncConflictEntityId(entry: Pick<OfflineEditQueueEntry, 'payload'>) {
  const id = Math.trunc(Number(entry.payload.id))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function syncConflictLocalSnapshot(
  entry: Pick<OfflineEditQueueEntry, 'ancestor' | 'command' | 'payload'>,
): SyncConflictSnapshot {
  const ancestor = recordValue(entry.ancestor)
  const fields = COMMAND_FIELDS[entry.command as keyof typeof COMMAND_FIELDS] ?? []
  return fields.reduce<SyncConflictSnapshot>((snapshot, [key]) => {
    if (Object.hasOwn(entry.payload, key)) snapshot[key] = entry.payload[key]
    return snapshot
  }, { ...ancestor })
}

export function syncConflictFields(
  entry: Pick<OfflineEditQueueEntry, 'ancestor' | 'command' | 'payload'>,
  serverSnapshot: SyncConflictSnapshot | null,
): SyncConflictField[] {
  const ancestor = recordValue(entry.ancestor)
  const local = syncConflictLocalSnapshot(entry)
  const server = recordValue(serverSnapshot)
  const fields = COMMAND_FIELDS[entry.command as keyof typeof COMMAND_FIELDS] ?? []
  return fields
    .filter(([key]) => Object.hasOwn(entry.payload, key))
    .map(([key, label]) => {
      const ancestorValue = ancestor[key]
      const localValue = local[key]
      const serverValue = server[key]
      const localChanged = !sameValue(localValue, ancestorValue)
      const serverChanged = !sameValue(serverValue, ancestorValue)
      return {
        key,
        label,
        ancestor: ancestorValue,
        local: localValue,
        server: serverValue,
        localChanged,
        serverChanged,
        conflicting: localChanged && serverChanged && !sameValue(localValue, serverValue),
      }
    })
}

export function defaultSyncConflictChoices(fields: SyncConflictField[]) {
  return Object.fromEntries(fields.map((field) => [
    field.key,
    field.localChanged && !field.serverChanged ? 'local' : field.serverChanged ? 'server' : 'local',
  ])) as Record<string, SyncConflictChoice>
}

export function mergedSyncConflictPayload(
  entry: Pick<OfflineEditQueueEntry, 'payload'>,
  fields: SyncConflictField[],
  choices: Record<string, SyncConflictChoice>,
) {
  const payload = { ...entry.payload }
  for (const field of fields) {
    payload[field.key] = field[choices[field.key] ?? 'local']
  }
  return payload
}

export function syncConflictAssetSummary(
  entry: Pick<OfflineEditQueueEntry, 'ancestor' | 'target'>,
  serverSnapshot: SyncConflictSnapshot | null,
) {
  if (entry.target !== 'material') return null
  const ancestor = recordValue(entry.ancestor)
  const ancestorAssets = Array.isArray(ancestor.assets) ? ancestor.assets : []
  const server = recordValue(serverSnapshot)
  const serverAssets = Array.isArray(server.assets) ? server.assets : []
  const ancestorCount = Math.max(ancestorAssets.length, Math.trunc(Number(ancestor.assetCount) || 0))
  const serverCount = Math.max(serverAssets.length, Math.trunc(Number(server.assetCount) || 0))
  if (!ancestorCount && !serverCount) return null
  return {
    ancestorCount,
    localCount: ancestorCount,
    serverCount,
    changed: ancestorCount !== serverCount || (
      ancestorAssets.length > 0
      && serverAssets.length > 0
      && !sameValue(assetSignatures(ancestorAssets), assetSignatures(serverAssets))
    ),
    serverFiles: serverAssets
      .map((asset) => recordValue(asset).fileName)
      .filter((fileName): fileName is string => typeof fileName === 'string' && Boolean(fileName))
      .slice(0, 6),
  }
}

export function syncConflictValueText(value: unknown): string {
  if (value === undefined) return '未记录'
  if (value === null || value === '') return '空'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return value.length ? value.map(syncConflictValueText).join('、') : '空'
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return '复杂内容'
    }
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value)
  if (typeof value === 'symbol') return value.description ?? 'Symbol'
  if (typeof value === 'function') return value.name || 'Function'
  return '未知'
}

function recordValue(value: unknown): SyncConflictSnapshot {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as SyncConflictSnapshot
    : {}
}

function sameValue(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true
  try {
    return JSON.stringify(left) === JSON.stringify(right)
  } catch {
    return false
  }
}

function assetSignatures(assets: unknown[]) {
  return assets.map((asset) => {
    const source = recordValue(asset)
    return [source.contentHash ?? '', source.fileName ?? '', Number(source.fileSize) || 0]
  })
}
