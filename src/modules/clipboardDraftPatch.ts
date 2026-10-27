import type { ClipboardDraft, ClipboardState, ClipboardStateResponse } from './clipboardTypes'
import { validateClipboardStateResponse } from './clipboardStateResponse'
import { CLIPBOARD_STATE_MAX_BYTES, validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

export type ClipboardDraftPatch = {
  version: 1
  drafts: Record<string, ClipboardDraft>
  removedDraftIds: string[]
  session: ClipboardState['session']
}

/** 仅记录与偏好引用均未变化时生成补丁；恢复缓存和原件变化安全回退完整协议。 */
export function createClipboardDraftPatch(baseline: ClipboardState | null, snapshot: ClipboardState): ClipboardDraftPatch | null {
  if (!baseline || baseline.records !== snapshot.records || baseline.preferences !== snapshot.preferences || clipboardStateBytes(snapshot) > CLIPBOARD_STATE_MAX_BYTES) return null
  const drafts = Object.fromEntries(Object.entries(snapshot.drafts).filter(([id, draft]) => baseline.drafts[id] !== draft))
  const removedDraftIds = Object.keys(baseline.drafts).filter((id) => !Object.hasOwn(snapshot.drafts, id))
  return { version: 1, drafts, removedDraftIds, session: snapshot.session }
}

/** 精简回执只能更新本次发送的草稿；用无正文的记录验证响应，避免重扫原始图片。 */
export function applyClipboardDraftPatchResponse(value: unknown, baseline: ClipboardState, request: ClipboardDraftPatch, revision: number, scope: string): ClipboardStateResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('剪贴板同步响应不完整，当前草稿已保留')
  const response = value as Record<string, unknown>
  if (response.state !== undefined) {
    validateClipboardStateResponse(response)
    if (response.conflict === false && (response.revision !== revision + 1 || response.scope !== scope || response.draftPatchVersion !== 1)) {
      throw new Error('剪贴板同步响应版本不正确，当前草稿已保留')
    }
    return response as ClipboardStateResponse
  }
  const ack = response.draftPatch as ClipboardDraftPatch | undefined
  const sameKeys = (left: string[], right: string[]) => left.length === right.length && new Set(left).size === left.length && new Set(right).size === right.length && left.every((key) => right.includes(key))
  if (response.conflict !== false || response.revision !== revision + 1 || response.scope !== scope || response.draftPatchVersion !== 1 || !ack || ack.version !== 1
    || !ack.drafts || typeof ack.drafts !== 'object' || Array.isArray(ack.drafts) || !Array.isArray(ack.removedDraftIds)
    || !sameKeys(Object.keys(ack.drafts), Object.keys(request.drafts)) || !sameKeys(ack.removedDraftIds, request.removedDraftIds)) {
    throw new Error('剪贴板同步响应不完整，当前草稿已保留')
  }
  const records = baseline.records.map((record) => ({ id: record.id, contentHash: 'validation', capturedAt: '2000-01-01T00:00:00.000Z', title: '', plainText: '', text: '', sourceLabel: '', images: [], status: 'pending', materialId: null }))
  validateClipboardStateResponse({ ...response, state: { schemaVersion: 1, records, drafts: ack.drafts, session: ack.session, preferences: baseline.preferences } })
  // 回执只能是本次草稿和会话经协议规范化后的结果，不能引入未请求的正文。
  const expected = validateClipboardState({ schemaVersion: 1, records, drafts: request.drafts, session: request.session, preferences: baseline.preferences })
  if (JSON.stringify(ack.drafts) !== JSON.stringify(expected.drafts) || JSON.stringify(ack.session) !== JSON.stringify(expected.session)) {
    throw new Error('剪贴板同步响应与草稿不一致，当前草稿已保留')
  }
  const drafts = { ...baseline.drafts, ...ack.drafts }
  for (const id of ack.removedDraftIds) delete drafts[id]
  const state = { ...baseline, drafts, session: ack.session }
  if (clipboardStateBytes(state) > CLIPBOARD_STATE_MAX_BYTES) throw new Error('剪贴板历史超过本机缓存容量，当前草稿已保留')
  return { ...(response as Omit<ClipboardStateResponse, 'state'>), state }
}

const encodedBytes = new WeakMap<object, number>()
const encoder = new TextEncoder()
function jsonBytes(value: object) {
  const cached = encodedBytes.get(value)
  if (cached !== undefined) return cached
  const bytes = encoder.encode(JSON.stringify(value)).byteLength
  encodedBytes.set(value, bytes)
  return bytes
}

/** 增量计算完整 JSON 的精确容量；记录和草稿均按不可变对象更新，缓存随引用释放。 */
export function clipboardStateBytes(state: ClipboardState) {
  const shell = { ...state, records: [], drafts: {} }
  const records = state.records.reduce((total, record) => total + jsonBytes(record), 0) + Math.max(0, state.records.length - 1)
  const entries = Object.entries(state.drafts)
  const drafts = entries.reduce((total, [id, draft]) => total + encoder.encode(JSON.stringify(id)).byteLength + 1 + jsonBytes(draft), 0) + Math.max(0, entries.length - 1)
  return encoder.encode(JSON.stringify(shell)).byteLength + records + drafts
}