import {
  allowedValue,
  objectArray,
  plainObject,
  positiveInteger,
  requiredString,
} from './commandSchemaUtils.mjs'

const SYNC_CONFLICT_TARGETS = new Set(['material', 'quote', 'history'])

function validateSyncConflictSnapshots(payload) {
  const source = plainObject(payload)
  return {
    entries: objectArray(source.entries, '冲突对象', 200).map((entry) => ({
      entityKey: requiredString(entry.entityKey, '冲突对象标识', 160),
      target: allowedValue(entry.target, SYNC_CONFLICT_TARGETS, '冲突对象类型'),
      id: positiveInteger(entry.id, '冲突对象 ID'),
    })),
  }
}

export const SYNC_CONFLICT_COMMAND_PAYLOAD_SCHEMAS = {
  load_sync_conflict_snapshots: validateSyncConflictSnapshots,
}
