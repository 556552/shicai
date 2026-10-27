import { validateClipboardState, CLIPBOARD_STATE_MAX_BYTES, CLIPBOARD_NORMALIZATION_VERSION } from '../../shared/clipboardCommandSchemas.mjs'
import { MAX_JSON_BODY_BYTES } from '../runtime/config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'
import { collectorError } from '../runtime/clipboard-collector.mjs'
import { normalizeSourceArtifact } from '../runtime/source-artifacts.mjs'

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

export function clipboardRowResponse(row, limits, conflict = false) {
  const stored = JSON.parse(row.state_json)
  const state = pruneClipboardHistory(storedClipboardState(stored, limits), limits)
  return { revision: Number(row.revision), scope: row.scope_uid, state, conflict, limits, minWriteProtocolVersion: clipboardMinWriteVersion(state), draftPatchVersion: 1 }
}

export function storedClipboardState(stored, limits = CLIPBOARD_LIMITS) {
  if (stored.schemaVersion === 1 && !(stored.records ?? []).some((record) => record.sourceArtifact && ![1, 2].includes(record.sourceArtifact.schemaVersion) || (record.normalizationVersion ?? 0) > CLIPBOARD_NORMALIZATION_VERSION)) return stored
  if (!Object.keys(stored).length) return emptyClipboardState(limits)
  throw collectorError('CLIPBOARD_STATE_UPGRADE_REQUIRED', '剪贴板状态版本较新，请升级服务后再写入', 409)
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

// 多项目整理结果要求新版写入协议，旧页面不能再写回不完整的整理版本。
function clipboardMinWriteVersion(state) {
  if (state.records.some((record) => (record.normalizationVersion ?? 0) >= 2)) return 3
  return state.records.some((record) => record.captureMeta || record.sourceArtifact?.schemaVersion === 2) ? 2 : 1
}

// 整理正文与状态可变，原始字节、采集身份和原始显示数据必须保持不变。
function immutableClipboardRecord(record) {
  return {
    contentHash: record.contentHash, capturedAt: record.capturedAt, plainText: record.plainText,
    html: record.html, captureMode: record.captureMode, sourceApp: record.sourceApp,
    captureMeta: record.captureMeta, sourceLabel: record.sourceLabel,
    sourceKind: record.sourceArtifact?.sourceKind, sourceCaptureMode: record.sourceArtifact?.captureMode, sourceCapturedAt: record.sourceArtifact?.capturedAt, primaryMimeType: record.sourceArtifact?.primaryMimeType,
  }
}


function unchangedPrefix(previous = [], next = []) {
  return previous.length <= next.length && previous.every((part, index) => JSON.stringify(part) === JSON.stringify(next[index]))
}
function originalClipboardChanged(previous, next) {
  return JSON.stringify(immutableClipboardRecord(previous)) !== JSON.stringify(immutableClipboardRecord(next))
    // 已有媒体字节/顺序不可改，只允许待保存记录追加补读成功的媒体。
    || !unchangedPrefix(previous.images, next.images)
    || previous.images.length !== next.images.length && (previous.status !== 'pending' || next.status !== 'pending')
    || previous.sourceArtifact?.schemaVersion === 2 && next.sourceArtifact?.schemaVersion !== 2
    || !unchangedPrefix(previous.sourceArtifact?.parts?.filter((part) => part.role !== 'canonical'), next.sourceArtifact?.parts?.filter((part) => part.role !== 'canonical'))
    || !unchangedPrefix(previous.sourceArtifact?.files, next.sourceArtifact?.files)
}

export function createClipboardRepository(ctx) {
  const { withConfiguredConn, withConfiguredReadConn } = ctx
  const withRead = withConfiguredReadConn ?? withConfiguredConn
  const limits = 'clipboardLimits' in ctx ? ctx.clipboardLimits : CLIPBOARD_LIMITS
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
          : clipboardRowResponse(row, limits)
      })
    },
    async save_clipboard_state(payload) {
      const patch = payload.draftPatch
      let patchBase
      if (patch) {
        // 先在读租约中取得快照；校验与序列化在写租约外，锁内复核 scope 和 revision。
        patchBase = await withRead(async (conn) => {
          const [[row]] = await conn.execute('SELECT revision, scope_uid, state_json FROM clipboard_states WHERE id = 1')
          if (!row) throw new Error('剪贴板工作区尚未初始化，请刷新重试')
          return row
        })
        if (patchBase.scope_uid !== payload.expectedScope || Number(patchBase.revision) !== Number(payload.expectedRevision)) return clipboardRowResponse(patchBase, limits, true)
      }
      const previousPatchState = patchBase ? storedClipboardState(JSON.parse(patchBase.state_json), limits) : null
      let input = payload.state
      if (patch) {
        const validIds = new Set(previousPatchState.records.map((record) => record.id))
        if ([...Object.keys(patch.drafts), ...patch.removedDraftIds].some((id) => !validIds.has(id))) throw new Error('剪贴板记录不存在，草稿未同步')
        const drafts = { ...previousPatchState.drafts, ...patch.drafts }
        for (const id of patch.removedDraftIds) delete drafts[id]
        input = { ...previousPatchState, drafts, session: patch.session }
      }
      const state = pruneClipboardHistory(validateClipboardState(input), limits)
      const budget = Math.min(state.preferences.maxBytes, limits.maxBytes)
      if (state.records.length > Math.min(state.preferences.maxRecords, limits.maxRecords)) throw new Error('剪贴板历史数量已达上限，请先清理历史')
      for (const record of state.records) {
        // SHA/长度校验在写租约之外，锁内只比较原文前缀；双来源去重可追加原文，不能改旧字节。
        if (record.sourceArtifact?.schemaVersion === 2) normalizeSourceArtifact(record.sourceArtifact, record.text, [])
        if (Buffer.byteLength(JSON.stringify(record)) > limits.maxRecordBytes) throw new Error('单条剪贴板内容过大，请缩小内容或图片')
      }
      const json = JSON.stringify(state)
      if (Buffer.byteLength(json) > budget) throw new Error('剪贴板历史容量已达上限，请先清理历史或缩小图片')
      let compactPatch = null
      if (patch) {
        const modified = new Set([...Object.keys(patch.drafts), ...patch.removedDraftIds])
        // 只在记录、偏好和未修改草稿保持逐项一致时发送精简回执；裁剪或规范化改变其他内容必须返回完整快照。
        const unchangedDrafts = new Set([...Object.keys(previousPatchState.drafts), ...Object.keys(state.drafts)])
        const sameUnchanged = [...unchangedDrafts].every((id) => modified.has(id) || JSON.stringify(previousPatchState.drafts[id]) === JSON.stringify(state.drafts[id]))
        if (sameUnchanged && JSON.stringify(previousPatchState.records) === JSON.stringify(state.records)
          && JSON.stringify(previousPatchState.preferences) === JSON.stringify(state.preferences)) {
          compactPatch = { version: 1, drafts: Object.fromEntries(Object.keys(patch.drafts).filter((id) => Object.hasOwn(state.drafts, id)).map((id) => [id, state.drafts[id]])), removedDraftIds: patch.removedDraftIds, session: state.session }
        }
      }
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [rows] = await conn.execute(`SELECT revision, scope_uid${patch ? '' : ', state_json'} FROM clipboard_states WHERE id = 1 FOR UPDATE`)
          const current = rows[0]
          if (!current) throw new Error('剪贴板工作区尚未初始化，请刷新重试')
          if (payload.expectedScope !== current.scope_uid || Number(payload.expectedRevision) !== Number(current.revision)) {
            if (patch) {
              const [[row]] = await conn.execute('SELECT revision, scope_uid, state_json FROM clipboard_states WHERE id = 1')
              await conn.commit()
              return clipboardRowResponse(row, limits, true)
            }
            await conn.commit()
            return clipboardRowResponse(current, limits, true)
          }
          const previous = patch ? previousPatchState : storedClipboardState(JSON.parse(current.state_json), limits)
          if ((payload.clientProtocolVersion ?? 1) < clipboardMinWriteVersion(previous)) {
            throw collectorError('CLIPBOARD_CLIENT_UPGRADE_REQUIRED', '工作区包含新版原始来源，请刷新网页后再保存', 409)
          }
          const previousIds = new Set((previous.records ?? []).map((record) => record.id))
          if (state.records.some((record) => (record.captureMeta || record.id.startsWith('native:')) && !previousIds.has(record.id))) {
            throw collectorError('CLIPBOARD_CAPTURE_CONSUMED', '原采集记录已被清理，请以新草稿另存，避免恢复旧队列', 409)
          }
          const byId = new Map(state.records.map((record) => [record.id, record]))
          for (const record of previous.records ?? []) {
            const next = byId.get(record.id)
            if (next && (record.captureMeta || record.sourceArtifact?.schemaVersion === 2) && originalClipboardChanged(record, next)) {
              throw collectorError('CLIPBOARD_ORIGINAL_IMMUTABLE', '复制原始来源不可修改，请只编辑整理正文', 409)
            }
          }
          const revision = Number(current.revision) + 1
          const pendingCount = state.records.filter((record) => record.status === 'pending').length
          await conn.execute('UPDATE clipboard_states SET revision = ?, pending_count = ?, capture_enabled = ?, state_json = ? WHERE id = 1', [revision, pendingCount, state.preferences.captureEnabled ? 1 : 0, json])
          await conn.commit()
          const response = { revision, scope: current.scope_uid, conflict: false, limits, minWriteProtocolVersion: clipboardMinWriteVersion(state), draftPatchVersion: 1 }
          return compactPatch ? { ...response, draftPatch: compactPatch } : { ...response, state }
        } catch (error) {
          await conn.rollback().catch(() => undefined)
          throw error
        }
      })
    },
  }
}