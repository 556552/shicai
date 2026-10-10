import { validateClipboardState, CLIPBOARD_STATE_MAX_BYTES } from '../../shared/clipboardCommandSchemas.mjs'
import { MAX_JSON_BODY_BYTES } from '../runtime/config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const maxBytes = Math.min(CLIPBOARD_STATE_MAX_BYTES, Math.max(64 * 1024, MAX_JSON_BODY_BYTES - 64 * 1024), readNumberEnv('CLIPBOARD_MAX_BYTES', 12 * 1024 * 1024, { integer: true, min: 64 * 1024, max: CLIPBOARD_STATE_MAX_BYTES }))
export const CLIPBOARD_LIMITS = Object.freeze({
  maxRecords: readNumberEnv('CLIPBOARD_MAX_RECORDS', 100, { integer: true, min: 1, max: 1000 }),
  retentionDays: readNumberEnv('CLIPBOARD_RETENTION_DAYS', 30, { integer: true, min: 1, max: 3650 }),
  maxBytes,
  maxRecordBytes: Math.min(maxBytes, readNumberEnv('CLIPBOARD_MAX_RECORD_BYTES', 10 * 1024 * 1024, { integer: true, min: 64 * 1024, max: CLIPBOARD_STATE_MAX_BYTES })),
})

export function emptyClipboardState(limits = CLIPBOARD_LIMITS) {
  return {
    schemaVersion: 1, records: [], drafts: {},
    session: { selectedIds: [], targetGroupId: null, commonTags: [], activeTab: 'preview', open: false },
    preferences: { captureEnabled: false, recentGroupId: null, lockedGroupId: null, maxRecords: limits.maxRecords, retentionDays: limits.retentionDays, maxBytes: limits.maxBytes },
  }
}

function rowResponse(row, limits, conflict = false) {
  const stored = JSON.parse(row.state_json)
  const state = stored.schemaVersion === 1 ? pruneClipboardHistory(stored, limits) : emptyClipboardState(limits)
  return { revision: Number(row.revision), scope: row.scope_uid, state, conflict, limits }
}

export function pruneClipboardHistory(state, limits = CLIPBOARD_LIMITS, now = Date.now()) {
  const retentionDays = Math.min(state.preferences.retentionDays, limits.retentionDays)
  const cutoff = now - retentionDays * 86400000
  const selected = new Set(state.session.selectedIds)
  // 到期清理仅作用于已处理记录；选中内容及待保存/失败草稿仍保留，避免后台丢编辑成果。
  const protectedRecord = (record) => {
    const draft = state.drafts[record.id]
    const edited = draft && (draft.title !== record.title || draft.text !== record.text || draft.tags?.length || Object.keys(draft.customFields ?? {}).length)
    return record.status === 'pending' || selected.has(record.id)
      || ['saving', 'failed', 'queued'].includes(draft?.saveStatus)
      || draft?.saveStatus === 'draft' && Boolean(edited)
  }
  const records = state.records.filter((record) => protectedRecord(record) || Date.parse(record.capturedAt) >= cutoff)
  const retained = new Set(records.map((record) => record.id))
  const result = {
    ...state, records,
    drafts: Object.fromEntries(Object.entries(state.drafts).filter(([id]) => retained.has(id))),
    preferences: { ...state.preferences, retentionDays, maxRecords: Math.min(state.preferences.maxRecords, limits.maxRecords), maxBytes: Math.min(state.preferences.maxBytes, limits.maxBytes) },
  }
  let bytes = Buffer.byteLength(JSON.stringify(result))
  let count = records.length
  const removable = records.filter((record) => !protectedRecord(record)).sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt))
  const removed = new Set()
  for (const record of removable) {
    if (count <= result.preferences.maxRecords && bytes <= result.preferences.maxBytes) break
    removed.add(record.id)
    count -= 1
    bytes -= Buffer.byteLength(JSON.stringify(record)) + 1
    if (result.drafts[record.id]) bytes -= Buffer.byteLength(JSON.stringify({ [record.id]: result.drafts[record.id] })) - 1
  }
  if (!removed.size) return result
  return { ...result, records: records.filter((record) => !removed.has(record.id)), drafts: Object.fromEntries(Object.entries(result.drafts).filter(([id]) => !removed.has(id))) }
}

export function createClipboardRepository(ctx) {
  const { withConfiguredConn, withConfiguredReadConn } = ctx
  const withRead = withConfiguredReadConn ?? withConfiguredConn
  const limits = ctx.clipboardLimits ?? CLIPBOARD_LIMITS
  return {
    async load_clipboard_state(payload = {}) {
      return withRead(async (conn) => {
        // 铃铛启动只读计数，不加载历史正文和图片，避免首屏传输整份历史。
        const fields = payload.summaryOnly ? 'revision, scope_uid, pending_count, capture_enabled' : 'revision, scope_uid, state_json'
        const [rows] = await conn.execute(`SELECT ${fields} FROM clipboard_states WHERE id = 1`)
        const row = rows[0]
        if (!row) throw new Error('剪贴板工作区尚未初始化，请刷新重试')
        return payload.summaryOnly
          ? { revision: Number(row.revision), scope: row.scope_uid, pendingCount: Number(row.pending_count), captureEnabled: Boolean(row.capture_enabled) }
          : rowResponse(row, limits)
      })
    },
    async save_clipboard_state(payload) {
      const state = pruneClipboardHistory(validateClipboardState(payload.state), limits)
      const budget = Math.min(state.preferences.maxBytes, limits.maxBytes)
      if (state.records.length > Math.min(state.preferences.maxRecords, limits.maxRecords)) throw new Error('剪贴板历史数量已达上限，请先清理历史')
      for (const record of state.records) {
        if (Buffer.byteLength(JSON.stringify(record)) > limits.maxRecordBytes) throw new Error('单条剪贴板内容过大，请缩小内容或图片')
      }
      const json = JSON.stringify(state)
      if (Buffer.byteLength(json) > budget) throw new Error('剪贴板历史容量已达上限，请先清理历史或缩小图片')
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [rows] = await conn.execute('SELECT revision, scope_uid, state_json FROM clipboard_states WHERE id = 1 FOR UPDATE')
          const current = rows[0]
          if (!current) throw new Error('剪贴板工作区尚未初始化，请刷新重试')
          if (payload.expectedScope !== current.scope_uid || Number(payload.expectedRevision) !== Number(current.revision)) {
            await conn.commit()
            return rowResponse(current, limits, true)
          }
          const revision = Number(current.revision) + 1
          const pendingCount = state.records.filter((record) => record.status === 'pending').length
          await conn.execute('UPDATE clipboard_states SET revision = ?, pending_count = ?, capture_enabled = ?, state_json = ? WHERE id = 1', [revision, pendingCount, state.preferences.captureEnabled ? 1 : 0, json])
          await conn.commit()
          return { revision, scope: current.scope_uid, state, conflict: false, limits }
        } catch (error) {
          await conn.rollback().catch(() => undefined)
          throw error
        }
      })
    },
  }
}